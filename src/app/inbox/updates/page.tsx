"use client";
import Link from "next/link";
import { Flow } from "@/components/Flow";
import { useApp } from "@/lib/store";
import { buildConversations, inboxUpdates } from "@/lib/conversations";
import { formatWhen } from "@/lib/when";
import { destination } from "@/lib/navigation";
import { Status, useSocialAction } from "@/components/social/Controls";
export default function Updates() {
  const app = useApp(), { players } = app,
    { run, busy, error, notice } = useSocialAction();
  const activity = inboxUpdates(app.activity, buildConversations(app));
  const unread = activity.filter(n => !n.read).map(n => n.id);
  return (
    <Flow back="/inbox">
      <div className="flex justify-between items-center gap-2">
        <h1 className="title">Activity.</h1>
        <button
          className="chip"
          disabled={busy || !unread.length}
          onClick={() => void run("readActivity", { ids: unread.slice(0,500) })}
        >
          Mark updates read
        </button>
      </div>
      {activity.map((n) => (
        <Link
          key={n.id}
          href={destination(n.href)}
          onClick={() => void run("readActivity", { id: n.id })}
          className={"card " + (!n.read ? "card-new" : "")}
        >
          <strong>
            @{players.find((p) => p.id === n.actor)?.handle || "Player"}{" "}
            {n.text}
          </strong>
          <p className="sub">{formatWhen(n.at)}</p>
        </Link>
      ))}
      {!activity.length && (
        <p className="sub">No additional updates. Your messages are in Inbox and moves received are in Results.</p>
      )}
      <Status error={error} notice={notice} />
    </Flow>
  );
}
