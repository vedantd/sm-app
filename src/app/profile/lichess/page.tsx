"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import { useApp } from "@/lib/store";

export default function AddLichessPage() {
  const router = useRouter();
  const { connectLichess, user, signIn } = useApp();
  const [username, setUsername] = useState(user?.lichess || "vedant64");

  function find() {
    if (!user?.signedIn) signIn(user?.handle || "vedant");
    connectLichess(username.trim() || "vedant64");
    router.push("/games");
  }

  return (
    <PhoneShell>
      <TopBar
        left={
          <IconButton label="Back" href="/profile">
            ←
          </IconButton>
        }
        center={<Logo />}
      />
      <div className="flex flex-1 flex-col px-5 pb-8 pt-4">
        <h1 className="text-[44px] font-extrabold leading-[0.95] tracking-tight">
          Add{" "}
          <span className="font-display italic font-bold">Lichess.</span>
        </h1>
        <p className="mt-3 text-[15px] font-medium text-ink/70">
          Find finished games by username.
        </p>

        <label className="mt-10 block">
          <span className="font-mono text-[11px] font-semibold tracking-[0.14em] text-ink/60">
            LICHESS USERNAME
          </span>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="mt-2 w-full rounded-2xl border-[2.5px] border-ink bg-white px-4 py-3.5 text-xl font-extrabold shadow-hard-sm outline-none focus:bg-cream"
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>

        <div className="mt-auto space-y-3">
          <Button onClick={find}>Find games</Button>
          <Button href="/profile" variant="ghost" className="!py-2">
            Skip for now
          </Button>
        </div>
      </div>
    </PhoneShell>
  );
}
