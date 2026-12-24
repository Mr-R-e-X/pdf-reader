import { ArrowLeftRight, Smartphone, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Segmented } from "@/components/ui/segmented";
import { startSharing, stopSharing, type ShareStatus } from "@/lib/api";
import { IS_MOBILE } from "@/lib/platform";
import { ReceivePanel, SendPanel, useRemote } from "./remote-panels";

/** How often to look at the network again while open (e.g. after joining a hotspot). */
const REFRESH_MS = 5_000;

/**
 * "Share to phone" (desktop app only): while open, this computer serves its
 * public PDFs to phones on the same network; the QR code tells the Margin
 * app where and holds a one-time key. Closing stops sharing.
 */
export default function ShareDialog() {
  return IS_MOBILE ? <PhoneShareDialog /> : <DesktopShareDialog />;
}

function DesktopShareDialog() {
  const [open, setOpen] = useState(false);
  const share = useSharing(open);

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)} className="-mr-3">
        <Smartphone aria-hidden="true" />
        Share to phone
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Share to phone</DialogTitle>
            <DialogDescription>
              Open Margin on your phone and scan this. Your phone can then take PDFs from this
              computer and send PDFs to it. Files go straight across, nothing is uploaded.
            </DialogDescription>
          </DialogHeader>
          <ShareBody share={share} />
        </DialogContent>
      </Dialog>
    </>
  );
}

type Tab = "share" | "receive" | "send";

type SendRequest = { ids: string[] };
const sendListeners = new Set<(request: SendRequest) => void>();

/** Open the phone's share dialog on "Send", with these PDFs picked. */
export function openSendToDevice(ids: string[]) {
  for (const listener of sendListeners) listener({ ids });
}

/**
 * The phone's "Share & receive": share this phone's PDFs with a QR code
 * (like the desktop's "Share to phone"), receive from another device's code,
 * or send PDFs to it.
 */
function PhoneShareDialog() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("receive");
  const [preselected, setPreselected] = useState<string[]>([]);
  const share = useSharing(open && tab === "share");
  const remote = useRemote(open);

  useEffect(() => {
    const listener = ({ ids }: SendRequest) => {
      setPreselected(ids);
      setTab("send");
      setOpen(true);
    };
    sendListeners.add(listener);
    return () => void sendListeners.delete(listener);
  }, []);

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => setOpen(true)}
        aria-label="Share and receive"
        title="Share and receive"
        className="-mr-2"
      >
        <ArrowLeftRight aria-hidden="true" />
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setPreselected([]);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Share &amp; receive</DialogTitle>
            <DialogDescription>
              Between this phone and a computer or another phone on the same Wi‑Fi or hotspot. Files
              go straight across, nothing is uploaded.
            </DialogDescription>
          </DialogHeader>
          <Segmented<Tab>
            label="What to do"
            value={tab}
            onChange={setTab}
            options={[
              { value: "receive", label: "Receive" },
              { value: "send", label: "Send" },
              { value: "share", label: "Share" },
            ]}
          />
          {tab === "share" ? <ShareBody share={share} phone /> : null}
          {tab === "receive" ? <ReceivePanel remote={remote} /> : null}
          {tab === "send" ? (
            <SendPanel key={preselected.join(",")} remote={remote} preselected={preselected} />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ShareBody({ share, phone = false }: { share: SharingState; phone?: boolean }) {
  const here = phone ? "this phone" : "this computer";
  if (share.error) {
    return (
      <p role="alert" className="text-danger">
        {share.error}
      </p>
    );
  }
  if (!share.status?.active) {
    return (
      <div className="grid h-64 place-items-center text-fg-muted">
        <Spinner />
      </div>
    );
  }
  const { url, qrSvg, hosts, port, sharedCount, deviceName, received = 0 } = share.status;
  if (!url || !qrSvg) {
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center text-fg-secondary [&_svg]:size-6">
        <WifiOff aria-hidden="true" className="text-fg-muted" />
        <p>
          {phone
            ? "This phone isn’t on Wi‑Fi. Join the same Wi‑Fi as the other device, or turn on this phone’s hotspot and connect the other device to it, and the code will appear here."
            : "This computer isn’t on a network. Connect it to Wi‑Fi, or to your phone’s hotspot, and the code will appear here."}
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-4">
      <img
        src={`data:image/svg+xml;utf8,${encodeURIComponent(qrSvg)}`}
        alt={phone ? "QR code for sharing from this phone" : "QR code for sharing to a phone"}
        className="size-60 rounded-control bg-white p-2"
      />
      <p className="text-center text-fg-secondary">
        {phone ? "On the other device, open Margin’s share window and scan this. " : null}
        {sharedCount === 1 ? "1 PDF" : `${sharedCount} PDFs`} will be shared · private ones stay on{" "}
        {here}.
      </p>
      {received > 0 ? (
        <p role="status" className="text-center text-sm font-medium text-fg">
          Received {received === 1 ? "1 PDF" : `${received} PDFs`}. They’re in your library.
        </p>
      ) : null}
      <p className="text-center text-xs text-fg-muted">
        {phone
          ? `The other device needs to be on the same Wi‑Fi as ${deviceName}, or on this phone’s hotspot.`
          : `Your phone needs to be on the same Wi‑Fi as ${deviceName}, or connect this computer to your phone’s hotspot.`}{" "}
        Some guest and office networks keep devices apart; a hotspot works there.
        <span className="mt-1 block tabular-nums">
          {hosts.map((host) => `${host}:${port}`).join(" · ")}
        </span>
      </p>
    </div>
  );
}

type SharingState = { status: ShareStatus | null; error: string | null };

/**
 * Start and stop requests go out one at a time, in order: a stop from a
 * dialog just closed always lands before the start of one opened again, so it
 * can't end the new session (and kill its QR code).
 */
let shareQueue: Promise<unknown> = Promise.resolve();
function queued<T>(request: () => Promise<T>): Promise<T> {
  const next = shareQueue.then(request, request);
  shareQueue = next.catch(() => {});
  return next;
}

/** Sharing is on exactly while `open`; refreshed so a network change shows up. */
function useSharing(open: boolean): SharingState {
  const [state, setState] = useState<SharingState>({ status: null, error: null });

  useEffect(() => {
    if (!open) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = () => {
      void queued(startSharing)
        .then(
          (status) => alive && setState({ status, error: null }),
          (error: unknown) =>
            alive &&
            setState({
              status: null,
              error: error instanceof Error ? error.message : "Couldn’t start sharing.",
            }),
        )
        .finally(() => {
          if (alive) timer = setTimeout(tick, REFRESH_MS);
        });
    };
    tick();

    return () => {
      alive = false;
      clearTimeout(timer);
      setState({ status: null, error: null });
      // Queued behind any start still on its way, so that can't turn sharing back on.
      void queued(stopSharing).catch(() => {});
    };
  }, [open]);

  return state;
}
