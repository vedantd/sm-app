"use client";

import Link from "next/link";
import { BottomNav } from "@/components/BottomNav";
import { Logo } from "@/components/Logo";
import { PhoneShell } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { useApp } from "@/lib/store";

export default function ProfilePage() {
  const { user, signIn, signOut } = useApp();
  const handle = user?.handle || "vedant";

  return (
    <PhoneShell>
      <div className="flex items-center justify-between px-4 py-2">
        <Logo size="sm" />
        <Rook color="lime" size={32} />
      </div>

      <div className="flex flex-1 flex-col px-5 pb-4">
        <h1 className="text-[42px] font-extrabold leading-none">
          @{handle}
        </h1>

        <p className="mt-8 font-mono text-[11px] font-semibold tracking-[0.14em] text-ink/55">
          CONNECTED ACCOUNTS
        </p>

        <div className="mt-3 space-y-3">
          <div className="flex items-center gap-3 rounded-2xl border-[2.5px] border-ink bg-violet-soft px-4 py-4 shadow-hard-sm">
            <Rook color="lime" size={40} />
            <div className="flex-1">
              <p className="text-[13px] font-bold text-ink/60">Chess.com</p>
              <p className="text-lg font-extrabold">
                {user?.chesscom || "vedant64"}
              </p>
            </div>
            <span className="rounded-full bg-lime px-2.5 py-1 text-[11px] font-extrabold">
              Connected
            </span>
          </div>

          <Link
            href="/profile/lichess"
            className="flex items-center gap-3 rounded-2xl border-[2.5px] border-ink bg-white px-4 py-4 shadow-hard-sm"
          >
            <Rook color="violet" size={40} />
            <div className="flex-1">
              <p className="text-[13px] font-bold text-ink/60">Lichess</p>
              <p className="text-lg font-extrabold">
                {user?.lichess || "CONNECT"}
              </p>
            </div>
            <span className="text-ink/40">›</span>
          </Link>
        </div>

        <div className="mt-auto space-y-3 pt-10">
          {!user?.signedIn ? (
            <button
              type="button"
              onClick={() => signIn("vedant")}
              className="w-full rounded-full border-[2.5px] border-ink bg-ink py-3.5 text-[15px] font-bold text-lime"
            >
              Mock sign in as @vedant
            </button>
          ) : (
            <button
              type="button"
              onClick={signOut}
              className="w-full text-center text-[14px] font-bold text-ink/55"
            >
              Sign out (mock)
            </button>
          )}
        </div>
      </div>
      <BottomNav />
    </PhoneShell>
  );
}
