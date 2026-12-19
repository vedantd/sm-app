"use client";

import { useApp } from "@/lib/store";
import { inboxUnread, responsesUnread } from "@/lib/conversations";
import Link from "next/link";
import { usePathname } from "next/navigation";

const tabs = [
  {
    href: "/games",
    label: "Games",
    icon: (active: boolean) => (
      <span
        className={`grid h-8 w-8 place-items-center rounded-xl border-2 border-ink ${
          active ? "bg-lime" : "bg-transparent"
        }`}
      >
        <span className="grid grid-cols-2 gap-[2px]">
          <i className="h-2 w-2 rounded-[2px] bg-ink" />
          <i className="h-2 w-2 rounded-[2px] bg-cream border border-ink" />
          <i className="h-2 w-2 rounded-[2px] bg-cream border border-ink" />
          <i className="h-2 w-2 rounded-[2px] bg-ink" />
        </span>
      </span>
    ),
  },
  {
    href: "/inbox",
    label: "Inbox",
    icon: (active: boolean) => (
      <span
        className={`grid h-8 w-10 place-items-center rounded-full ${
          active ? "bg-lime" : ""
        }`}
      >
        <svg width="22" height="20" viewBox="0 0 22 20" fill="none" aria-hidden>
          <path
            d="M2 7.5 11 2l9 5.5V17a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7.5Z"
            stroke="#0B0B0B"
            strokeWidth="2"
          />
          <path d="M2 8h18" stroke="#0B0B0B" strokeWidth="2" />
        </svg>
      </span>
    ),
  },
  {
    href: "/responses",
    label: "Responses",
    icon: (active: boolean) => (
      <span
        className={`grid h-8 w-9 place-items-center rounded-full ${active ? "bg-lime" : ""}`}
      >
        <svg width="22" height="20" viewBox="0 0 22 20" fill="none" aria-hidden>
          <path
            d="M3 17V10M9 17V5M15 17v-8M21 17H1"
            stroke="#0B0B0B"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </span>
    ),
  },
  {
    href: "/people",
    label: "Friends",
    icon: (active: boolean) => (
      <span
        className={`grid h-8 w-9 place-items-center rounded-full ${active ? "bg-lime" : ""}`}
      >
        <svg width="24" height="21" viewBox="0 0 24 21" fill="none" aria-hidden>
          <circle cx="8" cy="6" r="3" stroke="#0B0B0B" strokeWidth="2" />
          <circle cx="17" cy="7" r="2.5" stroke="#0B0B0B" strokeWidth="2" />
          <path
            d="M2 18c.7-4 2.6-6 6-6s5.3 2 6 6M15 13c3-.6 5 1 6 4.5"
            stroke="#0B0B0B"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </span>
    ),
  },
  {
    href: "/profile",
    label: "Profile",
    icon: (active: boolean) => (
      <span
        className={`grid h-8 w-8 place-items-center rounded-full ${
          active ? "bg-lime" : ""
        }`}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
          <circle cx="10" cy="7" r="3.2" stroke="#0B0B0B" strokeWidth="2" />
          <path
            d="M3.5 17c1.5-3 4-4.5 6.5-4.5S15 14 16.5 17"
            stroke="#0B0B0B"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </span>
    ),
  },
];

export function BottomNav() {
  const { activity, sent, requests: allRequests } = useApp();
  const unread = inboxUnread(activity);
  const newMoves = responsesUnread(sent);
  const requests = allRequests.filter(
    (r) => r.status === "pending" && r.direction === "incoming",
  ).length;
  const pathname = usePathname();
  return (
    <nav className="mobile-only sticky bottom-0 z-20 border-t-2 border-ink/10 bg-cream/95 px-4 pb-2 pt-2 backdrop-blur">
      <div className="grid grid-cols-5 gap-1">
        {tabs.map((tab) => {
          const active =
            pathname.startsWith(tab.href) ||
            (tab.href === "/inbox" &&
              /^\/(chat|talk|circles)/.test(pathname)) ||
            (tab.href === "/people" && pathname.startsWith("/requests"));
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`relative flex flex-col items-center gap-1 whitespace-nowrap rounded-xl py-1 text-[11px] ${
                active ? "font-extrabold text-ink" : "font-semibold text-ink/50"
              }`}
            >
              {tab.icon(active)}
              {tab.href === "/people" && requests > 0 && (
                <span
                  className="absolute right-1 top-0 rounded-full border-2 border-ink bg-violet-soft px-1.5 font-mono text-ink"
                  aria-label={requests + " incoming requests"}
                >
                  {requests}
                </span>
              )}
              {tab.href === "/inbox" && unread > 0 && (
                <span
                  className="absolute right-1 top-0 rounded-full border-2 border-ink bg-coral px-1.5 font-mono text-ink"
                  aria-label={unread + " unread activities"}
                >
                  {unread}
                </span>
              )}
              {tab.href === "/responses" && newMoves > 0 && (
                <span
                  className="absolute right-1 top-0 rounded-full border-2 border-ink bg-lime px-1.5 font-mono text-ink"
                  aria-label={newMoves + " new moves"}
                >
                  {newMoves}
                </span>
              )}
              {tab.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
