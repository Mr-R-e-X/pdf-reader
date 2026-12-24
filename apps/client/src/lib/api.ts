import { IS_LOCAL } from "./platform.ts";

export const API_URL =
  import.meta.env.VITE_API_URL ?? (IS_LOCAL ? "margin://app" : "http://localhost:3000");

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
  /** Display title (filename without extension); optional until the server sends it. */
  title?: string;
  /** When the reading position last moved. */
  lastReadAt?: string | null;
  highlightCount?: number;
  wordCount?: number;
  minutesLeft?: number | null;
  /** PDF page of the reading position. */
  page?: number | null;
  sectionTitle?: string | null;
  finished?: boolean;
  /** A first-page cover image exists (see `thumbnailUrl`). */
  hasThumbnail?: boolean;
  /** Cover color picked by the reader ("#rrggbb"); null = automatic. */
  coverColor?: string | null;
  /** Library folder (desktop app only); null = not in a folder. */
  folderId?: string | null;
  /** Kept off phones when sharing (desktop app only); PDFs are shared by default. */
  isPrivate?: boolean;
};

/** A library folder (desktop app only). Flat: each PDF is in at most one. */
export type Folder = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  documentCount: number;
};

export type DocumentStatus =
  | { status: "queued" | "processing"; filename: string }
  | { status: "failed"; error: string }
  | { status: "completed" };

/** Inline style over `text.slice(from, to)`. */
export type TextMark = { from: number; to: number; style: "bold" | "italic" | "code" };

export type ReadingBlock = {
  seq: number;
  /** "entry": one line of an index or table of contents. */
  kind: "heading" | "paragraph" | "list-item" | "code" | "figure" | "caption" | "entry";
  /** Heading level, or how deep an entry is nested. */
  level: 1 | 2 | 3 | null;
  /** Code keeps "\n" and indentation; figures have "". */
  text: string;
  marks: TextMark[];
  /** Figure image size in pixels (rendered at 2× PDF size, 4× for figures under 300pt wide). */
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

/** A block's place and size, without its text (headings keep theirs). */
export type BlockMeta = {
  seq: number;
  kind: ReadingBlock["kind"];
  level: 1 | 2 | 3 | null;
  pageStart: number;
  pageEnd: number;
  words: number;
  /** Text length in characters (for positions inside a block). */
  chars: number;
  /** Heading text; null for other blocks. */
  heading: string | null;
};

/** The whole document's shape: loaded once, while text loads a few pages at a time. */
export type DocumentOutline = {
  id: string;
  filename: string;
  pageCount: number;
  blocks: BlockMeta[];
};

export type SearchResult = {
  seq: number;
  offset: number;
  page: number;
  before: string;
  match: string;
  after: string;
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
    /** Machine-readable reason, e.g. "access_required" when not on the allowlist. */
    readonly code?: string,
  ) {
    super(message);
  }
}

/** The signed-in account isn't allowed in (yet). */
export function isAccessRequired(error: unknown) {
  return error instanceof ApiError && error.status === 403 && error.code === "access_required";
}

export function fetchLibrary(signal?: AbortSignal) {
  return request<{ items: LibraryItem[] }>("", { signal });
}

/** Add a PDF; on desktop it can go straight into a folder. */
export async function uploadDocument(
  file: File,
  options: { folderId?: string | null } = {},
): Promise<{ id: string }> {
  const body = new FormData();
  body.append("file", file);
  if (options.folderId) body.append("folderId", options.folderId);
  return request("", { method: "POST", body });
}

/** Put a document in a folder, or take it out (null). Desktop app only. */
export function moveToFolder(id: string, folderId: string | null) {
  return request<{ id: string; folderId: string | null }>(
    `/${enc(id)}/folder`,
    json("PUT", { folderId }),
  );
}

/** Keep a PDF off phones (true) or share it again (false). Desktop app only. */
export function setDocumentPrivate(id: string, isPrivate: boolean) {
  return request<{ id: string; isPrivate: boolean }>(
    `/${enc(id)}/private`,
    json("PUT", { isPrivate }),
  );
}

// ---- Share between devices (desktop and phone apps) ----

export type ShareStatus =
  | { active: false }
  | {
      active: true;
      /** What the QR code holds; null while this computer isn't on a network. */
      url: string | null;
      hosts: string[];
      port: number;
      /** SVG document of the QR code; null when `url` is. */
      qrSvg: string | null;
      deviceName: string;
      sharedCount: number;
      /** PDFs other devices sent here since sharing started. */
      received?: number;
    };

/** Start sharing to phones, or (while on) read the current address again. */
export function startSharing() {
  return apiRequest<ShareStatus>("/api/share", { method: "POST" });
}

export function stopSharing() {
  return apiRequest<void>("/api/share", { method: "DELETE" });
}

// ---- Receive from / send to another device (see local-core remote.ts) ----

export type RemoteDocument = {
  id: string;
  title: string;
  filename: string;
  sizeBytes: number;
  pageCount: number | null;
  hasThumbnail: boolean;
  createdAt: string;
  /** This library has it already (same file). */
  have: boolean;
};

export type Transfer = {
  id: string;
  title: string;
  direction: "receive" | "send";
  state: "queued" | "active" | "done" | "duplicate" | "failed";
  bytesDone: number;
  bytesTotal: number | null;
  error?: string;
  localId?: string;
};

export type RemoteStatus = {
  device: { deviceName: string; platform: string; accepts: string[] } | null;
  documents: RemoteDocument[];
  transfers: Transfer[];
};

/** Connect to another device's share, from the URL in its QR code. */
export function connectRemote(url: string) {
  return apiRequest<RemoteStatus>("/api/remote/connect", json("POST", { url }));
}

export function remoteStatus() {
  return apiRequest<RemoteStatus>("/api/remote");
}

export function receiveFromRemote(ids: string[]) {
  return apiRequest<RemoteStatus>("/api/remote/receive", json("POST", { ids }));
}

export function sendToRemote(ids: string[]) {
  return apiRequest<RemoteStatus>("/api/remote/send", json("POST", { ids }));
}

export function disconnectRemote() {
  return apiRequest<void>("/api/remote", { method: "DELETE" });
}

/** The other device's cover for one of its PDFs. */
export function remoteThumbnailUrl(id: string): string {
  return `${API_URL}/api/remote/thumbnail/${enc(id)}`;
}

// ---- The app around the page (the phone: camera, share sheet) ----

/** Open the camera to scan a QR code; null when the reader closed it. */
export function scanQrCode() {
  return apiRequest<{ url: string | null }>("/api/native/scan", { method: "POST" });
}

/** Hand a PDF to the system share sheet (WhatsApp, Drive, email…). */
export function shareFile(id: string) {
  return apiRequest<void>(`/api/native/share/${enc(id)}`, { method: "POST" });
}

// ---- Library folders (desktop app only) ----

export function fetchFolders(signal?: AbortSignal) {
  return apiRequest<{ folders: Folder[] }>("/api/folders", { signal });
}

export function createFolder(name: string) {
  return apiRequest<Folder>("/api/folders", json("POST", { name }));
}

export function renameFolder(id: string, name: string) {
  return apiRequest<Folder>(`/api/folders/${enc(id)}`, json("PATCH", { name }));
}

/** Delete a folder; its PDFs stay in the library. */
export function deleteFolder(id: string) {
  return apiRequest<void>(`/api/folders/${enc(id)}`, { method: "DELETE" });
}

/** Set the library cover color ("#rrggbb"), or null for the automatic cover. */
export function updateCoverColor(id: string, coverColor: string | null) {
  return request<{ id: string; coverColor: string | null }>(
    `/${enc(id)}`,
    json("PATCH", { coverColor }),
  );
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

export function fetchDocumentOutline(id: string, signal?: AbortSignal) {
  return request<DocumentOutline>(`/${enc(id)}/outline`, { signal });
}

/** Blocks touching PDF pages `fromPage`–`toPage` (inclusive). */
export function fetchDocumentPages(
  id: string,
  fromPage: number,
  toPage: number,
  signal?: AbortSignal,
) {
  return request<DocumentContent>(`/${enc(id)}/content?fromPage=${fromPage}&toPage=${toPage}`, {
    signal,
  });
}

export function searchDocument(id: string, q: string, signal?: AbortSignal) {
  return request<{ results: SearchResult[]; truncated: boolean }>(
    `/${enc(id)}/search?q=${enc(q)}`,
    { signal },
  );
}

/** First-page cover image (sent with the session cookie). */
export function thumbnailUrl(id: string): string {
  return `${API_URL}/api/documents/${enc(id)}/thumbnail`;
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

function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  return apiRequest<T>(`/api/documents${path}`, init);
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: "include",
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
    throw new ApiError(body?.error ?? defaultError(res.status), res.status, body?.code);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

// ---- Reading sessions, stats and cross-document highlights ----

/** Cumulative totals for one reading session; re-sending is safe. */
export type SessionTotals = {
  startedAt: string;
  activeSeconds: number;
  startSeq: number;
  endSeq: number;
  pagesRead: number;
  wordsRead: number;
};

export function putReadingSession(
  documentId: string,
  sessionId: string,
  totals: SessionTotals,
  options: { keepalive?: boolean } = {},
) {
  return request<void>(`/${enc(documentId)}/sessions/${enc(sessionId)}`, {
    ...json("PUT", totals),
    keepalive: options.keepalive,
  });
}

export type CalendarDay = { date: string; minutes: number };

export type StatsSummary = {
  streak: { current: number; best: number; readToday: boolean };
  week: { minutes: number; pagesRead: number; highlights: number; sessions: number };
  calendar: { days: CalendarDay[]; averageMinutes: number };
  library: { documents: number; finished: number; highlights: number };
  continue: {
    documentId: string;
    title: string;
    page: number | null;
    pageCount: number | null;
    progress: number;
    hasThumbnail?: boolean;
    coverColor?: string | null;
    section: { seq: number; text: string; level: number | null } | null;
    minutesLeft: number | null;
    minutesLeftInSection: number | null;
  } | null;
  wordsPerMinute: number;
};

export type StatsDetail = {
  from: string;
  to: string;
  /** One entry per day, oldest first, ending today. */
  daily: CalendarDay[];
  weekly: Array<{ weekStart: string; minutes: number; pagesRead: number; sessions: number }>;
  topDocuments: Array<{ documentId: string; title: string; minutes: number }>;
  /** Minutes per local hour, 0–23. */
  timeOfDay: Array<{ hour: number; minutes: number }>;
  streak: { current: number; best: number; readToday: boolean };
  totals: { minutes: number; sessions: number; pagesRead: number };
  averageSessionMinutes: number;
  wordsPerMinute: number;
};

export type NotebookHighlight = Highlight & {
  document: { id: string; title: string };
  section: { seq: number; text: string } | null;
};

export function fetchStatsSummary(tz: string, signal?: AbortSignal) {
  return apiRequest<StatsSummary>(`/api/stats/summary?tz=${enc(tz)}`, { signal });
}

export function fetchStatsDetail(tz: string, weeks: number, signal?: AbortSignal) {
  return apiRequest<StatsDetail>(`/api/stats/detail?tz=${enc(tz)}&weeks=${weeks}`, { signal });
}

export function fetchReadingRate(signal?: AbortSignal) {
  return apiRequest<{ wordsPerMinute: number }>(`/api/stats/reading-rate`, { signal });
}

export function fetchAllHighlights(signal?: AbortSignal) {
  return apiRequest<{ highlights: NotebookHighlight[] }>(`/api/highlights`, { signal });
}

// ---- Access and members (invite-only) ----

export type Access = "admin" | "member" | "none";
export type AccessRequestStatus = "pending" | "approved" | "denied";

/** How large a PDF someone may add (per member; set by the admin). */
export type UploadLimits = { maxPdfSizeMb: number; maxPdfPages: number };

export type AccessInfo = {
  user: { id: string; name: string; email: string };
  access: Access;
  /** Their upload limits; null without access. */
  limits: UploadLimits | null;
  /** Only for users without access: their request, if they've sent one. */
  request: { status: AccessRequestStatus; createdAt: string } | null;
};

export type Member = {
  email: string;
  role: "admin" | "member";
  createdAt: string | null;
  /** Null until the person signs in for the first time. */
  name: string | null;
  image: string | null;
  lastSeenAt: string | null;
  /** What deleting the account would remove. */
  documentCount?: number;
  highlightCount?: number;
  /** Their own limits; null = following the default. */
  maxPdfSizeMb: number | null;
  maxPdfPages: number | null;
  /** What actually applies to them. */
  limits: UploadLimits;
  /** The configured admin: pinned, can't be changed or removed. */
  owner: boolean;
};

export type AccessRequest = {
  id: string;
  email: string;
  name: string;
  image: string | null;
  message: string | null;
  status: AccessRequestStatus;
  createdAt: string;
  decidedAt: string | null;
};

export function fetchMyAccess(signal?: AbortSignal) {
  return apiRequest<AccessInfo>("/api/access/me", { signal });
}

export function requestAccess(message?: string) {
  return apiRequest<{ request: AccessInfo["request"] }>(
    "/api/access/requests",
    json("POST", { message: message || undefined }),
  );
}

export type MembersResponse = {
  members: Member[];
  /** Limits for members without their own. */
  defaults: UploadLimits;
  /** The most the admin can grant. */
  ceiling: UploadLimits;
};

export function fetchMembers(signal?: AbortSignal) {
  return apiRequest<MembersResponse>("/api/admin/members", { signal });
}

/** Set a member's own limits; null puts that one back on the default. */
export function updateMemberLimits(
  email: string,
  limits: { maxPdfSizeMb: number | null; maxPdfPages: number | null },
) {
  return apiRequest<{ member: unknown }>(`/api/admin/members/${enc(email)}`, json("PATCH", limits));
}

/** What happened to the welcome email: on its way, mail not set up, or couldn't be queued. */
export type EmailOutcome = "queued" | "disabled" | "failed";

export function inviteMember(email: string) {
  return apiRequest<{ member: Member; email: EmailOutcome }>(
    "/api/admin/members",
    json("POST", { email }),
  );
}

/** "revoke": off the allowlist, library kept. "delete": also deletes their account and data. */
export type RemoveMode = "revoke" | "delete";

export function removeMember(email: string, mode: RemoveMode) {
  return apiRequest<{ email: string; mode: RemoveMode; deletedAccount: boolean }>(
    `/api/admin/members/${enc(email)}?mode=${mode}`,
    { method: "DELETE" },
  );
}

export function fetchAccessRequests(signal?: AbortSignal) {
  return apiRequest<{ requests: AccessRequest[] }>("/api/admin/requests?status=pending", {
    signal,
  });
}

export function decideAccessRequest(id: string, decision: "approve" | "deny") {
  return apiRequest<{ ok: true; email?: EmailOutcome }>(
    `/api/admin/requests/${enc(id)}/${decision}`,
    {
      method: "POST",
    },
  );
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
