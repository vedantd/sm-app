"use client";
import Link from "next/link";
import { PhoneShell, TopBar } from "@/components/PhoneShell";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/Button";
import { TwinRooks } from "@/components/Rook";
import { Sparkle } from "@/components/Sparkles";
import { useApp } from "@/lib/store";
export default function Home() {
  const { user, unread } = useApp();
  return (
    <PhoneShell bg="lime">
      <TopBar center={<Logo />} />
      <main className="flow text-center">
        <h1 className="mt-6 -rotate-3 text-[clamp(48px,13vw,62px)] font-extrabold leading-[.95] tracking-tight">
          What would
          <br />
          <em className="font-display">you play?</em>
        </h1>
        <div className="relative my-auto flex min-h-48 items-center justify-center">
          <div className="checker-band absolute -inset-x-10 h-[72px] -rotate-6 border-y-2 border-ink" />
          <div className="relative grid h-48 w-48 place-items-center rounded-full border-[3px] border-ink bg-violet-soft shadow-hard">
            <Sparkle className="absolute right-9 top-5" />
            <TwinRooks size={115} className="animate-float" />
          </div>
        </div>
        <p className="mx-auto max-w-xs text-lg font-bold leading-tight">
          Pick a position from your game. Give each friend one move. See who
          thinks like you.
        </p>
        <div className="foot">
          <Button href={user ? "/games" : "/sign-in?next=/games"}>
            {user ? "Your games" : "Create a challenge"} ↗
          </Button>
          {user ? (
            <Button variant="secondary" href="/inbox">
              Inbox{unread ? " · " + unread + " new" : ""}
            </Button>
          ) : (
            <Button variant="secondary" href="/c/maya32">
              Try Maya’s challenge
            </Button>
          )}
          <Link className="block p-2 text-sm font-bold underline" href="/map">
            Explore demo screens
          </Link>
        </div>
      </main>
    </PhoneShell>
  );
}
