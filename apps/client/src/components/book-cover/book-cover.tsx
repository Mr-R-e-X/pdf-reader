import { useState } from "react";
import { isLightColor } from "@/lib/covers";
import { cn } from "@/lib/utils";

const COVERS = [
  "bg-cover-1",
  "bg-cover-2",
  "bg-cover-3",
  "bg-cover-4",
  "bg-cover-5",
  "bg-cover-6",
  "bg-cover-7",
  "bg-cover-8",
];

type BookCoverProps = React.PropsWithChildren<{
  /** Seeds the cloth color so a document keeps the same cover. */
  id: string;
  title: string;
  /** Small uppercase line under the title (author, page count…). */
  byline?: string;
  size?: "sm" | "md" | "lg";
  muted?: boolean;
  /** First-page image of the PDF. Without one (or if it fails to load) the generated cover shows. */
  thumbnailSrc?: string | null;
  /** A cover color the reader picked ("#rrggbb"). Wins over the thumbnail. */
  color?: string | null;
  className?: string;
}>;

/**
 * Book cover: the PDF's first page when there's a thumbnail, otherwise a
 * generated colored cloth with the title set in serif.
 */
export default function BookCover({
  id,
  title,
  byline,
  size = "md",
  muted = false,
  thumbnailSrc,
  color,
  className,
  children,
}: BookCoverProps) {
  const [failed, setFailed] = useState(false);
  const custom = color && !muted ? color : null;
  const image = thumbnailSrc && !failed && !muted && !custom ? thumbnailSrc : null;

  return (
    <div
      className={cn(
        "relative flex aspect-[3/4.3] flex-col justify-end overflow-hidden text-cover-fg",
        size === "sm"
          ? "rounded-l-[2px] rounded-r-[5px] px-2 py-2.5 shadow-cover-sm"
          : "rounded-l-[2px] rounded-r-[6px] px-3.5 py-4 shadow-cover",
        muted
          ? "bg-border text-fg-muted"
          : custom
            ? isLightColor(custom)
              ? "text-fg"
              : "text-cover-fg"
            : COVERS[hashString(id) % COVERS.length],
        className,
      )}
      style={custom ? { backgroundColor: custom } : undefined}
    >
      {image ? (
        <>
          <img
            src={image}
            alt=""
            loading="lazy"
            decoding="async"
            crossOrigin="use-credentials"
            draggable={false}
            onError={() => setFailed(true)}
            className="absolute inset-0 size-full bg-surface-solid object-cover object-top"
          />
          {/* Spine shading, so a white page still reads as a book. */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-fg/15 to-transparent"
          />
        </>
      ) : null}
      {children}
      {image ? null : (
        <>
          <b
            className={cn(
              "font-serif font-normal",
              size === "sm" ? "line-clamp-4 text-xs leading-tight" : "line-clamp-5 leading-[1.18]",
              size === "lg" ? "text-xl" : size === "md" ? "text-base" : null,
            )}
          >
            {coverTitle(title)}
          </b>
          {byline && size !== "sm" ? (
            <small className="mt-2 truncate text-xs tracking-wider uppercase opacity-70">
              {byline}
            </small>
          ) : null}
        </>
      )}
    </div>
  );
}

/** "MapReduce: Simplified…" → "MapReduce" — covers show the short title. */
function coverTitle(title: string) {
  const short = title.split(/[:–—]/)[0]?.trim();
  return short && short.length >= 3 ? short : title;
}

function hashString(value: string) {
  let hash = 0;
  for (let i = 0; i < value.length; i++) hash = (hash * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(hash);
}
