import { indexOfBytes, utf8Decode, utf8Encode } from "./bytes.ts";

export type FormPart =
  | { kind: "field"; name: string; value: string }
  | { kind: "file"; name: string; filename: string; type: string; bytes: Uint8Array };

/**
 * Parse a multipart/form-data body. Hono's own parser goes through
 * `new Response(buffer).formData()`, which React Native can't do; this one
 * works on plain bytes everywhere.
 */
export function parseMultipart(body: Uint8Array, contentType: string): FormPart[] | null {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  // No header (some in-process requests drop it): the body's first line is the delimiter.
  const boundary = match?.[1] ?? match?.[2]?.trim() ?? sniffBoundary(body);
  if (!boundary) return null;
  const delimiter = utf8Encode(`--${boundary}`);
  const headerEnd = utf8Encode("\r\n\r\n");
  const parts: FormPart[] = [];

  let at = indexOfBytes(body, delimiter);
  if (at < 0) return null;
  for (;;) {
    at += delimiter.length;
    // "--" after a delimiter closes the body.
    if (body[at] === 0x2d && body[at + 1] === 0x2d) break;
    at += 2; // CRLF
    const headersAt = indexOfBytes(body, headerEnd, at);
    if (headersAt < 0) return null;
    const headers = utf8Decode(body.subarray(at, headersAt));
    const contentAt = headersAt + headerEnd.length;
    const next = indexOfBytes(body, delimiter, contentAt);
    if (next < 0) return null;
    // Content ends before the CRLF that precedes the next delimiter.
    const content = body.subarray(contentAt, next - 2);

    const disposition = /^content-disposition:(.*)$/im.exec(headers)?.[1] ?? "";
    const name = param(disposition, "name");
    const filename = param(disposition, "filename");
    if (name !== null) {
      if (filename !== null) {
        const type = /^content-type:\s*(.*)$/im.exec(headers)?.[1]?.trim() ?? "";
        parts.push({ kind: "file", name, filename, type, bytes: content.slice() });
      } else {
        parts.push({ kind: "field", name, value: utf8Decode(content) });
      }
    }
    at = next;
  }
  return parts;
}

function param(header: string, key: string): string | null {
  // filename*=UTF-8''... wins over filename="..." (RFC 6266).
  const extended = new RegExp(`;\\s*${key}\\*=([^']*)'[^']*'([^;]+)`, "i").exec(header);
  if (extended) {
    try {
      return decodeURIComponent(extended[2]!.trim());
    } catch {
      // fall through to the plain form
    }
  }
  const quoted = new RegExp(`;\\s*${key}="((?:[^"\\\\]|\\\\.)*)"`, "i").exec(header);
  if (quoted) return quoted[1]!.replace(/\\(.)/g, "$1");
  const bare = new RegExp(`;\\s*${key}=([^;\\s]+)`, "i").exec(header);
  return bare ? bare[1]! : null;
}

function sniffBoundary(body: Uint8Array): string | null {
  if (body[0] !== 0x2d || body[1] !== 0x2d) return null;
  const end = indexOfBytes(body.subarray(0, 200), utf8Encode("\r\n"));
  return end > 2 ? utf8Decode(body.subarray(2, end)) : null;
}
