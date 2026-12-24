/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  /** "desktop" for the Electron build, "mobile" for the phone app's. */
  readonly VITE_TARGET?: "desktop" | "mobile";
  /** Desktop: the server cloud save signs in to (and, later, syncs with). */
  readonly VITE_CLOUD_URL?: string;
}
