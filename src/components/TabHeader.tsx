"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useOptionalApp } from "@/lib/store";
import { Logo } from "./Logo";
import { v1Mode } from "@/lib/api/compat";
import { initialOf } from "@/lib/challenges";

/** Round avatar with the player's initial; for profile access. */
export function ProfileAvatar({ className = "" }: { className?: string }) {
  const user = useOptionalApp()?.user;
  const active = usePathname().startsWith("/profile");
  if (!user) return null;
  const initial = initialOf(user.handle || "?");
  return (
    <Link
      href="/profile"
      aria-label="Profile and settings"
      aria-current={active ? "page" : undefined}
      className={"profile-avatar " + className}
    >
      {initial}
    </Link>
  );
}

/** Mobile header for the tab pages: logo on the left, profile on the right. */
export function TabHeader({ className = "" }: { className?: string }) {
  const path=usePathname();
  const app=useOptionalApp();
  return (
    <div className={"mobile-only tab-header " + className}>
      <Logo size="sm" />
      {app?.guest ? <Link href="/sign-in?next=/home" className="chip !min-h-8 !text-xs">Save account</Link> : v1Mode ? path!=="/inbox"&&<Link href="/inbox" className="chip !min-h-8 !text-xs">Activity</Link> : <ProfileAvatar />}
    </div>
  );
}
