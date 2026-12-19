"use client";
import Link from "next/link";
import { BottomNav } from "@/components/BottomNav";
import { Logo } from "@/components/Logo";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { Button } from "@/components/Button";
import { useApp } from "@/lib/store";
import { unavailable } from "@/lib/challenges";

export default function Inbox() {
  const { sent, challenges, unread, user } = useApp();
  const played = challenges.filter((c) =>
    c.replies.some((r) => r.playerId === user?.id),
  );
  return (
    <PhoneShell className="wide">
      <TopBar center={<Logo />} />
      <main className="flow dashboard inbox-layout">
        <h1 className="title flex items-center gap-3">
          Your <em>inbox.</em>
          {unread > 0 && (
            <span className="rounded-full border-2 border-ink bg-lime px-3 py-2 font-mono text-xl">
              {unread}
            </span>
          )}
        </h1>
        <section className="flex min-w-0 flex-col gap-4">
          <p className="eyebrow mt-4">My challenges · {sent.length}</p>
          {!sent.length && (
            <div className="panel space-y-3 !bg-violet-soft">
              <Rook size={56} eyes="wow" />
              <p className="text-xl font-bold">Who’d play it your way?</p>
              <p className="sub">
                Pick a move. When friends reply, you’ll see their moves here.
              </p>
              <Button href="/games">Create a challenge ↗</Button>
            </div>
          )}
          {sent.map((c) => {
            const n = c.replies.length,
              fresh = c.replies.filter((r) => !r.read).length;
            return (
              <Link
                className={"panel space-y-2 " + (fresh ? "!bg-violet" : "")}
                key={c.token}
                href={"/inbox/" + c.token}
              >
                <div className="flex items-center justify-between">
                  <p className="eyebrow">
                    {c.sideToMove === "b" ? "Black" : "White"} · Move{" "}
                    {c.moveNumber}
                  </p>
                  {fresh > 0 && (
                    <span className="rounded-full bg-lime px-3 py-1 text-xs font-bold">
                      {fresh} new
                    </span>
                  )}
                </div>
                <h2 className="text-xl font-extrabold">{c.question}</h2>
                <div className="flex items-center gap-2 border-t border-ink/25 pt-2">
                  <Rook color={n ? "lime" : "violet"} size={35} />
                  <div className="flex-1 text-sm font-bold">
                    {unavailable(c) ||
                      (n
                        ? n + " " + (n === 1 ? "reply" : "replies")
                        : "Waiting for replies")}
                    {n > 0 && (
                      <p className="sub">
                        {c.replies
                          .slice(-3)
                          .map((r) => r.handle)
                          .join(", ")}
                      </p>
                    )}
                  </div>
                  →
                </div>
              </Link>
            );
          })}
        </section>
        <section className="flex min-w-0 flex-col gap-4">
          <p className="eyebrow mt-4">You played · {played.length}</p>
          {!played.length && (
            <Link href="/c/maya32" className="panel flex items-center gap-3">
              <Rook color="violet" size={52} />
              <div>
                <p className="sub">No moves yet</p>
                <strong>Try Maya’s challenge →</strong>
              </div>
            </Link>
          )}
          {played.map((c) => (
            <Link
              key={c.token}
              href={"/reveal/" + c.token}
              className="flex items-center gap-3 border-t border-ink/20 py-3"
            >
              <Rook color="violet" size={42} />
              <div className="flex-1">
                <strong>{c.question}</strong>
                <p className="sub">
                  {c.creator} · {unavailable(c) || "View result"}
                </p>
              </div>
              →
            </Link>
          ))}
        </section>
      </main>
      <BottomNav />
    </PhoneShell>
  );
}
