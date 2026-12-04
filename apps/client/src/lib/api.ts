export const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3000";

export const HIGHLIGHT_COLORS = ["yellow", "green", "blue", "pink"] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

export type LibraryItem = {
  id: string;
  filename: string;
  createdAt: string;
  status: "processing" | "completed" | "failed";
  error: string | null;
  pageCount: number | null;
  /** 0–1, how far the user has read. */
  progress: number;
};

export type DocumentStatus =
  | { status: "queued" | "processing"; filename: string }
  | { status: "failed"; error: string }
  | { status: "completed" };

/** Inline style over `text.slice(from, to)`. */
export type TextMark = { from: number; to: number; style: "bold" | "italic" | "code" };

export type ReadingBlock = {
  seq: number;
  kind: "heading" | "paragraph" | "list-item" | "code" | "figure" | "caption";
  level: 1 | 2 | 3 | null;
  /** Code keeps "\n" and indentation; figures have "". */
  text: string;
  marks: TextMark[];
  /** Figure image size in pixels (rendered at 2× PDF size). */
  figure: { width: number; height: number } | null;
  pageStart: number;
  pageEnd: number;
};

export type DocumentContent = {
  id: string;
  filename: string;
  pageCount: number;
  blocks: ReadingBlock[];
};

export type Bookmark = { id: string; seq: number; label: string | null; createdAt: string };

export type Highlight = {
  id: string;
  startSeq: number;
  startOffset: number;
  endSeq: number;
  endOffset: number;
  quote: string;
  color: HighlightColor;
  note: string | null;
  createdAt: string;
  updatedAt: string;
};

/** A position in the text: block `seq`, character `offset` within it. */
export type TextPosition = { seq: number; offset: number };

export type Annotations = {
  bookmarks: Bookmark[];
  highlights: Highlight[];
  progress: TextPosition | null;
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function fetchLibrary(signal?: AbortSignal) {
  return request<{ items: LibraryItem[] }>("", { signal });
}

export async function uploadDocument(file: File): Promise<{ id: string }> {
  const body = new FormData();
  body.append("file", file);
  return request("", { method: "POST", body });
}

export function deleteDocument(id: string) {
  return request<void>(`/${enc(id)}`, { method: "DELETE" });
}

export function fetchDocumentStatus(id: string, signal?: AbortSignal) {
  return request<DocumentStatus>(`/${enc(id)}/status`, { signal });
}

export function fetchDocumentContent(id: string, signal?: AbortSignal) {
  return request<DocumentContent>(`/${enc(id)}/content`, { signal });
}

/** Image URL of a figure block (sent with the session cookie). */
export function figureUrl(id: string, seq: number): string {
  return `${API_URL}/api/documents/${enc(id)}/figures/${seq}`;
}

export function fetchAnnotations(id: string, signal?: AbortSignal) {
  return request<Annotations>(`/${enc(id)}/annotations`, { signal });
}

export function createBookmark(id: string, body: { seq: number; label?: string }) {
  return request<Bookmark>(`/${enc(id)}/annotations/bookmarks`, json("POST", body));
}

export function deleteBookmark(id: string, bookmarkId: string) {
  return request<void>(`/${enc(id)}/annotations/bookmarks/${enc(bookmarkId)}`, {
    method: "DELETE",
  });
}

export function createHighlight(
  id: string,
  body: {
    startSeq: number;
    startOffset: number;
    endSeq: number;
    endOffset: number;
    color: HighlightColor;
    note?: string;
  },
) {
  return request<Highlight>(`/${enc(id)}/annotations/highlights`, json("POST", body));
}

export function updateHighlight(
  id: string,
  highlightId: string,
  body: { color?: HighlightColor; note?: string | null },
) {
  return request<Highlight>(
    `/${enc(id)}/annotations/highlights/${enc(highlightId)}`,
    json("PATCH", body),
  );
}

export function deleteHighlight(id: string, highlightId: string) {
  return request<void>(`/${enc(id)}/annotations/highlights/${enc(highlightId)}`, {
    method: "DELETE",
  });
}

export function saveProgress(id: string, position: TextPosition) {
  return request<void>(`/${enc(id)}/annotations/progress`, json("PUT", position));
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}/api/documents${path}`, {
    ...init,
    credentials: "include",
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(body?.error ?? defaultError(res.status), res.status);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

function defaultError(status: number): string {
  if (status === 401) return "Your session has ended. Please sign in again.";
  if (status === 404) return "This document wasn’t found.";
  return `Request failed (${status})`;
}

function json(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

function enc(value: string): string {
  return encodeURIComponent(value);
}
