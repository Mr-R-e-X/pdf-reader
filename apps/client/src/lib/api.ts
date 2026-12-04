export const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3000";

export type UploadSummary = {
  id: string;
  filename: string;
  pageCount: number;
  createdAt: string;
  pages: Array<{
    pageNumber: number;
    width: number;
    height: number;
    rotation: number;
    runCount: number;
    wordCount: number;
    lineCount: number;
    lines: string[];
  }>;
};

export type DocumentStatus =
  | { status: "queued" | "processing"; filename: string }
  | { status: "failed"; error: string }
  | { status: "completed"; document: UploadSummary };

export async function uploadDocument(file: File): Promise<{ id: string }> {
  const body = new FormData();
  body.append("file", file);
  const res = await fetch(`${API_URL}/api/documents`, {
    method: "POST",
    body,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error ?? `Upload failed (${res.status})`);
  }
  return res.json() as Promise<{ id: string }>;
}

export async function fetchDocumentStatus(
  id: string,
  signal?: AbortSignal,
): Promise<DocumentStatus> {
  const res = await fetch(`${API_URL}/api/documents/${encodeURIComponent(id)}/status`, { signal });
  if (!res.ok) {
    throw new Error(res.status === 404 ? "PDF upload not found." : "Couldn’t load PDF status.");
  }
  return res.json() as Promise<DocumentStatus>;
}

export async function fetchDocument(id: string) {
  const res = await fetch(`${API_URL}/api/documents/${id}`);
  if (!res.ok) {
    throw new Error(`Failed to load document (${res.status})`);
  }
  return res.json();
}
