import { CameraView, useCameraPermissions } from "expo-camera";
import { useEffect, useRef, useState } from "react";
import { Linking, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type Pending = { resolve: (url: string | null) => void };
let pending: Pending | null = null;
let show: ((open: boolean) => void) | null = null;

/** Open the scanner; resolves with what the QR code holds, or null if closed. */
export function scanQr(): Promise<string | null> {
  if (!show) return Promise.resolve(null);
  pending?.resolve(null);
  return new Promise((resolve) => {
    pending = { resolve };
    show?.(true);
  });
}

function finish(value: string | null) {
  const current = pending;
  pending = null;
  show?.(false);
  current?.resolve(value);
}

/** The full-screen scanner the page opens through /api/native/scan. */
export function QrScanner() {
  const [open, setOpen] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const done = useRef(false);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    show = (next) => {
      done.current = false;
      setOpen(next);
    };
    return () => {
      show = null;
    };
  }, []);

  useEffect(() => {
    if (open && permission && !permission.granted && permission.canAskAgain)
      void requestPermission();
  }, [open, permission, requestPermission]);

  return (
    <Modal
      visible={open}
      animationType="slide"
      onRequestClose={() => finish(null)}
      statusBarTranslucent
    >
      <View style={styles.root}>
        {permission?.granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={({ data }) => {
              if (done.current || !data) return;
              done.current = true;
              finish(data);
            }}
          />
        ) : (
          <View style={styles.message}>
            <Text style={styles.text}>
              {permission && !permission.canAskAgain
                ? "Margin needs the camera to scan share codes. Turn it on in Settings."
                : "Margin needs the camera to scan share codes."}
            </Text>
            <Pressable
              style={styles.button}
              onPress={() =>
                permission && !permission.canAskAgain ? Linking.openSettings() : requestPermission()
              }
            >
              <Text style={styles.buttonText}>
                {permission && !permission.canAskAgain ? "Open Settings" : "Allow camera"}
              </Text>
            </Pressable>
          </View>
        )}
        <View style={[styles.frame, { top: insets.top + 120 }]} pointerEvents="none" />
        <View style={[styles.bar, { paddingBottom: insets.bottom + 24 }]}>
          <Text style={styles.hint}>Point the camera at the code on the other device.</Text>
          <Pressable style={styles.button} onPress={() => finish(null)}>
            <Text style={styles.buttonText}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#1c1a17" },
  message: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 20 },
  text: { color: "#F2EBDD", fontSize: 16, textAlign: "center", lineHeight: 22 },
  frame: {
    position: "absolute",
    alignSelf: "center",
    width: 240,
    height: 240,
    borderRadius: 20,
    borderWidth: 3,
    borderColor: "rgba(242,235,221,0.9)",
  },
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    gap: 16,
    padding: 24,
  },
  hint: { color: "#F2EBDD", fontSize: 15, textAlign: "center" },
  button: {
    backgroundColor: "#F2EBDD",
    borderRadius: 999,
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  buttonText: { color: "#1c1a17", fontSize: 15, fontWeight: "600" },
});
