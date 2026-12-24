"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useOptionalApp } from "@/lib/store";
import { Logo } from "./Logo";
import { v1Mode } from "@/lib/api/compat";
import { UiIcon } from "./UiIcon";
import { incomingPositions } from "@/lib/home";
import { responsesUnread } from "@/lib/conversations";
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
  const app=useOptionalApp();
  return (
    <div className={"mobile-only tab-header " + className}>
      <Logo size="sm" />
      {app?.guest ? <Link href="/sign-in?next=/home" className="chip !min-h-8 !text-xs">Save account</Link> : v1Mode ? <ActivityBell/> : <ProfileAvatar />}
    </div>
  );
}

export function ActivityBell(){
  const app=useOptionalApp();
  const path=usePathname();
  if(!app?.user||app.guest)return null;
  const pending=incomingPositions(app.deliveries).waiting.length;
  const discussions=app.activity.filter(a=>!a.read&&a.thread&&(a.kind==="comment"||a.kind==="reaction")).length;
  const count=pending+responsesUnread(app.sent)+discussions;
  return <Link href="/inbox" className="activity-bell" aria-label={"Activity"+(count?" · "+count+" awaiting attention":"")} aria-current={path==="/inbox"?"page":undefined}>
    <UiIcon name="bell" width="23" height="23"/>
    {count>0&&<span className="activity-bell-count">{count>99?"99+":count}</span>}
  </Link>;
}
