import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { fetchDocument, type DocumentStatus, type UploadSummary } from "@/lib/api";
import { documentStatusQuery } from "@/queries/document";

type DocumentResultsProps = {
  documentId: string;
  initialStatus?: DocumentStatus;
};

export default function DocumentResults({ documentId, initialStatus }: DocumentResultsProps) {
  const query = useQuery({ ...documentStatusQuery(documentId), initialData: initialStatus });

  switch (query.status) {
    case "pending":
      return <p role="status">Loading PDF status…</p>;
    case "error":
      return (
        <div className="results">
          <p className="error" role="alert">
            {query.error.message}
          </p>
          <Button onClick={() => void query.refetch()}>Check status again</Button>
        </div>
      );
    case "success":
      switch (query.data.status) {
        case "queued":
          return <p role="status">Queued · {query.data.filename}</p>;
        case "processing":
          return <p role="status">Processing · {query.data.filename}</p>;
        case "failed":
          return (
            <p className="error" role="alert">
              {query.data.error}
            </p>
          );
        case "completed":
          return <ParsedDocument summary={query.data.document} />;
      }
  }
}

type ParsedDocumentProps = {
  summary: UploadSummary;
};

function ParsedDocument({ summary }: ParsedDocumentProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rawJson, setRawJson] = useState<unknown>(null);
  const [selectedPage, setSelectedPage] = useState(summary.pages[0]?.pageNumber ?? 1);
  const [showJson, setShowJson] = useState(false);

  async function loadRawPage(pageNumber: number) {
    setBusy(true);
    setError(null);
    try {
      const doc = await fetchDocument(summary.id);
      const page = Array.isArray(doc.pages)
        ? doc.pages.find((p: { pageNumber?: number }) => p.pageNumber === pageNumber)
        : null;
      setSelectedPage(pageNumber);
      setRawJson(page ?? doc);
      setShowJson(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load page");
    } finally {
      setBusy(false);
    }
  }

  const active = summary.pages.find((p) => p.pageNumber === selectedPage);

  return (
    <section className="results">
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="meta">
        <div>
          <span className="label">File</span>
          <strong>{summary.filename}</strong>
        </div>
        <div>
          <span className="label">Document</span>
          <code>{summary.id}</code>
        </div>
        <div>
          <span className="label">Pages</span>
          <strong>{summary.pageCount}</strong>
        </div>
      </div>

      <div className="pager">
        {summary.pages.map((page) => (
          <Button
            key={page.pageNumber}
            type="button"
            className={page.pageNumber === selectedPage ? "active" : ""}
            onClick={() => setSelectedPage(page.pageNumber)}
          >
            {page.pageNumber}
          </Button>
        ))}
      </div>

      {active ? (
        <article className="page-card">
          <div className="page-head">
            <h2>Page {active.pageNumber}</h2>
            <p>
              {active.width}×{active.height} · {active.runCount} runs · {active.wordCount} words ·{" "}
              {active.lineCount} lines
            </p>
            <Button
              type="button"
              className="ghost"
              disabled={busy}
              onClick={() => loadRawPage(active.pageNumber)}
            >
              {showJson ? "Refresh JSON" : "Load full page JSON"}
            </Button>
          </div>
          <ol className="lines">
            {active.lines.map((line, index) => (
              <li key={`${active.pageNumber}-${index}`}>{line}</li>
            ))}
          </ol>
        </article>
      ) : null}

      {showJson ? (
        <details open className="json">
          <summary>Page JSON</summary>
          <pre>{JSON.stringify(rawJson, null, 2)}</pre>
        </details>
      ) : null}
    </section>
  );
}
