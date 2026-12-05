import type { EmailOutcome } from "@/lib/api";

/** Toast description for the welcome email that goes with an invite or approval. */
export function emailNote(outcome: EmailOutcome | undefined, email: string) {
  if (outcome === "queued") return `We’re emailing ${email} a link to sign in.`;
  if (outcome === "failed") return `The email couldn’t be sent — let ${email} know to sign in.`;
  return `Let ${email} know to sign in with Google.`;
}
