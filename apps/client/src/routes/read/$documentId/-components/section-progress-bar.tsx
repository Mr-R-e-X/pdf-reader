type SectionProgressBarProps = {
  /** 0–1 through the current section. */
  value: number;
};

/** Thin accent rule along the top edge: progress through this section. */
export default function SectionProgressBar({ value }: SectionProgressBarProps) {
  return (
    <div
      role="progressbar"
      aria-label="Progress through this section"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      className="pointer-events-none fixed inset-x-0 top-0 z-30 h-0.5"
    >
      <div
        className="h-full bg-accent transition-[width] duration-300 ease-standard"
        style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }}
      />
    </div>
  );
}
