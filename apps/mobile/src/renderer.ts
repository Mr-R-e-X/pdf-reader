import { Asset } from "expo-asset";
import { Directory, File, Paths } from "expo-file-system";
import { unzip } from "react-native-zip-archive";
import manifest from "../assets/renderer.json";

/**
 * The client's mobile build and the parser page ship as one zip
 * (scripts/build-assets.ts). Unpacked once per build into app storage,
 * where the local server serves it from; older builds are removed.
 */
export async function prepareRenderer(): Promise<string> {
  const root = new Directory(Paths.document, "renderer");
  const target = new Directory(root, manifest.hash);
  const ready = new File(target, ".ready");
  if (ready.exists) return target.uri;

  if (target.exists) target.delete();
  target.create({ intermediates: true });
  const [asset] = await Asset.loadAsync(require("../assets/renderer.zip"));
  if (!asset?.localUri) throw new Error("The app's pages are missing from this build.");
  await unzip(asset.localUri.replace(/^file:\/\//, ""), target.uri.replace(/^file:\/\//, ""));
  ready.create();
  ready.write(manifest.hash);

  for (const entry of root.list()) {
    if (entry instanceof Directory && entry.name !== manifest.hash) {
      try {
        entry.delete();
      } catch {
        // In use or already gone: next launch tries again.
      }
    }
  }
  return target.uri;
}
