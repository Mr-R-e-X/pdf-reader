import { createAuthClient } from "better-auth/react";
import { API_URL } from "./api.ts";
import { IS_DESKTOP } from "./platform.ts";

/**
 * The web signs in against its own API. The desktop app's API is local
 * (margin://app), so sign-in (for cloud save, later) goes to the cloud server.
 */
const AUTH_URL = IS_DESKTOP ? (import.meta.env.VITE_CLOUD_URL ?? "http://localhost:3000") : API_URL;

export const authClient = createAuthClient({
  baseURL: AUTH_URL,
  fetchOptions: { credentials: "include" },
});
