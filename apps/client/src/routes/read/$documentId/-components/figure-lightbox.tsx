import { useEffect } from "react";

type FigureLightboxProps = {
  src: string;
  caption: string | undefined;
  onClose: () => void;
};

/** Full-screen view of a figure; click anywhere or press Escape to close. */
export default function FigureLightbox({ src, caption, onClose }: FigureLightboxProps) {
  useEffect(
    function closeOnEscape() {
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") onClose();
      };
      document.addEventListener("keydown", onKey);
      return () => document.removeEventListener("keydown", onKey);
    },
    [onClose],
  );

  return (
    <div
      role="dialog"
      aria-label="Figure"
      onClick={onClose}
      className="fixed inset-0 z-50 grid cursor-zoom-out place-content-center justify-items-center gap-3 bg-inverse/90 p-6"
    >
      <img
        src={src}
        alt={caption ?? "Figure"}
        crossOrigin="use-credentials"
        className="max-h-[calc(100svh-6rem)] max-w-[min(100%,1400px)] rounded-md bg-surface-solid object-contain"
      />
      {caption ? <p className="max-w-2xl text-center text-sm text-fg-inverse">{caption}</p> : null}
    </div>
  );
}
