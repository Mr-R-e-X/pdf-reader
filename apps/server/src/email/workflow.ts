import { FatalError } from "workflow";
import { appOrigin, mailEnabled } from "../lib/env.ts";
import { childLogger } from "../lib/logger.ts";
import { sendEmail } from "./mailer.ts";
import { memberEmail, type MemberEmailKind } from "./templates.ts";

/**
 * Durable member email: the send is a step, so a flaky SMTP connection is
 * retried by the workflow runtime instead of failing the admin's request.
 */
export async function sendMemberEmail(kind: MemberEmailKind, to: string, invitedBy: string) {
  "use workflow";

  return deliverMemberEmail(kind, to, invitedBy);
}

async function deliverMemberEmail(kind: MemberEmailKind, to: string, invitedBy: string) {
  "use step";

  // Settings won't appear between retries; stop instead of retrying.
  if (!mailEnabled) throw new FatalError("Outgoing mail isn't configured (SMTP_* settings).");
  const log = childLogger("email", { kind, to });
  const signInUrl = new URL("/login", appOrigin).href;
  const started = performance.now();
  try {
    const sent = await sendEmail(memberEmail({ kind, to, invitedBy, signInUrl }));
    log.info(
      { messageId: sent.messageId, durationMs: Math.round(performance.now() - started) },
      "email sent",
    );
    return sent;
  } catch (error) {
    // Logged per attempt; the workflow runtime retries the step.
    log.error({ err: error }, "email send failed");
    throw error;
  }
}
