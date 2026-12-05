import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type SegmentedProps<T extends string> = {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: ReactNode; title?: string }>;
  className?: string;
};

/** Pick one of a few options (radio group styled as a pill). */
export function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
}: SegmentedProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("flex rounded-full bg-soft p-1 text-sm", className)}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          title={option.title}
          onClick={() => onChange(option.value)}
          className={cn(
            "flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full px-3 whitespace-nowrap transition-colors [&_svg]:size-4",
            option.value === value
              ? "bg-surface-solid text-fg shadow-sm"
              : "text-fg-secondary hover:text-fg",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
