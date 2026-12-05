import { useMutation } from "@tanstack/react-query";
import { Mail } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { inviteMember, type Member } from "@/lib/api";
import { emailNote } from "./email-note";
import { useRefreshMembers } from "./use-refresh-members";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Add an email to the allowlist; the server emails them a sign-in link (when
 * mail is set up). Typos are caught inline, the outcome comes as a toast.
 */
export default function InviteForm({ members }: { members: Member[] }) {
  const refresh = useRefreshMembers();
  const [email, setEmail] = useState("");
  const [problem, setProblem] = useState<string>();
  const invite = useMutation({
    mutationFn: (address: string) => inviteMember(address),
    onSuccess: async () => {
      setEmail("");
      await refresh();
    },
  });

  function submit() {
    const address = email.trim().toLowerCase();
    if (!EMAIL.test(address)) return setProblem("Enter a full email address.");
    if (members.some((m) => m.email === address)) return setProblem("Already a member.");
    setProblem(undefined);
    toast.promise(invite.mutateAsync(address), {
      loading: `Inviting ${address}…`,
      success: (result) => ({
        message: `Invited ${address}`,
        description: emailNote(result.email, address),
      }),
      error: (error: Error) => ({
        message: `Couldn’t invite ${address}`,
        description: error.message,
      }),
    });
  }

  return (
    <form
      className="mb-14"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex items-center gap-3">
        <label className="flex min-w-0 flex-1 items-center gap-2.5 border-b border-border py-2 text-fg-muted focus-within:border-fg-muted [&_svg]:size-5">
          <Mail aria-hidden="true" />
          <input
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setProblem(undefined);
            }}
            placeholder="Invite by email"
            aria-label="Email to invite"
            autoComplete="off"
            className="w-full bg-transparent text-base text-fg outline-none placeholder:text-fg-muted"
          />
        </label>
        <Button type="submit" variant="primary" disabled={invite.isPending || !email.trim()}>
          {invite.isPending ? "Inviting…" : "Invite"}
        </Button>
      </div>
      {problem ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {problem}
        </p>
      ) : (
        <p className="mt-3 text-sm text-fg-muted">
          They’ll get an email with a link, then sign in with Google using that address.
        </p>
      )}
    </form>
  );
}
