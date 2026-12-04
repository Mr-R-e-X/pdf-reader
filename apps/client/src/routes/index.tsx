import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { uploadDocument } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { requireUser } from "@/lib/session";
import { libraryQuery } from "@/queries/document";
import LibraryList from "./-components/library-list";

export const Route = createFileRoute("/")({
  ssr: false,
  beforeLoad: async () => ({ user: await requireUser("/") }),
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(libraryQuery()).catch(() => undefined),
  component: Library,
});

function Library() {
  const queryClient = useQueryClient();
  const library = useQuery(libraryQuery());
  const upload = useMutation({
    mutationFn: uploadDocument,
    onSuccess: () => queryClient.refetchQueries({ queryKey: libraryQuery().queryKey }),
  });

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) upload.mutate(file);
    event.target.value = "";
  }

  return (
    <main className="page">
      <header className="hero">
        <div className="reader-header">
          <p className="eyebrow">PDF Reader</p>
          <ReaderAccount />
        </div>
        <h1>My library</h1>
        <p className="lede">
          Upload a PDF and read it like a book: adjustable text, page turns, bookmarks and
          highlights.
        </p>
        <label className={`upload ${upload.isPending ? "is-busy" : ""}`}>
          <input
            type="file"
            accept="application/pdf,.pdf"
            disabled={upload.isPending}
            onChange={onFileChange}
          />
          <span>{upload.isPending ? "Uploading…" : "Add a PDF"}</span>
        </label>
        {upload.isError ? (
          <p className="error" role="alert">
            {upload.error.message}
          </p>
        ) : null}
      </header>

      {library.status === "pending" ? <p role="status">Loading your library…</p> : null}
      {library.status === "error" ? (
        <div className="results">
          <p className="error" role="alert">
            {library.error.message}
          </p>
          <Button onClick={() => void library.refetch()}>Try again</Button>
        </div>
      ) : null}
      {library.status === "success" ? <LibraryList items={library.data.items} /> : null}
    </main>
  );
}

function ReaderAccount() {
  const { user } = Route.useRouteContext();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  async function signOut() {
    setPending(true);
    setError(false);
    try {
      const result = await authClient.signOut();
      if (result.error) {
        setError(true);
        return;
      }
      queryClient.clear();
      await navigate({ to: "/login", replace: true });
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="reader-account">
      <span>{user.name || user.email}</span>
      <Button onClick={signOut} disabled={pending}>
        {pending ? "Signing out…" : "Sign out"}
      </Button>
      {error ? <span role="alert">Couldn’t sign out. Please try again.</span> : null}
    </div>
  );
}
