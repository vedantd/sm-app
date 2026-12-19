"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useApp } from "@/lib/store";
import {
  relationship,
  type DeliveryView,
  type Person,
} from "@/lib/social-types";
import { Rook } from "@/components/Rook";
import { Button } from "@/components/Button";
import { Feedback, message } from "@/components/Flow";
export function useSocialAction() {
  const { act } = useApp();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  async function run<T = unknown>(
    action: string,
    input: Record<string, unknown> = {},
    success = "",
  ): Promise<T | undefined> {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await act<T>(action, input);
      setNotice(success);
      return result;
    } catch (e) {
      setError(message(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, notice, run, setError };
}
export function Status({ error, notice }: { error: string; notice: string }) {
  return (
    <>
      <Feedback error={error} />
      {notice && (
        <p
          className="rounded-xl border-2 border-ink bg-lime p-3 text-sm font-bold"
          role="status"
        >
          {notice}
        </p>
      )}
    </>
  );
}
export function PersonRow({
  person,
  children,
}: {
  person: Person;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 py-3">
      <Link
        href={"/people/" + person.id}
        className="flex min-w-0 flex-1 items-center gap-3"
      >
        <Rook color="violet" size={40} />
        <strong className="min-w-0">@{person.handle}</strong>
      </Link>
      {children}
    </div>
  );
}
export function FriendButton({ person }: { person: Person }) {
  const { user, friends, blocks } = useApp();
  const { run, busy, error } = useSocialAction();
  if (!user || person.id === user.id || person.id.startsWith("sample-"))
    return null;
  const f = relationship(friends, user.id, person.id),
    blocked = blocks.some((b) => b.to === person.id);
  return (
    <div className="space-y-2">
      {blocked ? (
        <button
          className="chip"
          disabled={busy}
          onClick={() => void run("unblock", { target: person.id })}
        >
          Unblock
        </button>
      ) : f?.status === "accepted" ? (
        <span className="eyebrow">Friends ✓</span>
      ) : f?.status === "pending" && f.to === user.id ? (
        <div className="space-y-2">
          <p className="text-sm font-bold">Incoming friend request</p>
          <div className="flex flex-wrap gap-2">
            <button
              className="chip !bg-lime"
              disabled={busy}
              onClick={() =>
                void run("friendAccept", { target: person.id, requestId: f.id })
              }
            >
              Accept
            </button>
            <button
              className="chip"
              disabled={busy}
              onClick={() =>
                void run("friendDecline", {
                  target: person.id,
                  requestId: f.id,
                })
              }
            >
              Decline
            </button>
          </div>
        </div>
      ) : f?.status === "pending" ? (
        <div className="space-y-2">
          <p className="text-sm font-bold">Request sent · Awaiting response</p>
          <button
            className="chip"
            disabled={busy}
            onClick={() =>
              void run("friendRemove", { target: person.id, requestId: f.id })
            }
          >
            Cancel request
          </button>
        </div>
      ) : (
        <button
          className="chip !bg-lime"
          disabled={
            busy ||
            (f?.status === "declined" &&
              f.from === user.id &&
              Date.now() - f.at < 7 * 86400000)
          }
          onClick={() => void run("friend", { target: person.id })}
        >
          {f?.status === "declined" &&
          f.from === user.id &&
          Date.now() - f.at < 7 * 86400000
            ? "Request declined"
            : "Add friend +"}
        </button>
      )}
      <Feedback error={error} />
    </div>
  );
}
export function CopyField({
  value,
  label = "Invite link",
}: {
  value: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <input
          aria-label={label}
          className="field !mt-0 min-w-0 !text-xs"
          readOnly
          value={value}
          onFocus={(e) => e.target.select()}
        />
        <button
          className="chip shrink-0"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              setCopyError(false);
            } catch {
              setCopied(false);
              setCopyError(true);
            }
          }}
        >
          {copied ? "Copied ✓" : "Copy"}
        </button>
      </div>
      {copyError && (
        <p role="status" className="sub">
          Select the link above to copy it manually.
        </p>
      )}
    </div>
  );
}
export function DeliveryCard({
  d,
  compact = false,
}: {
  d: DeliveryView;
  compact?: boolean;
}) {
  const { run, busy } = useSocialAction();
  return (
    <article className="panel space-y-2">
      <Link
        href={
          d.owner
            ? "/responses/" + d.challenge
            : d.shared
              ? "/reveal/" + d.share
              : d.played
                ? "/play/" + d.share
                : "/c/" + d.share
        }
        className="block space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="eyebrow">
            {d.audience} · @{d.creator.handle}
          </span>
          <span
            className={
              "rounded-full px-2.5 py-1 text-xs font-bold " +
              (d.played ? "bg-violet-soft" : "bg-lime")
            }
          >
            {d.owner
              ? "Your post"
              : d.shared
                ? "Played"
                : d.played
                  ? "Played elsewhere"
                  : d.available
                    ? "Your turn"
                    : "Closed"}
          </span>
        </div>
        <h2 className="text-xl font-extrabold leading-tight">{d.question}</h2>
        <p className="sub">
          {d.progress ||
            (d.shared
              ? "See your move"
              : d.played
                ? "Share your existing move"
                : "Open position")}{" "}
          →
        </p>
      </Link>
      {!compact && !d.played && !d.owner && (
        <button
          disabled={busy}
          className="text-xs font-bold text-ink/60 underline"
          onClick={() => void run("dismiss", { delivery: d.id })}
        >
          Dismiss
        </button>
      )}
    </article>
  );
}
export function ReportButton({ subject }: { subject: string }) {
  const [open, setOpen] = useState(false),
    [reason, setReason] = useState("");
  const { run, busy, error, notice } = useSocialAction();
  return (
    <div className="space-y-2">
      {!open ? (
        <button
          className="text-sm font-bold underline"
          onClick={() => setOpen(true)}
        >
          Report
        </button>
      ) : (
        <div className="panel space-y-2">
          <label className="text-sm font-bold">
            Why are you reporting this?
            <textarea
              className="field !text-sm"
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Tell us what happened"
            />
          </label>
          <Button
            disabled={busy || !reason.trim()}
            onClick={() =>
              void run(
                "report",
                { subject, reason },
                "Report saved for review.",
              )
            }
          >
            Submit report
          </Button>
          <button className="chip" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
      )}
      <Status error={error} notice={notice} />
    </div>
  );
}
