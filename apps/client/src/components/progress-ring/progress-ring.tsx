import { cn } from "@/lib/utils";

type ProgressRingProps = React.PropsWithChildren<{
  /** 0–1. */
  value: number;
  /** Rendered size in px. */
  size?: number;
  stroke?: number;
  className?: string;
  label?: string;
}>;

/** Thin accent ring on a hairline track; children are centered inside. */
export default function ProgressRing({
  value,
  size = 64,
  stroke = 3,
  className,
  label,
  children,
}: ProgressRingProps) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.min(1, Math.max(0, value));
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      className={cn("relative inline-grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <svg viewBox={`0 0 ${size} ${size}`} className="absolute inset-0" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          className="stroke-border"
        />
        {v > 0 ? (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${(v * c).toFixed(2)} ${c.toFixed(2)}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            className="stroke-accent"
          />
        ) : null}
      </svg>
      {children ? <span className="relative">{children}</span> : null}
    </span>
  );
}
