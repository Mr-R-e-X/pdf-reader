/**
 * Upload limits. Each member has their own (set by the admin on the Members
 * page); unset means the defaults, which fit any ebook (long technical books
 * and illustrated textbooks run to ~1,200 pages and ~40 MB). The ceiling caps
 * what the admin can grant, to protect server memory; the admin gets it.
 */
export type UploadLimits = { maxPdfSizeMb: number; maxPdfPages: number };

export const DEFAULT_LIMITS: UploadLimits = { maxPdfSizeMb: 50, maxPdfPages: 1_500 };
export const LIMIT_CEILING: UploadLimits = { maxPdfSizeMb: 200, maxPdfPages: 10_000 };

export const MIB = 1024 * 1024;
export const UNREADABLE_PDF = "This PDF is invalid or password-protected.";

export function tooLargeError(limits: UploadLimits) {
  return `PDFs can be up to ${limits.maxPdfSizeMb} MB.`;
}

export function tooManyPagesError(pageCount: number, maxPages: number) {
  return `This PDF has ${pageCount.toLocaleString("en-US")} pages; the limit is ${maxPages.toLocaleString("en-US")}.`;
}

const TOO_MANY_PAGES = /^This PDF has [\d,]+ pages; the limit is [\d,]+\.$/;

/** Failure messages written for the reader (shown as-is in the library). */
export function isReaderFacing(message: string) {
  return message === UNREADABLE_PDF || TOO_MANY_PAGES.test(message);
}
