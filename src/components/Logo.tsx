"use client";

import Link from "next/link";
import { v1Mode } from "@/lib/api/compat";
import { useOptionalApp } from "@/lib/store";
import { TwinRooks } from "./Rook";

export function Logo({
  href,
  size = "md",
}: {
  href?: string;
  size?: "sm" | "md";
}) {
  const signedIn = !!useOptionalApp()?.user;
  href ??= signedIn ? (v1Mode ? "/home" : "/inbox") : "/";
  const rook = size === "sm" ? 22 : 28;
  const text = size === "sm" ? "text-[15px]" : "text-[17px]";
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1.5 font-brand font-extrabold tracking-tight text-ink"
    >
      <TwinRooks size={rook} />
      <span className={text}>SameMove</span>
    </Link>
  );
}
