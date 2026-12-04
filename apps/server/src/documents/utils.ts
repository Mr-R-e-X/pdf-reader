import { and, eq } from "drizzle-orm";
import { db } from "#db/client";
import { documents } from "#db/schema";

/** The document if it exists and belongs to the user, else undefined. */
export async function findOwnedDocument(documentId: string, userId: string) {
  const [doc] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
    .limit(1);
  return doc;
}
