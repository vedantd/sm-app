"use client";

import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";
import { inboxUnread, responsesUnread } from "@/lib/conversations";
import Link from "next/link";
import { usePathname } from "next/navigation";

const allTabs = [
  { href: "/inbox", label: "Inbox" },
  { href: "/games", label: "Send" },
  { href: "/responses", label: "Results" },
  { href: "/discover", label: "Discover" },
  { href: "/people", label: "Friends" },
] as const;
export const navTabs = allTabs.filter(tab => v1Mode || tab.href !== "/discover");
type Href = (typeof allTabs)[number]["href"];

/** Which tab a path belongs to; shared by the mobile and desktop navs. */
export function activeTab(path: string): Href | undefined {
  if (/^\/(inbox|chat|talk|circles)/.test(path)) return "/inbox";
  if (/^\/(games|create)/.test(path)) return "/games";
  if (path.startsWith("/responses")) return "/responses";
  if (/^\/(discover|u)(\/|$)/.test(path)) return "/discover";
  if (/^\/(people|requests)/.test(path)) return "/people";
}

/** Counts shown on each tab. All badges mean "new for you" and share one colour. */
export function useNavBadges(): Partial<Record<Href, number>> {
  const { activity, sent, requests } = useApp();
  return {
    "/inbox": inboxUnread(activity),
    "/responses": responsesUnread(sent),
    "/people": requests.filter(
      (r) => r.status === "pending" && r.direction === "incoming",
    ).length,
  };
}
const badgeLabel: Partial<Record<Href, string>> = {
  "/inbox": "unread",
  "/responses": "new moves",
  "/people": "friend requests",
};

const icons: Record<Href, React.ReactNode> = {
  "/inbox": (
    <svg width="22" height="20" viewBox="0 0 22 20" fill="none" aria-hidden>
      <path d="M2 7.5 11 2l9 5.5V17a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7.5Z" stroke="currentColor" strokeWidth="2" />
      <path d="M2 8h18" stroke="currentColor" strokeWidth="2" />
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
  "/discover": (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden>
      <circle cx="11" cy="11" r="9" stroke="currentColor" strokeWidth="2" />
      <path d="m15.5 6.5-2.8 6.2-6.2 2.8 2.8-6.2 6.2-2.8Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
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
  const active = activeTab(usePathname());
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
