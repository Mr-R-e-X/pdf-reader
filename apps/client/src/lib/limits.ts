import type { UploadLimits } from "./api.ts";

const MB = 1024 * 1024;

/** "50 MB · 1,500 pages max" */
export function limitsHint(limits: UploadLimits) {
  return `${limits.maxPdfSizeMb} MB · ${limits.maxPdfPages.toLocaleString("en-US")} pages max`;
}

export function tooLargeMessage(limits: UploadLimits) {
  return `PDFs can be up to ${limits.maxPdfSizeMb} MB.`;
}

export function isTooLarge(file: File, limits: UploadLimits) {
  return file.size > limits.maxPdfSizeMb * MB;
}
