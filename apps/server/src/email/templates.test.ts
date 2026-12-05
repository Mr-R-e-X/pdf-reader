import { describe, expect, test } from "bun:test";
import { memberEmail } from "./templates.ts";

const base = { to: "reader@example.com", signInUrl: "https://margin.test/login" };

describe("member email template", () => {
  test("an invite names the inviter and links to sign-in", () => {
    const email = memberEmail({ ...base, kind: "invited", invitedBy: "Souvik" });
    expect(email.subject).toBe("You’re invited to Margin");
    expect(email.to).toBe(base.to);
    expect(email.html).toContain('href="https://margin.test/login"');
    expect(email.html).toContain("Souvik added you to Margin");
    expect(email.text).toContain("Open Margin: https://margin.test/login");
    expect(email.text).toContain(`Sign in with Google as ${base.to}.`);
  });

  test("an approval has its own copy", () => {
    const email = memberEmail({ ...base, kind: "approved", invitedBy: "Souvik" });
    expect(email.subject).toBe("You’re in — welcome to Margin");
    expect(email.html).toContain("Your request to join Margin was approved.");
  });

  test("names are escaped in the HTML", () => {
    const email = memberEmail({ ...base, kind: "invited", invitedBy: "<b>Eve</b>" });
    expect(email.html).not.toContain("<b>Eve</b>");
    expect(email.html).toContain("&lt;b&gt;Eve&lt;/b&gt;");
  });
});
