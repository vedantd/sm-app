"use client";

import Link from "next/link";
import { BottomNav } from "@/components/BottomNav";
import { Logo } from "@/components/Logo";
import { PhoneShell } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { useApp } from "@/lib/store";

export default function InboxPage() {
  const { inbox, markInboxRead } = useApp();
  const newItems = inbox.filter((i) => i.kind === "new");
  const played = inbox.filter((i) => i.kind === "played");
  const badge = newItems.length;

  return (
    <PhoneShell>
      <div className="flex items-center justify-between px-4 py-2">
        <Logo size="sm" />
        <Link href="/profile" aria-label="Profile">
          <Rook color="lime" size={32} />
        </Link>
      </div>

      <div className="flex flex-1 flex-col px-5 pb-4" onFocus={markInboxRead}>
        <div className="flex items-start gap-3">
          <h1 className="text-[42px] font-extrabold leading-none tracking-tight text-ink">
            Your{" "}
            <span className="font-display italic font-bold">inbox.</span>
          </h1>
          {badge > 0 && (
            <span className="mt-1 grid h-10 w-10 place-items-center rounded-[40%] bg-lime text-lg font-extrabold shadow-hard-sm animate-pulseSoft">
              {badge}
            </span>
          )}
        </div>

        <p className="mt-6 font-mono text-[11px] font-semibold tracking-[0.14em] text-ink/55">
          NEW REPLIES
        </p>

        <div className="mt-2 space-y-3">
          {newItems.map((item) => (
            <Link
              key={item.id}
              href={`/inbox/${item.id}`}
              className="block rounded-2xl border-[2.5px] border-ink bg-violet-soft p-4 shadow-hard transition active:translate-y-[1px] active:shadow-hard-sm"
            >
              <p className="text-[18px] font-extrabold">{item.question}</p>
              <p className="mt-1 font-mono text-[11px] font-semibold tracking-[0.08em] text-ink/70">
                {item.meta}
              </p>
              <div className="mt-3 flex items-center gap-3 border-t border-ink/15 pt-3">
                <div className="flex -space-x-2">
                  <Rook color="violet" size={28} />
                  <Rook color="coral" size={28} />
                </div>
                <div className="flex-1">
                  <p className="text-[14px] font-extrabold">{item.people}</p>
                  <p className="text-[12px] font-medium text-ink/55">{item.subtitle}</p>
                </div>
                <span className="grid h-9 w-9 place-items-center rounded-full bg-ink text-lime">
                  →
                </span>
              </div>
            </Link>
          ))}
          {newItems.length === 0 && (
            <p className="rounded-2xl border-2 border-dashed border-ink/20 px-4 py-6 text-center text-sm font-semibold text-ink/45">
              No new replies yet. Share a challenge to get started.
            </p>
          )}
        </div>

        <div className="mt-8 flex items-center gap-3">
          <p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-ink/55">
            YOU PLAYED
          </p>
          <span className="h-px flex-1 bg-ink/15" />
        </div>

        <ul className="mt-2">
          {played.map((item) => (
            <li key={item.id}>
              <Link
                href={
                  item.challengeId
                    ? `/reveal/${item.challengeId}`
                    : `/inbox/${item.id}`
                }
                className="flex items-center gap-3 py-3.5"
              >
                <Rook color="violet" size={34} />
                <div className="flex-1">
                  <p className="text-[15px] font-extrabold">{item.question}</p>
                  <p className="text-[13px] font-medium text-ink/55">{item.subtitle}</p>
                </div>
                <span className="text-ink/35">›</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <BottomNav />
    </PhoneShell>
  );
}
