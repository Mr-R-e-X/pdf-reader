import { StyleSheet, Text, View } from "react-native";

/** Shown when the JS runs in an app without Margin's native code (Expo Go). */
export default function NeedsDevBuild() {
  return (
    <View style={styles.root}>
      <Text style={styles.title}>Open this in Margin, not Expo Go</Text>
      <Text style={styles.body}>
        Margin has native code of its own that Expo Go doesn’t include. Install Margin’s development
        build (bun run mobile:build:dev), open it, and connect it to this dev server from its start
        screen.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    gap: 12,
    backgroundColor: "#F2EBDD",
  },
  title: { fontSize: 18, fontWeight: "600", color: "#2b2622", textAlign: "center" },
  body: { fontSize: 14, lineHeight: 21, color: "#6b6257", textAlign: "center" },
});
