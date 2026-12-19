"use client";

import Link from "next/link";
import type { ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "disabled" | "lime" | "white";

const styles: Record<Variant, string> = {
  primary:
    "bg-ink text-lime border-ink shadow-hard hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-hard-sm",
  secondary:
    "bg-cream text-ink border-ink shadow-hard hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-hard-sm",
  white:
    "bg-white text-ink border-ink shadow-hard hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-hard-sm",
  lime: "bg-lime text-ink border-ink shadow-hard hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-hard-sm",
  ghost: "bg-transparent text-ink border-transparent shadow-none",
  disabled: "bg-ink/15 text-ink/40 border-transparent cursor-not-allowed shadow-none",
};

export function Button({
  children,
  href,
  onClick,
  variant = "primary",
  className = "",
  disabled,
  type = "button",
}: {
  children: ReactNode;
  href?: string;
  onClick?: () => void;
  variant?: Variant;
  className?: string;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  const v = disabled ? "disabled" : variant;
  const base = `inline-flex w-full items-center justify-center gap-2 rounded-full border-[2.5px] px-5 py-3.5 text-[16px] font-bold transition active:scale-[0.98] ${styles[v]} ${className}`;

  if (href && !disabled) {
    return (
      <Link href={href} className={base}>
        {children}
      </Link>
    );
  }

  return (
    <button type={type} className={base} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

export function MapChip({
  href,
  children,
  active,
}: {
  href: string;
  children: ReactNode;
  active?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`flex items-center justify-between rounded-2xl border-[2.5px] border-ink px-4 py-3 text-[15px] font-bold shadow-hard transition hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-hard-sm ${
        active ? "bg-lime text-ink" : "bg-cream text-ink"
      }`}
    >
      <span>{children}</span>
      <span aria-hidden>↗</span>
    </Link>
  );
}
