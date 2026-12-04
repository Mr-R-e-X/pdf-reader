import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { uploadDocument } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { documentStatusQuery } from "@/queries/document";
import DocumentResults from "./-components/document-results";

export const Route = createFileRoute("/")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { documentId?: string } =>
    typeof search.documentId === "string" ? { documentId: search.documentId } : {},
  beforeLoad: async ({ search }) => {
    const session = await authClient.getSession().catch(() => null);
    if (!session?.data) {
      throw redirect({ to: "/login", search: { documentId: search.documentId }, replace: true });
    }
    return { user: session.data.user };
  },
  loaderDeps: ({ search }) => ({ documentId: search.documentId }),
  loader: async ({ context, deps }) => {
    if (deps.documentId) {
      return context.queryClient
        .ensureQueryData(documentStatusQuery(deps.documentId))
        .catch(() => undefined);
    }
  },
  component: Home,
});

function Home() {
  const { documentId } = Route.useSearch();
  const initialStatus = Route.useLoaderData();
  const navigate = Route.useNavigate();
  const upload = useMutation({
    mutationFn: uploadDocument,
    onSuccess: ({ id }) => navigate({ search: { documentId: id } }),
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
        <h1>Parse a PDF</h1>
        <p className="lede">Upload a PDF to extract its text in the background.</p>
        <label className={`upload ${upload.isPending ? "is-busy" : ""}`}>
          <input
            type="file"
            accept="application/pdf,.pdf"
            disabled={upload.isPending}
            onChange={onFileChange}
          />
          <span>{upload.isPending ? "Uploading…" : "Choose PDF"}</span>
        </label>
        {upload.isError ? (
          <p className="error" role="alert">
            {upload.error.message}
          </p>
        ) : null}
      </header>

      {documentId ? (
        <DocumentResults key={documentId} documentId={documentId} initialStatus={initialStatus} />
      ) : null}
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
