import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

type ButtonVariant = "secondary" | "primary" | "ghost" | "danger";
type ButtonSize = "sm" | "md" | "icon";

const BASE =
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap transition-colors duration-150 ease-standard disabled:pointer-events-none disabled:opacity-60 [&_svg]:size-[1.125rem] [&_svg]:shrink-0";

const VARIANTS: Record<ButtonVariant, string> = {
  secondary: "border border-border bg-surface-solid text-fg hover:bg-soft",
  primary: "bg-inverse text-fg-inverse hover:opacity-90",
  ghost: "text-fg-secondary hover:bg-soft hover:text-fg",
  danger: "bg-danger text-fg-inverse hover:bg-danger-hover",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-sm",
  md: "h-10 px-4 text-sm",
  icon: "size-10",
};

/** Class string for elements that should look like a button (e.g. a `Link`). */
export function buttonClasses({
  variant = "secondary",
  size = "md",
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  return cn(BASE, VARIANTS[variant], SIZES[size], className);
}

type ButtonProps = ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
};

export function Button({
  className,
  type = "button",
  variant,
  size,
  icon,
  children,
  ...props
}: ButtonProps) {
  return (
    <button {...props} type={type} className={buttonClasses({ variant, size, className })}>
      {icon}
      {children}
    </button>
  );
}
