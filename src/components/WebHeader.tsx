"use client";
import { discoverEnabled } from "@/lib/launch-features";

import Link from "next/link";
import { v1Mode } from "@/lib/api/compat";
import { signInHref } from "@/lib/navigation";
import { activeTab, navTabs, useNavBadges } from "./BottomNav";
import { useApp } from "@/lib/store";
import { Logo } from "./Logo";
import { ActivityBell, ProfileAvatar } from "./TabHeader";

export function WebHeader({ path, signedIn }: { path: string; signedIn: boolean }) {
  const { guest } = useApp();
  const next = path === "/"
      ? (v1Mode ? "/home" : "/inbox")
      : path;
  return (
    <header className="web-header">
      <div>
        <Logo />
        <nav aria-label="Main">
          {signedIn ? <SignedInLinks path={path} /> : (
            <>
              {v1Mode && discoverEnabled && <Link href="/discover">Discover</Link>}
              <Link href="/#how-it-works">How it works</Link>
              {!["/sign-in", "/username"].includes(path) && (
                <Link className="web-sign-in" href={signInHref("/sign-in", next)}>
                  {guest ? "Save account" : "Sign in"}
                </Link>
              )}
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

function SignedInLinks({ path }: { path: string }) {
  const badges = useNavBadges();
  const active = activeTab(path, useApp().user?.handle);
  return (
    <>
      {navTabs.map((tab) => {
        const count = badges[tab.href] ?? 0;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active === tab.href ? "page" : undefined}
            className={tab.href === "/games" ? "web-send" : undefined}
          >
            {tab.href === "/games" && <span aria-hidden>+ </span>}
            {tab.label}
            {count > 0 && (
              <span className="nav-badge nav-badge-inline" aria-label={count + (tab.href === "/responses" ? " unread moves" : " awaiting attention")}>
                {count > 99 ? "99+" : count}
              </span>
            )}
          </Link>
        );
      })}
      {v1Mode ? <ActivityBell/> : <ProfileAvatar className="ml-1" />}
    </>
  );
}
