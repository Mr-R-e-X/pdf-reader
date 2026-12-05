import { useSignOut } from "@/hooks/use-sign-out";

type SignedInAsProps = {
  email: string;
  /** Wording for the sign-out link. */
  action?: string;
};

/** "Signed in as …" with a quiet way out to try another Google account. */
export default function SignedInAs({ email, action = "Use another account" }: SignedInAsProps) {
  const signOut = useSignOut();
  return (
    <div className="flex flex-col items-center gap-1.5 text-sm">
      <p className="text-fg-muted">
        Signed in as <span className="text-fg-secondary">{email}</span>
      </p>
      <button
        type="button"
        onClick={() => signOut.mutate()}
        disabled={signOut.isPending}
        className="text-fg-secondary underline-offset-4 hover:text-fg hover:underline disabled:opacity-60"
      >
        {signOut.isPending ? "Signing out…" : action}
      </button>
      {signOut.isError ? (
        <p role="alert" className="text-xs text-danger">
          {signOut.error.message}
        </p>
      ) : null}
    </div>
  );
}
