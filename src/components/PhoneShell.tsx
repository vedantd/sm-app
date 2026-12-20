"use client";

import Link from "next/link";
import type { ReactNode } from "react";

export function PhoneShell({
  children,
  bg = "cream",
  className = "",
}: {
  children: ReactNode;
  bg?: "cream" | "lime" | "violet" | "sunburst" | "transparent";
  className?: string;
}) {
  const bgClass =
    bg === "lime"
      ? "bg-lime"
      : bg === "violet"
        ? "bg-violet-soft"
        : bg === "sunburst"
          ? "sunburst"
          : bg === "transparent"
            ? "bg-transparent"
            : "bg-cream";

  return (
    <div className={`app-shell ${bgClass} ${className}`}>
      <div className="app-content">{children}</div>
    </div>
  );
}

/** Suspense fallback for pages that read search params. */
export function PageLoading({ bg = "cream" }: { bg?: "cream" | "lime" } = {}) {
  return (
    <PhoneShell className="wide route-loading-shell" bg={bg}>
      <div className="route-loading-content" aria-busy="true">
        <div className="route-loading-skeleton" aria-hidden="true"><span/><span/><span/></div>
        <p role="status" className="sub">Loading…</p>
      </div>
    </PhoneShell>
  );
}

export function TopBar({
  left,
  center,
  right,
}: {
  left?: ReactNode;
  center?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div
      className={`page-bar grid grid-cols-[40px_1fr_40px] items-center px-3 py-3 ${left || right ? "" : "mobile-only"}`}
    >
      <div className="flex justify-start">{left}</div>
      <div className="mobile-only flex justify-center">{center}</div>
      <div className="col-start-3 flex justify-end">{right}</div>
    </div>
  );
}

export function IconButton({
  children,
  onClick,
  href,
  label,
}: {
  children: ReactNode;
  onClick?: () => void;
  href?: string;
  label: string;
}) {
  const className =
    "flex h-9 w-9 items-center justify-center rounded-full text-ink transition hover:bg-ink/5 active:scale-95";
  if (href) {
    return (
      <Link href={href} aria-label={label} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={className}
    >
      {children}
    </button>
  );
}
