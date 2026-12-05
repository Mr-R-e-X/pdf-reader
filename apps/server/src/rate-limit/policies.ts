/**
 * What's limited, and how hard. Each policy is a fixed window (`limit`
 * requests per `windowSeconds`); going over is a strike, and strikes block
 * for progressively longer (`penaltiesSeconds`, last one repeats). Strikes
 * are forgiven after `decaySeconds` without a violation.
 */
export type RateLimitPolicy = {
  name: string;
  limit: number;
  windowSeconds: number;
  /** For messages: "Too many {noun}." */
  noun: string;
  penaltiesSeconds?: readonly number[];
  decaySeconds?: number;
};

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/** 1 min → 5 min → 15 min → 1 h → 6 h. */
export const DEFAULT_PENALTIES = [MINUTE, 5 * MINUTE, 15 * MINUTE, HOUR, 6 * HOUR] as const;
export const DEFAULT_DECAY_SECONDS = 24 * HOUR;

export const POLICIES = {
  /** PDF uploads: parsing is the most expensive thing the server does. */
  upload: { name: "upload", limit: 20, windowSeconds: HOUR, noun: "uploads" },
  /** Every other change (progress saves, highlights, reading heartbeats…), per user. */
  write: { name: "write", limit: 300, windowSeconds: MINUTE, noun: "changes" },
  /** Full-text search across a document. */
  search: { name: "search", limit: 60, windowSeconds: MINUTE, noun: "searches" },
  /** "Request access" from people who aren't members yet. */
  accessRequest: { name: "access-request", limit: 5, windowSeconds: HOUR, noun: "access requests" },
  /** Admin invites (each one may send an email). */
  invite: { name: "invite", limit: 50, windowSeconds: HOUR, noun: "invites" },
  /** Starting Google sign-in and its callback, per IP (nobody is signed in yet). */
  signIn: { name: "sign-in", limit: 20, windowSeconds: 10 * MINUTE, noun: "sign-in attempts" },
} satisfies Record<string, RateLimitPolicy>;
