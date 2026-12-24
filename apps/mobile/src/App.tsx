import {
  createRemote,
  markFailed,
  pendingUploads,
  PROCESSING_FAILED,
  type Db,
} from "@pdf-reader/local-core";
import { File } from "expo-file-system";
import { StatusBar } from "expo-status-bar";
import { fetch as expoFetch } from "expo/fetch";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Linking,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView as RNWebView } from "react-native-webview";
import type {
  AndroidWebViewProps,
  IOSWebViewProps,
  ShouldStartLoadRequest,
  WebViewNavigation,
} from "react-native-webview/lib/WebViewTypes";
import { MarginNative } from "../modules/margin-native/src";
import { importIncoming, sharePdf } from "./native/files";
import { QrScanner, scanQr } from "./native/scanner";
import { openLibrary } from "./platform/db";
import { platform } from "./platform/files";
import { prepareRenderer } from "./renderer";
import { listenForRequests, mountServer } from "./server/dispatch";
import { createLocalApp, LOCAL_HOST, LOCAL_ORIGIN, LOCAL_PORT, newPageKey } from "./server/local";
import { createParserQueue } from "./server/parser-queue";
import { createPhoneShare } from "./server/share";

const PAPER = "#F2EBDD";

type WebViewHandle = { goBack(): void; reload(): void; injectJavaScript(script: string): void };
// react-native-webview's source types don't line up with React 19's under a
// Bun workspace; this is the part of its API the app uses.
const WebView = RNWebView as unknown as React.ComponentType<
  IOSWebViewProps & AndroidWebViewProps & { ref?: React.Ref<WebViewHandle> }
>;

type Booted = {
  key: string;
  /** Once the page is up; returns a cleanup. */
  afterLoad: (inject: (js: string) => void) => () => void;
  /** The parser page died: retry its book (once), then mark it failed. */
  parserCrashed: () => void;
};

/** Everything the app runs on, set up once per launch. */
function boot(): Promise<Booted> {
  return (async () => {
    const db: Db = openLibrary();
    const key = newPageKey(platform);
    const rendererRoot = await prepareRenderer();

    const queue = createParserQueue({ onGiveUp: (id) => markFailed(db, id, PROCESSING_FAILED) });
    const enqueue = (id: string) => queue.enqueue(id);
    const share = createPhoneShare({
      db,
      platform,
      deviceName: () => MarginNative.deviceName(),
      devicePlatform: "android",
      enqueue,
      listen: () => MarginNative.startServer("share", "0.0.0.0", 0),
      close: () => MarginNative.stopServer("share"),
      hosts: () => MarginNative.lanAddresses(),
      mount: (app) => mountServer("share", app),
    });
    const remote = createRemote({
      db,
      platform,
      enqueue,
      fetch: (input, init) => expoFetch(input, init as never) as unknown as Promise<Response>,
    });

    mountServer(
      "local",
      createLocalApp({
        db,
        platform,
        key,
        rendererRoot: () => rendererRoot,
        exists: (uri) => new File(uri).exists,
        queue,
        api: { share, remote, native: { scanQr, shareFile: sharePdf } },
      }),
    );
    listenForRequests();
    MarginNative.startServer("local", LOCAL_HOST, LOCAL_PORT);

    // Anything left half-parsed when the app last quit.
    for (const id of pendingUploads(db)) enqueue(id);

    return {
      key,
      parserCrashed: () => queue.crashed(),
      // Once the page is up: take PDFs from other apps now and whenever more arrive.
      afterLoad(inject) {
        const take = async () => {
          const { added, failed } = await importIncoming({ db, platform, enqueue });
          if (added || failed) {
            inject(
              `window.dispatchEvent(new CustomEvent("margin:library-changed", { detail: ${JSON.stringify({ added, failed })} })); true;`,
            );
          }
        };
        void take();
        const subscription = MarginNative.addListener("incomingFiles", () => void take());
        const appState = AppState.addEventListener("change", (state) => {
          // Sharing is for while the share window is open on screen.
          if (state === "background") void share.stop();
        });
        return () => {
          subscription.remove();
          appState.remove();
          void share.stop();
        };
      },
    };
  })();
}

export default function App() {
  const [state, setState] = useState<
    { phase: "booting" } | { phase: "failed"; message: string } | ({ phase: "ready" } & Booted)
  >({ phase: "booting" });
  const page = useRef<WebViewHandle>(null);
  const canGoBack = useRef(false);
  const [parserGeneration, setParserGeneration] = useState(0);
  const loaded = useRef(false);

  useEffect(() => {
    boot().then(
      (booted) => setState({ phase: "ready", ...booted }),
      (error: unknown) => {
        console.error("[boot]", error);
        setState({
          phase: "failed",
          message: error instanceof Error ? error.message : String(error),
        });
      },
    );
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (canGoBack.current) {
        page.current?.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, []);

  const ready = state.phase === "ready" ? state : null;
  const onPageLoad = useCallback(() => {
    if (!ready || loaded.current) return;
    loaded.current = true;
    ready.afterLoad((js) => page.current?.injectJavaScript(js));
  }, [ready]);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <SafeAreaView style={styles.root} edges={["top", "bottom", "left", "right"]}>
        {ready ? (
          <>
            <WebView
              ref={page}
              source={{ uri: `${LOCAL_ORIGIN}/?key=${ready.key}` }}
              style={styles.page}
              originWhitelist={[LOCAL_ORIGIN, "about:blank"]}
              javaScriptEnabled
              domStorageEnabled
              sharedCookiesEnabled
              thirdPartyCookiesEnabled={false}
              mixedContentMode="never"
              allowFileAccess={false}
              allowsBackForwardNavigationGestures
              setSupportMultipleWindows={false}
              textZoom={100}
              pullToRefreshEnabled={false}
              overScrollMode="never"
              onLoadEnd={onPageLoad}
              onNavigationStateChange={(nav: WebViewNavigation) =>
                (canGoBack.current = nav.canGoBack)
              }
              onShouldStartLoadWithRequest={(request: ShouldStartLoadRequest) => {
                if (request.url.startsWith(LOCAL_ORIGIN) || request.url === "about:blank")
                  return true;
                // Links out of the app open in the browser; the page stays on the app.
                if (/^(https?|mailto):/.test(request.url)) void Linking.openURL(request.url);
                return false;
              }}
              onRenderProcessGone={() => page.current?.reload()}
            />
            {/* The parser: pdf.js in a page of its own, off screen. */}
            <WebView
              key={parserGeneration}
              source={{ uri: `${LOCAL_ORIGIN}/_parser/?key=${ready.key}` }}
              // The style goes on react-native-webview's wrapper, which is flex: 1
              // by default and would otherwise take half the screen.
              containerStyle={styles.hidden}
              style={styles.hiddenPage}
              originWhitelist={[LOCAL_ORIGIN]}
              javaScriptEnabled
              domStorageEnabled
              allowFileAccess={false}
              onRenderProcessGone={() => {
                ready.parserCrashed();
                setParserGeneration((n) => n + 1);
              }}
            />
          </>
        ) : state.phase === "failed" ? (
          <View style={styles.center}>
            <Text style={styles.title}>Margin couldn’t start</Text>
            <Text style={styles.detail}>{state.message}</Text>
          </View>
        ) : (
          <View style={styles.center}>
            <ActivityIndicator color="#6b6257" />
          </View>
        )}
        <QrScanner />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: PAPER },
  page: { flex: 1, backgroundColor: PAPER },
  hidden: { position: "absolute", width: 1, height: 1, opacity: 0, left: -10, top: -10, flex: 0 },
  hiddenPage: { width: 1, height: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 12 },
  title: { fontSize: 18, fontWeight: "600", color: "#2b2622" },
  detail: { fontSize: 14, color: "#6b6257", textAlign: "center" },
});
