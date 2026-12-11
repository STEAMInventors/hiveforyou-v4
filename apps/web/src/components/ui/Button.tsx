import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "outline" | "quiet" | "text";
export type ButtonSize = "default" | "small";

const BASE =
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-[7px] whitespace-nowrap rounded-button border text-[13.5px] font-semibold no-underline transition-colors h-10 min-h-10 px-[13px] max-[759px]:h-[44px] max-[759px]:min-h-[44px] touch:h-[44px] touch:min-h-[44px] touch:min-w-[44px] disabled:cursor-not-allowed disabled:opacity-50";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "border-blue-deep bg-blue-deep text-paper hover:bg-blue-press",
  secondary: "border-line-strong bg-paper text-ink hover:bg-hover",
  outline: "border-blue-deep bg-paper text-blue-deep hover:bg-blue-wash",
  quiet: "border-transparent bg-transparent text-ink-2 hover:bg-hover",
  text: "border-transparent bg-transparent px-1.5 text-blue-deep hover:bg-blue-wash",
};

const SIZE: Record<ButtonSize, string> = {
  default: "",
  small: "!h-8 !min-h-8 !px-2.5 !text-meta max-[759px]:!h-[44px] max-[759px]:!min-h-[44px]",
};

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
};

export function Button({ variant = "primary", size = "default", className = "", children, type = "button", ...rest }: ButtonProps) {
  return (
    <button type={type} className={`${BASE} ${VARIANT[variant]} ${SIZE[size]} ${className}`.trim()} {...rest}>
      {children}
    </button>
  );
}
