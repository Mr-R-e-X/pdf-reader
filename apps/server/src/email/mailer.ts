import nodemailer, { type Transporter } from "nodemailer";
import { env, mailEnabled } from "../lib/env.ts";

let transport: Transporter | undefined;

/** SMTP transport from the `SMTP_*` settings; created on first use. */
function mailer() {
  if (!mailEnabled) throw new Error("Outgoing mail isn't configured (SMTP_* settings).");
  transport ??= nodemailer.createTransport({
    // SMTP_SERVICE holds the host name, e.g. smtp.gmail.com.
    host: env.SMTP_SERVICE,
    port: env.SMTP_PORT,
    // 465 is TLS from the start; other ports upgrade with STARTTLS.
    secure: env.SMTP_PORT === 465,
    auth: { user: env.SMTP_EMAIL, pass: env.SMTP_EMAIL_PASSWORD },
  });
  return transport;
}

export type Email = { to: string; subject: string; html: string; text: string };

export async function sendEmail(email: Email) {
  const info = await mailer().sendMail({ from: env.SMTP_FROM ?? env.SMTP_EMAIL, ...email });
  return { messageId: info.messageId };
}
