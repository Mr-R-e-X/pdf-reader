import { importStored, type Db, type Platform } from "@pdf-reader/local-core";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { MarginNative } from "../../modules/margin-native/src";
import { pdfFile } from "../platform/files";

/** Hand a PDF to the share sheet under its own name (not `<id>.pdf`). */
export async function sharePdf(id: string, filename: string) {
  const source = pdfFile(id);
  if (!source.exists) throw new Error("That PDF is missing.");
  const dir = new Directory(Paths.cache, "share", id);
  if (dir.exists) dir.delete();
  dir.create({ intermediates: true });
  const safe = filename.replace(/[\\/:*?"<>|]+/g, " ").trim() || "Book.pdf";
  const copy = new File(dir, /\.pdf$/i.test(safe) ? safe : `${safe}.pdf`);
  source.copy(copy);
  await Sharing.shareAsync(copy.uri, {
    mimeType: "application/pdf",
    UTI: "com.adobe.pdf",
    dialogTitle: "Share PDF",
  });
}

/**
 * PDFs from other apps ("Open with Margin", "Share to Margin"): copied into
 * the library, a file that's already there isn't added twice. Returns how
 * many were added.
 */
export async function importIncoming(ctx: {
  db: Db;
  platform: Platform;
  enqueue: (id: string) => void;
}) {
  const files = MarginNative.takeIncomingFiles();
  let added = 0;
  let failed = 0;
  for (const file of files) {
    const id = ctx.platform.randomUUID();
    try {
      await MarginNative.copyUri(file.uri, pdfFile(id).uri);
      const name = /\.pdf$/i.test(file.name) ? file.name : `${file.name}.pdf`;
      const result = await importStored(ctx, id, name);
      if (result.ok && !result.duplicate) added++;
      if (!result.ok) failed++;
    } catch (error) {
      console.warn("[incoming]", file.uri, error);
      failed++;
      await ctx.platform.pdfs.remove(id).catch(() => {});
    }
  }
  return { added, failed, total: files.length };
}
