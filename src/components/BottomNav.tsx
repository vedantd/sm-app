"use client";
import { discoverEnabled } from "@/lib/launch-features";

import { v1Mode } from "@/lib/api/compat";
import { incomingPositions } from "@/lib/home";
import { useApp } from "@/lib/store";
import { inboxUnread, responsesUnread } from "@/lib/conversations";
import Link from "next/link";
import { usePathname } from "next/navigation";

const legacyTabs = [
  { href: "/home", label: "Home" },
  { href: "/inbox", label: "Inbox" },
  { href: "/games", label: "Send" },
  { href: "/responses", label: "Results" },
  { href: "/people", label: "Friends" },
] as const;
const challengeTabs = [
  {href:"/home", label:"Home"}, {href:"/discover", label:"Discover"},
  {href:"/games", label:"Share"}, {href:"/responses", label:"Responses"},
  {href:"/profile", label:"Profile"},
] as const;
export const navTabs = v1Mode ? challengeTabs.filter(tab=>discoverEnabled||tab.href!=="/discover") : legacyTabs.filter(tab=>tab.href!=="/home");
type Href = (typeof legacyTabs | typeof challengeTabs)[number]["href"];

/** Which tab a path belongs to; shared by the mobile and desktop navs. */
export function activeTab(path: string, ownHandle?: string): Href | undefined {
  if (v1Mode && ownHandle && path.startsWith("/u/")) {
    try {
      if (decodeURIComponent(path.split("/")[2]).toLowerCase() === ownHandle.toLowerCase()) return "/profile";
    } catch { /* malformed path is not the current user's profile */ }
  }
  if (/^\/(inbox|chat|talk|circles)/.test(path)) return v1Mode ? "/home" : "/inbox";
  if (/^\/(games|create)/.test(path)) return "/games";
  if (path.startsWith("/responses")) return "/responses";
  if (/^\/(discover|u)(\/|$)/.test(path)) return v1Mode && discoverEnabled ? "/discover" : "/home";
  if (/^\/home(\/|$)/.test(path)) return "/home";
  if (/^\/profile(\/|$)/.test(path)) return "/profile";
  if (/^\/(people|requests)/.test(path)) return "/people";
}

/** Counts shown on each tab. All badges represent items awaiting attention and share one colour. */
export function useNavBadges(): Partial<Record<Href, number>> {
  const { activity, sent, requests, deliveries } = useApp();
  return {
    "/home": incomingPositions(deliveries).waiting.length,
    "/inbox": inboxUnread(activity),
    "/responses": responsesUnread(sent),
    "/people": requests.filter(
      (r) => r.status === "pending" && r.direction === "incoming",
    ).length,
  };
}
const badgeLabel: Partial<Record<Href, string>> = {
  "/home": "positions to play",
  "/inbox": "unread",
  "/responses": "unread moves",
  "/people": "friend requests",
};

const icons: Record<Href, React.ReactNode> = {
  "/discover": <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"/></svg>,
  "/profile": <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden><circle cx="12" cy="7" r="4" stroke="currentColor" strokeWidth="2"/><path d="M4 21v-2a8 8 0 0 1 16 0v2" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>,
  "/inbox": (
    <svg width="22" height="20" viewBox="0 0 22 20" fill="none" aria-hidden>
      <path d="M4 3h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-6l-5 4v-4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  ),
  "/games": (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden>
      <path d="M11 4v14M4 11h14" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  ),
  "/responses": (
    <svg width="22" height="20" viewBox="0 0 22 20" fill="none" aria-hidden>
      <path d="M3 17V10M9 17V5M15 17v-8M21 17H1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  ),
  "/home": (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden>
      <path d="m2 10 9-8 9 8M4.5 9v10h4.2v-6h4.6v6H18V9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  "/people": (
    <svg width="24" height="21" viewBox="0 0 24 21" fill="none" aria-hidden>
      <circle cx="8" cy="6" r="3" stroke="currentColor" strokeWidth="2" />
      <circle cx="17" cy="7" r="2.5" stroke="currentColor" strokeWidth="2" />
      <path d="M2 18c.7-4 2.6-6 6-6s5.3 2 6 6M15 13c3-.6 5 1 6 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  ),
};

export function BottomNav() {
  const badges = useNavBadges();
  const active = activeTab(usePathname(), useApp().user?.handle);
  return (
    <nav className="mobile-only bottom-nav" aria-label="Main" style={{ gridTemplateColumns: `repeat(${navTabs.length}, minmax(0,1fr))` }}>
      {navTabs.map((tab) => {
        const count = badges[tab.href] ?? 0;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active === tab.href ? "page" : undefined}
            className={"bottom-nav-tab" + (tab.href === "/games" ? " is-send" : "")}
          >
            <span className="bottom-nav-icon">{icons[tab.href]}</span>
            {count > 0 && (
              <span className="nav-badge" aria-label={count + " " + badgeLabel[tab.href]}>
                {count > 99 ? "99+" : count}
              </span>
            )}
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
