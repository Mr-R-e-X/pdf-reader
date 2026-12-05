import { start } from "workflow/api";
import { mailEnabled } from "../lib/env.ts";
import { childLogger } from "../lib/logger.ts";
import type { MemberEmailKind } from "./templates.ts";
import { sendMemberEmail } from "./workflow.ts";

/** What happened to the email, for the admin's toast. */
export type EmailOutcome = "queued" | "disabled" | "failed";

/** Start the email workflow; never fails the request that triggered it. */
export async function queueMemberEmail(
  kind: MemberEmailKind,
  to: string,
  invitedBy: string,
): Promise<EmailOutcome> {
  const log = childLogger("email", { kind, to });
  if (!mailEnabled) {
    log.warn("email skipped: SMTP isn't configured");
    return "disabled";
  }
  try {
    const run = await start(sendMemberEmail, [kind, to, invitedBy]);
    log.info({ runId: run.runId }, "email queued");
    return "queued";
  } catch (error) {
    log.error({ err: error }, "couldn’t queue email");
    return "failed";
  }
}
