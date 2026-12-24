/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  /** "desktop" for the Electron build. */
  readonly VITE_TARGET?: "desktop";
  /** Desktop: the server cloud save signs in to (and, later, syncs with). */
  readonly VITE_CLOUD_URL?: string;
}
