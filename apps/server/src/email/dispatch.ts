import { start } from "workflow/api";
import { mailEnabled } from "../lib/env.ts";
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
  if (!mailEnabled) return "disabled";
  try {
    await start(sendMemberEmail, [kind, to, invitedBy]);
    return "queued";
  } catch (error) {
    console.error(`Couldn’t queue the ${kind} email`, error);
    return "failed";
  }
}
