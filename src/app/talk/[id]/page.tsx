"use client";
import { use, useState, useEffect } from "react";
import { useApp } from "@/lib/store";
import { Flow } from "@/components/Flow";
import { Button } from "@/components/Button";
import {
  Status,
  useSocialAction,
  ReportButton,
} from "@/components/social/Controls";
import Link from "next/link";
import { Rook } from "@/components/Rook";
import { relationship } from "@/lib/social-types";
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params),
    { threads, user, act, activity, friends, deliveries } = useApp(),
    t = threads.find((t) => t.id === id);
  const { run, busy, error, notice } = useSocialAction();
  const [draft, setDraft] = useState("");
  const hasThread = !!t;
  const unread = activity
    .filter((n) => n.thread === id && !n.read)
    .map((n) => n.id)
    .join(",");
  useEffect(() => {
    if (hasThread && unread)
      void act("readActivity", { thread: id }).catch(() => {});
  }, [id, hasThread, unread, act]);
  const circle = deliveries.find((d) => d.share === t?.share)?.circleId;
  const other = t?.members.find((m) => m.id !== user?.id);
  const sendAgain = circle
    ? "/games?circle=" + circle
    : other &&
        user &&
        relationship(friends, user.id, other.id)?.status === "accepted"
      ? "/games?friend=" + other.id
      : "/games";
  return (
    <Flow back="/inbox">
      {t ? (
        <>
          <p className="eyebrow">{t.audience} · Discussion</p>
          <h1 className="title !text-3xl">{t.title}</h1>
          <div className="panel !bg-violet-soft space-y-2">
            <h2 className="eyebrow">Moves shared here</h2>
            {t.moves.map((r) => (
              <div key={r.playerId} className="flex items-center gap-2">
                <Rook color="violet" size={30} />
                <Link
                  className="flex-1 font-bold"
                  href={"/people/" + r.playerId}
                >
                  @{r.handle}
                </Link>
                <strong className="font-mono">{r.san}</strong>
              </div>
            ))}
            <Button
              variant="secondary"
              href={t.mine ? "/inbox/" + t.challenge : "/reveal/" + t.share}
            >
              Compare the moves
            </Button>
          </div>
          <div className="space-y-3">
            {t.messages.length === 0 && (
              <p className="sub text-center">
                What happened on the board? Start the conversation.
              </p>
            )}
            {t.messages
              .filter((m) => m.kind === "comment")
              .map((m) => (
                <div
                  className={
                    "panel " +
                    (m.author === user!.id ? "!bg-lime ml-8" : "mr-8")
                  }
                  key={m.id}
                >
                  <p className="eyebrow">
                    {t.members.find((p) => p.id === m.author)?.handle ||
                      "Player"}
                  </p>
                  <p className="mt-1 font-semibold whitespace-pre-wrap">
                    {m.text}
                  </p>
                  <p className="eyebrow mt-2">
                    {new Date(m.at).toLocaleString()}
                  </p>
                </div>
              ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {["👏", "😂", "🔥", "🤯", "❤️"].map((emoji) => (
              <button
                className="chip"
                key={emoji}
                aria-pressed={t.messages.some(
                  (m) =>
                    m.kind === "reaction" &&
                    m.text === emoji &&
                    m.author === user!.id,
                )}
                disabled={busy}
                onClick={() =>
                  void run("reaction", { thread: id, text: emoji })
                }
              >
                {emoji}{" "}
                {t.messages.filter(
                  (m) => m.kind === "reaction" && m.text === emoji,
                ).length || ""}
              </button>
            ))}
          </div>
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!draft.trim() || busy) return;
              const ok = await run(
                "comment",
                { thread: id, text: draft },
                "Reply sent.",
              );
              if (ok) setDraft("");
            }}
          >
            <label className="text-sm font-bold">
              Your reply
              <textarea
                className="field !text-sm"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={500}
                placeholder="What were you thinking here?"
              />
            </label>
            <Button type="submit" disabled={busy || !draft.trim()}>
              Send reply ↗
            </Button>
          </form>
          <Status error={error} notice={notice} />
          <button
            className="chip"
            onClick={() =>
              void run("threadMute", {
                thread: id,
                mute: !t.mutedBy.includes(user!.id),
              })
            }
          >
            {t.mutedBy.includes(user!.id)
              ? "Unmute discussion"
              : "Mute discussion"}
          </button>
          <Button href={sendAgain} variant="secondary">
            Send another position ↗
          </Button>
          <ReportButton subject={"thread:" + id} />
        </>
      ) : (
        <>
          <h1 className="title">
            Discussion <em>locked.</em>
          </h1>
          <p className="sub">
            Play a position in this audience to join the discussion.
          </p>
        </>
      )}
    </Flow>
  );
}
