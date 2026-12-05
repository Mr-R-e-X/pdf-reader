import type { Email } from "./mailer.ts";

/** Why a member is being emailed: invited by the admin, or their request approved. */
export type MemberEmailKind = "invited" | "approved";

export type MemberEmailInput = {
  kind: MemberEmailKind;
  to: string;
  /** Who sent the invite, shown in the copy. */
  invitedBy: string;
  /** Where "Open Margin" leads (the sign-in page). */
  signInUrl: string;
};

// Margin's paper palette, inlined: mail clients ignore stylesheets and variables.
const C = {
  page: "#f2ebdd",
  card: "#fbf7ef",
  border: "#e2d7c3",
  fg: "#33291f",
  secondary: "#6a5d4d",
  muted: "#a09380",
  accent: "#a07d3b",
  inverse: "#33291f",
  inverseFg: "#f2ebdd",
};
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

/** The member email: subject, a quiet HTML card, and a plain-text twin. */
export function memberEmail({ kind, to, invitedBy, signInUrl }: MemberEmailInput): Email {
  const copy =
    kind === "invited"
      ? {
          subject: "You’re invited to Margin",
          preheader: `${invitedBy} added you to Margin, a quiet place to read.`,
          headline: "You’re invited.",
          body: `${invitedBy} added you to Margin — a quiet place to read your PDFs, keep highlights, and pick up where you left off.`,
        }
      : {
          subject: "You’re in — welcome to Margin",
          preheader: "Your request to join Margin was approved.",
          headline: "You’re in.",
          body: "Your request to join Margin was approved. Your library is ready whenever you are.",
        };
  const note = `Sign in with Google as ${to}.`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${escape(copy.subject)}</title>
</head>
<body style="margin:0;padding:0;background:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escape(copy.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page};">
  <tr><td align="center" style="padding:48px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;">
      <tr><td align="center" style="padding-bottom:32px;font-family:${SERIF};font-style:italic;font-size:22px;color:${C.fg};">margin</td></tr>
      <tr><td style="background:${C.card};border:1px solid ${C.border};border-radius:16px;padding:40px 36px;">
        <h1 style="margin:0;font-family:${SERIF};font-weight:300;font-size:32px;line-height:1.2;letter-spacing:-0.01em;color:${C.fg};">${escape(copy.headline)}</h1>
        <div style="width:40px;height:1px;background:${C.accent};margin:24px 0;line-height:1px;font-size:1px;">&nbsp;</div>
        <p style="margin:0 0 28px;font-family:${SANS};font-size:15px;line-height:1.6;color:${C.secondary};">${escape(copy.body)}</p>
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td style="border-radius:999px;background:${C.inverse};">
            <a href="${escape(signInUrl)}" style="display:inline-block;padding:12px 24px;font-family:${SANS};font-size:14px;font-weight:500;color:${C.inverseFg};text-decoration:none;border-radius:999px;">Open Margin</a>
          </td>
        </tr></table>
        <p style="margin:28px 0 0;font-family:${SANS};font-size:13px;line-height:1.5;color:${C.muted};">${escape(note)}</p>
      </td></tr>
      <tr><td align="center" style="padding-top:24px;font-family:${SANS};font-size:12px;line-height:1.5;color:${C.muted};">
        You’re receiving this because ${escape(to)} was given access to Margin.
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;

  const text = [
    copy.headline,
    "",
    copy.body,
    "",
    `Open Margin: ${signInUrl}`,
    note,
    "",
    `You’re receiving this because ${to} was given access to Margin.`,
  ].join("\n");

  return { to, subject: copy.subject, html, text };
}

function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
