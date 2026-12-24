package expo.modules.marginnative

import android.net.Uri
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

/** A request waiting for JS to answer it. */
class PendingRequest(
  val id: String,
  val body: ByteArray,
  val reply: CompletableFuture<Reply>,
)

class Reply(
  val status: Int,
  val headers: Map<String, String>,
  val body: ByteArray?,
  /** Stream this file as the body instead (a path or file:// URI). */
  val file: String?,
)

/**
 * A small HTTP/1.1 server: keep-alive, Content-Length or chunked request
 * bodies, one thread per connection. Every request goes to JS through
 * `dispatch` (see MarginNativeModule); JS answers with `respond`. File
 * bodies are streamed from disk here, so big PDFs never pass through JS.
 */
class HttpServer(
  val name: String,
  host: String,
  port: Int,
  private val pending: ConcurrentHashMap<String, PendingRequest>,
  private val dispatch: (id: String, server: String, method: String, target: String, headers: Map<String, String>, remote: String) -> Unit,
) {
  private val socket = ServerSocket(port, 64, InetAddress.getByName(host))
  private val pool = Executors.newCachedThreadPool()
  private val connections = ConcurrentHashMap.newKeySet<Socket>()
  @Volatile private var running = true

  val port: Int get() = socket.localPort

  init {
    socket.reuseAddress = true
    Thread({ acceptLoop() }, "margin-http-$name").apply { isDaemon = true }.start()
  }

  private fun acceptLoop() {
    while (running) {
      val client = try {
        socket.accept()
      } catch (e: IOException) {
        if (!running) return
        continue
      }
      connections.add(client)
      pool.execute {
        try {
          serve(client)
        } catch (_: Exception) {
          // The client went away; nothing to tell anyone.
        } finally {
          connections.remove(client)
          try { client.close() } catch (_: IOException) {}
        }
      }
    }
  }

  fun stop() {
    running = false
    try { socket.close() } catch (_: IOException) {}
    for (c in connections) try { c.close() } catch (_: IOException) {}
    pool.shutdownNow()
  }

  private fun serve(client: Socket) {
    client.soTimeout = IDLE_TIMEOUT_MS
    client.tcpNoDelay = true
    val input = BufferedInputStream(client.getInputStream(), 64 * 1024)
    val output = client.getOutputStream()
    val remote = client.inetAddress?.hostAddress ?: ""
    while (running) {
      val requestLine = try {
        readLine(input) ?: return
      } catch (_: SocketException) {
        return
      } catch (_: java.net.SocketTimeoutException) {
        return
      }
      if (requestLine.isEmpty()) continue
      val parts = requestLine.split(" ")
      if (parts.size < 3) return writeSimple(output, 400, "Bad request")
      val method = parts[0].uppercase()
      val target = parts[1]
      val version = parts[2]

      val headers = LinkedHashMap<String, String>()
      var headerBytes = 0
      while (true) {
        val line = readLine(input) ?: return
        if (line.isEmpty()) break
        headerBytes += line.length
        if (headerBytes > MAX_HEADER_BYTES) return writeSimple(output, 431, "Headers too large")
        val colon = line.indexOf(':')
        if (colon <= 0) continue
        val key = line.substring(0, colon).trim().lowercase()
        val value = line.substring(colon + 1).trim()
        headers[key] = headers[key]?.let { "$it, $value" } ?: value
      }

      val body = try {
        readBody(input, headers)
      } catch (e: TooLarge) {
        return writeSimple(output, 413, "Too large")
      }

      val keepAlive = when {
        headers["connection"]?.lowercase()?.contains("close") == true -> false
        version == "HTTP/1.0" -> headers["connection"]?.lowercase()?.contains("keep-alive") == true
        else -> true
      }

      val id = "${name}-${counter.incrementAndGet()}"
      val future = CompletableFuture<Reply>()
      pending[id] = PendingRequest(id, body, future)
      // Long enough for the parser page's long poll.
      client.soTimeout = 0
      val reply = try {
        dispatch(id, name, method, target, headers, remote)
        future.get(REPLY_TIMEOUT_S, TimeUnit.SECONDS)
      } catch (e: Exception) {
        Reply(504, mapOf("content-type" to "text/plain"), "Timed out".toByteArray(), null)
      } finally {
        pending.remove(id)
      }
      client.soTimeout = IDLE_TIMEOUT_MS
      writeReply(output, method, reply, keepAlive)
      if (!keepAlive) return
    }
  }

  private class TooLarge : Exception()

  private fun readBody(input: InputStream, headers: Map<String, String>): ByteArray {
    if (headers["transfer-encoding"]?.lowercase()?.contains("chunked") == true) {
      val out = ByteArrayOutputStream()
      while (true) {
        val sizeLine = readLine(input) ?: throw IOException("eof")
        val size = sizeLine.substringBefore(';').trim().toLong(16)
        if (size == 0L) {
          // Trailers, then the blank line.
          while (true) {
            val trailer = readLine(input) ?: break
            if (trailer.isEmpty()) break
          }
          break
        }
        if (out.size() + size > MAX_BODY_BYTES) throw TooLarge()
        out.write(readExactly(input, size.toInt()))
        readLine(input) // CRLF after the chunk
      }
      return out.toByteArray()
    }
    val length = headers["content-length"]?.toLongOrNull() ?: 0L
    if (length > MAX_BODY_BYTES) throw TooLarge()
    if (length <= 0L) return ByteArray(0)
    return readExactly(input, length.toInt())
  }

  private fun readExactly(input: InputStream, length: Int): ByteArray {
    val bytes = ByteArray(length)
    var read = 0
    while (read < length) {
      val n = input.read(bytes, read, length - read)
      if (n < 0) throw IOException("eof")
      read += n
    }
    return bytes
  }

  /** A CRLF- (or LF-) terminated line, as Latin-1; null at end of stream. */
  private fun readLine(input: InputStream): String? {
    val out = StringBuilder()
    while (true) {
      val b = input.read()
      if (b < 0) return if (out.isEmpty()) null else out.toString()
      if (b == '\n'.code) break
      if (b != '\r'.code) out.append(b.toChar())
      if (out.length > MAX_HEADER_BYTES) throw IOException("line too long")
    }
    return out.toString()
  }

  private fun writeReply(out: OutputStream, method: String, reply: Reply, keepAlive: Boolean) {
    val file = reply.file?.let { toFile(it) }
    val length = when {
      file != null -> file.length()
      else -> (reply.body?.size ?: 0).toLong()
    }
    val head = StringBuilder()
    head.append("HTTP/1.1 ${reply.status} ${reason(reply.status)}\r\n")
    for ((key, value) in reply.headers) {
      val k = key.lowercase()
      if (k == "content-length" || k == "connection" || k == "transfer-encoding" || k == FILE_HEADER) continue
      // Header values can't carry line breaks.
      head.append(key).append(": ").append(value.replace("\r", "").replace("\n", "")).append("\r\n")
    }
    val noBody = method == "HEAD" || reply.status == 204 || reply.status == 304
    if (!noBody || method == "HEAD") head.append("Content-Length: $length\r\n")
    head.append(if (keepAlive) "Connection: keep-alive\r\n" else "Connection: close\r\n")
    head.append("\r\n")
    out.write(head.toString().toByteArray(Charsets.UTF_8))
    if (!noBody) {
      if (file != null) {
        FileInputStream(file).use { src ->
          val buffer = ByteArray(256 * 1024)
          while (true) {
            val n = src.read(buffer)
            if (n < 0) break
            out.write(buffer, 0, n)
          }
        }
      } else if (reply.body != null) {
        out.write(reply.body)
      }
    }
    out.flush()
  }

  private fun writeSimple(out: OutputStream, status: Int, text: String) {
    writeReply(out, "GET", Reply(status, mapOf("Content-Type" to "text/plain"), text.toByteArray(), null), false)
  }

  companion object {
    const val FILE_HEADER = "x-margin-file"
    private const val MAX_HEADER_BYTES = 64 * 1024
    /** The largest request body (a PDF sent over the share protocol). */
    private const val MAX_BODY_BYTES = 512L * 1024 * 1024
    private const val IDLE_TIMEOUT_MS = 30_000
    private const val REPLY_TIMEOUT_S = 120L
    private val counter = AtomicLong()

    fun toFile(pathOrUri: String): File =
      if (pathOrUri.startsWith("file:")) File(Uri.parse(pathOrUri).path ?: pathOrUri.removePrefix("file://"))
      else File(pathOrUri)

    fun reason(status: Int) = when (status) {
      200 -> "OK"; 201 -> "Created"; 202 -> "Accepted"; 204 -> "No Content"
      301 -> "Moved Permanently"; 302 -> "Found"; 304 -> "Not Modified"
      400 -> "Bad Request"; 401 -> "Unauthorized"; 403 -> "Forbidden"; 404 -> "Not Found"
      405 -> "Method Not Allowed"; 413 -> "Payload Too Large"; 415 -> "Unsupported Media Type"
      431 -> "Request Header Fields Too Large"; 500 -> "Internal Server Error"; 504 -> "Gateway Timeout"
      else -> "Status"
    }
  }
}
