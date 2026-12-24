import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CircleAlert, FileDown, FileUp, Monitor, ScanLine, Smartphone } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  connectRemote,
  disconnectRemote,
  receiveFromRemote,
  remoteStatus,
  remoteThumbnailUrl,
  scanQrCode,
  sendToRemote,
  type RemoteStatus,
  type Transfer,
} from "@/lib/api";
import { documentTitle } from "@/lib/library";
import { cn } from "@/lib/utils";
import { libraryQuery } from "@/queries/document";

/** Transfers in flight are polled this often. */
const POLL_MS = 600;

export type RemoteState = {
  status: RemoteStatus | null;
  connecting: boolean;
  error: string | null;
  /** Scan the other device's QR code and connect to it. */
  scan(): Promise<void>;
  receive(ids: string[]): Promise<void>;
  send(ids: string[]): Promise<void>;
  disconnect(): void;
};

/**
 * The connection to another device's share (one at a time). Polls while
 * files move, refreshes the library when they land, and lets go when the
 * dialog closes with nothing in flight.
 */
export function useRemote(open: boolean): RemoteState {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<RemoteStatus | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const landed = useRef(0);

  const busy = Boolean(status?.transfers.some((t) => t.state === "queued" || t.state === "active"));

  const apply = useCallback(
    (next: RemoteStatus) => {
      setStatus(next);
      const done = next.transfers.filter(
        (t) => t.direction === "receive" && t.state === "done",
      ).length;
      if (done !== landed.current) {
        landed.current = done;
        void queryClient.invalidateQueries({ queryKey: libraryQuery().queryKey });
      }
    },
    [queryClient],
  );

  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => {
      remoteStatus().then(apply, () => {});
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [busy, apply]);

  useEffect(() => {
    if (open || busy || !status?.device) return;
    let current = true;
    void disconnectRemote()
      .catch(() => {})
      .then(() => {
        if (current) setStatus(null);
      });
    return () => {
      current = false;
    };
  }, [open, busy, status?.device]);

  return {
    status,
    connecting,
    error,
    async scan() {
      setError(null);
      try {
        const { url } = await scanQrCode();
        if (!url) return;
        setConnecting(true);
        landed.current = 0;
        apply(await connectRemote(url));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn’t connect.");
      } finally {
        setConnecting(false);
      }
    },
    async receive(ids) {
      setError(null);
      try {
        apply(await receiveFromRemote(ids));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn’t start receiving.");
      }
    },
    async send(ids) {
      setError(null);
      try {
        apply(await sendToRemote(ids));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn’t start sending.");
      }
    },
    disconnect() {
      void disconnectRemote().catch(() => {});
      setStatus(null);
    },
  };
}

function Connect({ remote, what }: { remote: RemoteState; what: "receive" | "send" }) {
  return (
    <div className="flex flex-col items-center gap-4 py-6 text-center text-fg-secondary">
      <ScanLine aria-hidden="true" className="size-8 text-fg-muted" />
      <p>
        {what === "receive"
          ? "On the computer, open Share to phone. On another phone, open Share & receive, then Share. Then scan the code it shows."
          : "Open the share window on the other device (Share to phone on a computer, Share on a phone) and scan its code."}
      </p>
      <Button variant="primary" onClick={() => void remote.scan()} disabled={remote.connecting}>
        {remote.connecting ? <Spinner /> : <ScanLine aria-hidden="true" />}
        {remote.connecting ? "Connecting…" : "Scan code"}
      </Button>
      {remote.error ? (
        <p role="alert" className="text-sm text-danger">
          {remote.error}
        </p>
      ) : null}
    </div>
  );
}

function Connected({ remote }: { remote: RemoteState }) {
  const device = remote.status!.device!;
  const Icon = device.platform === "desktop" ? Monitor : Smartphone;
  return (
    <div className="flex items-center gap-2 rounded-control bg-soft px-3 py-2 text-sm">
      <Icon aria-hidden="true" className="size-4 shrink-0 text-fg-muted" />
      <span className="min-w-0 flex-1 truncate">
        Connected to <span className="font-medium text-fg">{device.deviceName}</span>
      </span>
      <button
        type="button"
        onClick={remote.disconnect}
        className="text-fg-secondary underline-offset-2 hover:text-fg hover:underline"
      >
        Disconnect
      </button>
    </div>
  );
}

/** Pick from the other device's PDFs and bring them here. */
export function ReceivePanel({ remote }: { remote: RemoteState }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const status = remote.status;
  if (!status?.device) return <Connect remote={remote} what="receive" />;

  const transfers = status.transfers.filter((t) => t.direction === "receive");
  const moving = new Set(transfers.filter((t) => t.state !== "failed").map((t) => t.id));
  const available = status.documents.filter((d) => !d.have && !moving.has(d.id));
  const chosen = [...picked].filter((id) => available.some((d) => d.id === id));

  function toggle(id: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <Connected remote={remote} />
      {status.documents.length === 0 ? (
        <p className="py-6 text-center text-fg-muted">
          {status.device.deviceName} isn’t sharing any PDFs. Private ones stay hidden.
        </p>
      ) : (
        <ul className="-mx-1 flex max-h-[45dvh] flex-col overflow-y-auto">
          {status.documents.map((doc) => {
            const transfer = transfers.find((t) => t.id === doc.id);
            const disabled = doc.have || moving.has(doc.id);
            return (
              <li key={doc.id}>
                <label
                  className={cn(
                    "flex items-center gap-3 rounded-control px-1 py-2",
                    !disabled && "active:bg-soft",
                  )}
                >
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-current"
                    checked={disabled ? doc.have : picked.has(doc.id)}
                    disabled={disabled}
                    onChange={() => toggle(doc.id)}
                  />
                  <Cover src={doc.hasThumbnail ? remoteThumbnailUrl(doc.id) : null} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-fg">{doc.title}</span>
                    <span className="block text-xs text-fg-muted">
                      {transfer ? (
                        <TransferLine transfer={transfer} />
                      ) : doc.have ? (
                        "Already in your library"
                      ) : (
                        <>
                          {formatSize(doc.sizeBytes)}
                          {doc.pageCount ? ` · ${doc.pageCount} pages` : null}
                        </>
                      )}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {remote.error ? (
        <p role="alert" className="text-sm text-danger">
          {remote.error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        {available.length > 1 ? (
          <Button
            variant="ghost"
            onClick={() =>
              setPicked(
                chosen.length === available.length
                  ? new Set()
                  : new Set(available.map((d) => d.id)),
              )
            }
          >
            {chosen.length === available.length ? "Pick none" : "Pick all"}
          </Button>
        ) : null}
        <Button
          variant="primary"
          disabled={chosen.length === 0}
          onClick={() => {
            void remote.receive(chosen);
            setPicked(new Set());
          }}
        >
          <FileDown aria-hidden="true" />
          Receive{chosen.length ? ` ${chosen.length}` : ""}
        </Button>
      </div>
    </div>
  );
}

/** Pick PDFs from this library and send them to the other device. */
export function SendPanel({ remote, preselected }: { remote: RemoteState; preselected: string[] }) {
  const { data } = useQuery(libraryQuery());
  const [picked, setPicked] = useState<Set<string>>(() => new Set(preselected));

  const status = remote.status;
  if (!status?.device) return <Connect remote={remote} what="send" />;
  const transfers = status.transfers.filter((t) => t.direction === "send");
  const items = (data?.items ?? []).filter((item) => item.status !== "failed");
  const canUpload = status.device.accepts.includes("upload");

  function toggle(id: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const chosen = [...picked].filter(
    (id) =>
      items.some((i) => i.id === id) && !transfers.some((t) => t.id === id && t.state !== "failed"),
  );

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <Connected remote={remote} />
      {!canUpload ? (
        <p role="alert" className="text-sm text-danger">
          {status.device.deviceName} can’t receive files yet. Update Margin there.
        </p>
      ) : null}
      <ul className="-mx-1 flex max-h-[45dvh] flex-col overflow-y-auto">
        {items.map((item) => {
          const transfer = transfers.find((t) => t.id === item.id);
          const disabled = Boolean(transfer && transfer.state !== "failed");
          return (
            <li key={item.id}>
              <label className="flex items-center gap-3 rounded-control px-1 py-2 active:bg-soft">
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-current"
                  checked={disabled || picked.has(item.id)}
                  disabled={disabled || !canUpload}
                  onChange={() => toggle(item.id)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-fg">{documentTitle(item)}</span>
                  <span className="block text-xs text-fg-muted">
                    {transfer ? (
                      <TransferLine transfer={transfer} />
                    ) : item.isPrivate ? (
                      "Private"
                    ) : null}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {remote.error ? (
        <p role="alert" className="text-sm text-danger">
          {remote.error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button
          variant="primary"
          disabled={chosen.length === 0 || !canUpload}
          onClick={() => {
            void remote.send(chosen);
            setPicked(new Set());
          }}
        >
          <FileUp aria-hidden="true" />
          Send{chosen.length ? ` ${chosen.length}` : ""}
        </Button>
      </div>
    </div>
  );
}

function TransferLine({ transfer: t }: { transfer: Transfer }) {
  if (t.state === "failed") {
    return (
      <span className="inline-flex items-center gap-1 text-danger">
        <CircleAlert aria-hidden="true" className="size-3" />
        {t.error ?? "Failed"}
      </span>
    );
  }
  if (t.state === "done" || t.state === "duplicate") {
    return (
      <span className="inline-flex items-center gap-1">
        <Check aria-hidden="true" className="size-3" />
        {t.state === "duplicate"
          ? t.direction === "send"
            ? "They have it already"
            : "Already in your library"
          : t.direction === "send"
            ? "Sent"
            : "Received"}
      </span>
    );
  }
  if (t.state === "queued") return <>Waiting…</>;
  const pct = t.bytesTotal ? Math.min(100, Math.round((t.bytesDone / t.bytesTotal) * 100)) : null;
  return (
    <span className="tabular-nums">
      {t.direction === "send" ? "Sending" : "Receiving"}
      {pct === null ? "…" : ` ${pct}%`}
    </span>
  );
}

function Cover({ src }: { src: string | null }) {
  return src ? (
    <img src={src} alt="" className="h-12 w-9 shrink-0 rounded-sm bg-soft object-cover" />
  ) : (
    <span aria-hidden="true" className="h-12 w-9 shrink-0 rounded-sm bg-soft" />
  );
}

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
