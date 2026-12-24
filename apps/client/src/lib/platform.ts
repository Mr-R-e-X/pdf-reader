/** Built for the desktop app (`vite --mode desktop`). */
export const IS_DESKTOP = import.meta.env.VITE_TARGET === "desktop";
/** Built for the phone app (`vite --mode mobile`), served from the phone itself. */
export const IS_MOBILE = import.meta.env.VITE_TARGET === "mobile";
/**
 * A local-library build (desktop or phone): no sign-in, the library lives on
 * this device, with folders, private PDFs and sharing between devices.
 */
export const IS_LOCAL = IS_DESKTOP || IS_MOBILE;
