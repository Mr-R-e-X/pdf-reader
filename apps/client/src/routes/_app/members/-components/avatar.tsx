import { cn } from "@/lib/utils";

/** Initial in a soft circle, matching the account menu. */
export default function Avatar({ label, className }: { label: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-10 shrink-0 place-items-center rounded-full bg-soft font-serif text-base text-fg",
        className,
      )}
    >
      {label.slice(0, 1).toUpperCase()}
    </span>
  );
}
