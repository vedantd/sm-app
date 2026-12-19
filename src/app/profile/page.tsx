"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BottomNav } from "@/components/BottomNav";
import { Button } from "@/components/Button";
import { Feedback, message } from "@/components/Flow";
import { Logo } from "@/components/Logo";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { useApp } from "@/lib/store";
import { providerName } from "@/lib/imports";
export default function Profile() {
  const { user, editProfile, signOut, save, games, draft } = useApp(),
    router = useRouter();
  const [error, setError] = useState("");
  return (
    <PhoneShell>
      <TopBar center={<Logo />} />
      <main className="flow">
        <div className="relative my-2 grid place-items-center">
          <div className="checker-band absolute -inset-x-12 h-9 -rotate-6 border-y-2 border-ink" />
          <Rook
            size={116}
            className="relative rotate-6 p-4 rounded-full border-[3px] border-ink bg-violet-soft shadow-hard"
          />
        </div>
        <h1 className="title text-center !text-4xl">@{user?.handle}</h1>
        <p className="eyebrow mt-6">Saved chess profiles</p>
        {(["chesscom", "lichess"] as const).map((p) => (
          <div className="panel flex items-center gap-3" key={p}>
            <Link
              className="flex-1"
              href={p === "chesscom" ? "/create/find" : "/profile/lichess"}
            >
              <span className="sub">{providerName[p]}</span>
              <p className="text-lg font-bold">
                {user?.[p] || "Add profile"} ↗
              </p>
            </Link>
            {user?.[p] && (
              <button
                className="chip"
                onClick={async () => {
                  try {
                    await editProfile({ [p]: undefined });
                    save({
                      games: games.filter((g) => g.source !== p),
                      draft: draft?.game.source === p ? undefined : draft,
                    });
                  } catch (e) {
                    setError(message(e));
                  }
                }}
              >
                Remove
              </button>
            )}
          </div>
        ))}
        <p className="sub">
          Public usernames help find your games. They don’t verify ownership.
        </p>
        <Feedback error={error} />
        <div className="foot">
          <Button href="/people" variant="secondary">
            Friends and circles
          </Button>
          <Button href="/profile/settings" variant="secondary">
            Account settings
          </Button>
          <Button
            variant="ghost"
            onClick={async () => {
              try {
                await signOut();
                router.replace("/");
              } catch (e) {
                setError(message(e));
              }
            }}
          >
            Sign out
          </Button>
        </div>
      </main>
      <BottomNav />
    </PhoneShell>
  );
}
