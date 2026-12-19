import Link from "next/link";
import { v1Mode } from "@/lib/api/compat";
import { destination } from "@/lib/navigation";
import { Logo } from "./Logo";

export function WebHeader({
  path,
  signedIn,
  unread,
  newMoves = 0,
  friendRequests = 0,
}: {
  path: string;
  signedIn: boolean;
  unread: number;
  newMoves?: number;
  friendRequests?: number;
}) {
  const invite = path.startsWith("/c/");
  const next = invite
    ? path.replace("/c/", "/play/")
    : path === "/"
      ? "/inbox"
      : path;
  const active = path.startsWith("/create/")
    ? "/games"
    : /^\/(circles|talk|chat)/.test(path)
      ? "/inbox"
      : path.startsWith("/requests")
        ? "/people"
        : path;
  return (
    <header className="web-header">
      <div>
        <Logo />
        <nav aria-label="Main">
          {signedIn ? (
            ["/games", "/inbox", "/responses", "/people", "/profile"].map(
              (href, index) => (
              <Link
                key={href}
                href={href}
                aria-current={active.startsWith(href) ? "page" : undefined}
              >
                {["Games", "Inbox", "Responses", "Friends", "Profile"][index]}
                {href === "/responses" && newMoves > 0 && (
                  <span
                    className="ml-2 rounded-full bg-lime px-2 font-mono text-sm"
                    aria-label={newMoves + " new moves"}
                  >
                    {newMoves}
                  </span>
                )}
                {href === "/people" && friendRequests > 0 && (
                  <span
                    className="ml-2 rounded-full bg-violet-soft px-2 font-mono text-sm"
                    aria-label={friendRequests + " incoming requests"}
                  >
                    {friendRequests}
                  </span>
                )}
                {href === "/inbox" && unread > 0 && (
                  <span
                    className="ml-2 rounded-full bg-coral px-2 font-mono text-sm"
                    aria-label={unread + " unread activities"}
                  >
                    {unread}
                  </span>
                )}
              </Link>
              ),
            )
          ) : (
            <>
              <Link href="/#how-it-works">How it works</Link>
              {!v1Mode && <Link href="/map">Demo screens</Link>}
              {!["/sign-in", "/username"].includes(path) && (
                <Link
                  className="web-sign-in"
                  href={
                    "/sign-in?next=" + encodeURIComponent(destination(next))
                  }
                >
                  Sign in ↗
                </Link>
              )}
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
