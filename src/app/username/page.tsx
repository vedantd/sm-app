"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { Button } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import { useApp } from "@/lib/store";
import { MAYA_TOKEN } from "@/lib/mock-data";

const TAKEN = new Set(["maya", "leo", "admin", "samemove"]);

function UsernameInner() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || `/play/${MAYA_TOKEN}`;
  const { user, signIn } = useApp();
  const [name, setName] = useState(user?.handle || "vedant");

  const status = useMemo(() => {
    const clean = name.replace(/^@/, "").trim().toLowerCase();
    if (clean.length < 3) return { ok: false, message: "At least 3 characters." };
    if (!/^[a-z0-9_]+$/.test(clean))
      return { ok: false, message: "Letters, numbers, underscore only." };
    if (TAKEN.has(clean)) return { ok: false, message: "That name is taken." };
    return { ok: true, message: "That name is available." };
  }, [name]);

  function play() {
    if (!status.ok) return;
    signIn(name);
    router.push(next);
  }

  return (
    <PhoneShell>
      <TopBar
        left={
          <IconButton label="Back" href={`/sign-in?next=${encodeURIComponent(next)}`}>
            ←
          </IconButton>
        }
        center={<Logo />}
      />
      <div className="flex flex-1 flex-col px-5 pb-8 pt-6">
        <h1 className="text-[46px] font-extrabold leading-[0.95] tracking-tight text-ink">
          Pick a{" "}
          <span className="font-display italic font-bold">name.</span>
        </h1>
        <p className="mt-3 text-[15px] font-medium text-ink/70">
          This is how Maya will see your reply.
        </p>

        <label className="mt-10 block">
          <span className="font-mono text-[11px] font-semibold tracking-[0.14em] text-ink/60">
            YOUR USERNAME
          </span>
          <div className="mt-2 flex items-center rounded-2xl border-[2.5px] border-ink bg-white px-4 py-3 shadow-hard-sm focus-within:bg-cream">
            <span className="mr-1 text-xl font-bold text-ink/40">@</span>
            <input
              value={name.replace(/^@/, "")}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-transparent text-xl font-extrabold outline-none"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </div>
        </label>
        <p
          className={`mt-3 text-[14px] font-semibold ${
            status.ok ? "text-violet-ink" : "text-coral"
          }`}
        >
          {status.message}
        </p>

        <div className="mt-auto space-y-3">
          <Button onClick={play} disabled={!status.ok}>
            Play the challenge
          </Button>
          <p className="text-center text-[13px] font-semibold text-ink/55">
            You can connect Chess.com later.
          </p>
        </div>
      </div>
    </PhoneShell>
  );
}

export default function UsernamePage() {
  return (
    <Suspense
      fallback={
        <PhoneShell>
          <div className="flex flex-1 items-center justify-center">Loading…</div>
        </PhoneShell>
      }
    >
      <UsernameInner />
    </Suspense>
  );
}
