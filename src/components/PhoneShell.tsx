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
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-[430px] flex-col px-0 sm:px-3 sm:py-6">
      <div
        className={`relative flex min-h-[100dvh] flex-1 flex-col overflow-hidden sm:min-h-[780px] sm:rounded-phone sm:border-[3px] sm:border-ink sm:shadow-hard ${bgClass} ${className}`}
      >
        <StatusBar />
        <div className="phone-scroll relative flex flex-1 flex-col overflow-y-auto overflow-x-hidden">
          {children}
        </div>
        <div className="pointer-events-none mx-auto mb-2 mt-1 h-1 w-28 rounded-full bg-ink/80 sm:mb-3" />
      </div>
    </div>
  );
}

function StatusBar() {
  return (
    <div className="flex items-center justify-between px-5 pb-1 pt-3 text-[12px] font-semibold text-ink">
      <span>9:41</span>
      <div className="flex items-center gap-1.5">
        <span className="inline-flex gap-[2px]">
          <i className="block h-2 w-[3px] rounded-sm bg-ink" />
          <i className="block h-2.5 w-[3px] rounded-sm bg-ink" />
          <i className="block h-3 w-[3px] rounded-sm bg-ink" />
          <i className="block h-3.5 w-[3px] rounded-sm bg-ink/40" />
        </span>
        <svg width="14" height="10" viewBox="0 0 14 10" aria-hidden>
          <path
            d="M1 7.5c2.2-2.4 4.8-3.6 7.5-3.6.9 0 1.8.1 2.6.4"
            stroke="#0B0B0B"
            strokeWidth="1.4"
            fill="none"
            strokeLinecap="round"
          />
          <circle cx="12.2" cy="7.6" r="1.1" fill="#0B0B0B" />
        </svg>
        <span className="relative h-[11px] w-[22px] rounded-[3px] border border-ink">
          <span className="absolute inset-[1.5px] right-[3px] rounded-[1px] bg-ink" />
          <span className="absolute -right-[3px] top-[2.5px] h-[5px] w-[1.5px] rounded-r-sm bg-ink" />
        </span>
      </div>
    </div>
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
    <div className="grid grid-cols-[40px_1fr_40px] items-center px-3 py-2">
      <div className="flex justify-start">{left}</div>
      <div className="flex justify-center">{center}</div>
      <div className="flex justify-end">{right}</div>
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
    <button type="button" aria-label={label} onClick={onClick} className={className}>
      {children}
    </button>
  );
}
