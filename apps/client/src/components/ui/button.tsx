import type { ComponentProps } from "react";

type ButtonProps = ComponentProps<"button">;

export function Button({ className, type = "button", ...props }: ButtonProps) {
  return <button {...props} type={type} className={className ? `button ${className}` : "button"} />;
}
