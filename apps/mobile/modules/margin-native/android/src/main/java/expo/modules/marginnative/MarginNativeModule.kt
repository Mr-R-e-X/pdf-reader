package expo.modules.marginnative

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.provider.Settings
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.concurrent.ConcurrentHashMap

class MarginNativeModule : Module() {
  private val servers = ConcurrentHashMap<String, HttpServer>()
  private val pending = ConcurrentHashMap<String, PendingRequest>()
  /** Files from an intent JS hasn't taken yet ("Open with", "Share to"). */
  private val incoming = mutableListOf<Map<String, Any?>>()

  override fun definition() = ModuleDefinition {
    Name("MarginNative")
    Events("request", "incomingFiles")

    // ---- HTTP server ----

    /** Start (or keep) server `name` on host:port (0: any port); returns the port. */
    Function("startServer") { name: String, host: String, port: Int ->
      servers[name]?.let { return@Function it.port }
      val server = try {
        HttpServer(name, host, port, pending) { id, server, method, target, headers, remote ->
          sendEvent(
            "request",
            mapOf(
              "id" to id,
              "server" to server,
              "method" to method,
              "target" to target,
              "headers" to headers,
              "remote" to remote,
            ),
          )
        }
      } catch (e: Exception) {
        throw CodedException("ERR_LISTEN", "Couldn't listen on $host:$port: ${e.message}", e)
      }
      servers[name] = server
      server.port
    }

    Function("stopServer") { name: String ->
      servers.remove(name)?.stop()
      Unit
    }

    /** The body of a request (once; empty after). */
    Function("takeBody") { id: String ->
      pending[id]?.body ?: ByteArray(0)
    }

    Function("respond") { id: String, status: Int, headers: Map<String, String>, body: ByteArray?, file: String? ->
      pending[id]?.reply?.complete(Reply(status, headers, body, file))
      Unit
    }

    // ---- Network ----

    /** This phone's private IPv4 addresses, Wi‑Fi first, then its own hotspot, then the rest. */
    Function("lanAddresses") {
      lanAddresses()
    }

    Function("deviceName") {
      val context = appContext.reactContext
      val name = context?.let {
        Settings.Global.getString(it.contentResolver, Settings.Global.DEVICE_NAME)
          ?: Settings.Secure.getString(it.contentResolver, "bluetooth_name")
      }
      name?.takeIf { it.isNotBlank() } ?: "${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}"
    }

    // ---- Files from other apps ----

    /** Files the app was opened or shared with, since the last call. */
    Function("takeIncomingFiles") {
      appContext.currentActivity?.intent?.let { collect(it) }
      synchronized(incoming) {
        val taken = incoming.toList()
        incoming.clear()
        taken
      }
    }

    /** Copy a content:// (or file://) URI to `destination` (a path or file:// URI); returns bytes copied. */
    AsyncFunction("copyUri") { uri: String, destination: String ->
      val context = appContext.reactContext ?: throw CodedException("ERR_CONTEXT", "No context", null)
      val target = HttpServer.toFile(destination)
      target.parentFile?.mkdirs()
      val source = context.contentResolver.openInputStream(Uri.parse(uri))
        ?: throw CodedException("ERR_OPEN", "Couldn't open $uri", null)
      source.use { input -> target.outputStream().use { output -> input.copyTo(output, 256 * 1024) } }
      target.length()
    }

    OnNewIntent { intent ->
      collect(intent)
      if (synchronized(incoming) { incoming.isNotEmpty() }) sendEvent("incomingFiles", mapOf<String, Any>())
    }

    OnDestroy {
      for (server in servers.values) server.stop()
      servers.clear()
    }
  }

  private fun collect(intent: Intent) {
    if (intent.getBooleanExtra(TAKEN, false)) return
    val uris = mutableListOf<Uri>()
    when (intent.action) {
      Intent.ACTION_VIEW -> intent.data?.let { uris.add(it) }
      Intent.ACTION_SEND -> streamExtra(intent)?.let { uris.add(it) }
      Intent.ACTION_SEND_MULTIPLE -> uris.addAll(streamListExtra(intent))
    }
    if (uris.isEmpty()) return
    intent.putExtra(TAKEN, true)
    val resolver = appContext.reactContext?.contentResolver
    synchronized(incoming) {
      for (uri in uris) {
        var name: String? = null
        var size: Long? = null
        try {
          resolver?.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
              name = c.getString(0)
              if (!c.isNull(1)) size = c.getLong(1)
            }
          }
        } catch (_: Exception) {
          // Not every provider answers; fall back to the URI.
        }
        incoming.add(
          mapOf(
            "uri" to uri.toString(),
            "name" to (name ?: uri.lastPathSegment?.substringAfterLast('/') ?: "Shared.pdf"),
            "size" to size,
            "type" to (resolver?.getType(uri) ?: intent.type),
          ),
        )
      }
    }
  }

  @Suppress("DEPRECATION")
  private fun streamExtra(intent: Intent): Uri? =
    if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    else intent.getParcelableExtra(Intent.EXTRA_STREAM)

  @Suppress("DEPRECATION")
  private fun streamListExtra(intent: Intent): List<Uri> =
    (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
    else intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)) ?: emptyList()

  private fun lanAddresses(): List<String> {
    val found = mutableListOf<Pair<String, Int>>()
    val interfaces = try { NetworkInterface.getNetworkInterfaces()?.toList() ?: emptyList() } catch (_: Exception) { emptyList() }
    for (nif in interfaces) {
      if (!nif.isUp || nif.isLoopback) continue
      val name = nif.name.lowercase()
      // Mobile data, VPNs and virtual links: not reachable from the same Wi‑Fi.
      if (CELLULAR.any { name.startsWith(it) }) continue
      val rank = when {
        name.startsWith("wlan") -> 0
        HOTSPOT.any { name.startsWith(it) } -> 1
        name.startsWith("eth") || name.startsWith("rndis") || name.startsWith("usb") -> 2
        else -> 3
      }
      for (addr in nif.inetAddresses) {
        if (addr !is Inet4Address || addr.isLoopbackAddress || addr.isLinkLocalAddress) continue
        if (!addr.isSiteLocalAddress) continue
        val host = addr.hostAddress ?: continue
        if (found.none { it.first == host }) found.add(host to rank)
      }
    }
    return found.sortedBy { it.second }.map { it.first }
  }

  companion object {
    private const val TAKEN = "expo.modules.marginnative.TAKEN"
    private val CELLULAR = listOf("rmnet", "ccmni", "pdp", "v4-rmnet", "clat", "tun", "ppp", "dummy", "ipsec", "ip6tnl", "sit")
    private val HOTSPOT = listOf("ap", "swlan", "softap", "wlan1", "bt-pan")
  }
}
