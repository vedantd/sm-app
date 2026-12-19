"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/Button";
import { Logo } from "@/components/Logo";
import { IconButton, PhoneShell, TopBar } from "@/components/PhoneShell";
import { useApp } from "@/lib/store";

export default function QuestionPage() {
  const router = useRouter();
  const { draft, setDraft } = useApp();
  const [question, setQuestion] = useState(draft?.question || "Would you risk it?");

  useEffect(() => {
    if (!draft) router.replace("/create/find");
  }, [draft, router]);

  if (!draft) {
    return (
      <PhoneShell>
        <div className="flex flex-1 items-center justify-center">Loading…</div>
      </PhoneShell>
    );
  }

  function createLink() {
    if (!draft) return;
    setDraft({ ...draft, question: question.slice(0, 80) });
    router.push("/create/share");
  }

  return (
    <PhoneShell>
      <TopBar
        left={
          <IconButton label="Back" href={`/create/moment/${draft.gameId}`}>
            ←
          </IconButton>
        }
        center={<Logo size="sm" />}
      />
      <div className="flex flex-1 flex-col px-5 pb-8 pt-2">
        <p className="font-mono text-[11px] font-semibold tracking-[0.12em] text-ink/55">
          CREATE CHALLENGE
        </p>
        <h1 className="mt-1 text-[40px] font-extrabold leading-[0.95] tracking-tight">
          Ask{" "}
          <span className="font-display italic font-bold">something.</span>
        </h1>
        <p className="mt-3 text-[15px] font-medium text-ink/65">
          Give your friends a reason to look twice.
        </p>

        <div className="mt-6 rounded-2xl border-[2.5px] border-ink bg-violet-soft px-4 py-3 shadow-hard-sm">
          <p className="font-mono text-[11px] font-semibold tracking-[0.12em]">
            {draft.sideToMove === "w" ? "WHITE" : "BLACK"} TO MOVE
          </p>
          <p className="text-lg font-extrabold">Move {draft.moveNumber}</p>
          <button
            type="button"
            className="mt-1 text-[13px] font-bold underline"
            onClick={() => router.push(`/create/moment/${draft.gameId}`)}
          >
            Edit position
          </button>
        </div>

        <label className="mt-6 block">
          <span className="font-mono text-[11px] font-semibold tracking-[0.14em] text-ink/60">
            QUESTION / OPTIONAL
          </span>
          <textarea
            value={question}
            maxLength={80}
            onChange={(e) => setQuestion(e.target.value)}
            className="mt-2 h-28 w-full resize-none rounded-2xl border-[2.5px] border-ink bg-white px-4 py-3 text-xl font-extrabold shadow-hard-sm outline-none focus:bg-cream"
          />
          <p className="mt-2 text-right text-[12px] font-semibold text-ink/45">
            {question.length} / 80
          </p>
        </label>

        <p className="mt-2 text-[13px] font-semibold text-ink/55">
          Your move stays hidden until they reply.
        </p>

        <div className="mt-auto space-y-3">
          <Button onClick={createLink}>Create link</Button>
          <p className="text-center text-[12px] font-semibold text-ink/50">
            Anyone with the link can join after signing in.
          </p>
        </div>
      </div>
    </PhoneShell>
  );
}
