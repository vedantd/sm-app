"use client";
import Link from "next/link";
import { Flow } from "@/components/Flow";
import { useApp } from "@/lib/store";
import { destination } from "@/lib/navigation";
import { Status, useSocialAction } from "@/components/social/Controls";
export default function Updates() {
  const { activity, players } = useApp(),
    { run, busy, error, notice } = useSocialAction();
  return (
    <Flow back="/inbox">
      <div className="flex justify-between items-center gap-2">
        <h1 className="title">Activity.</h1>
        <button
          className="chip"
          disabled={busy}
          onClick={() => void run("readActivity", { id: "all" })}
        >
          Mark all read
        </button>
      </div>
      {activity.map((n) => (
        <Link
          key={n.id}
          href={destination(n.href)}
          onClick={() => void run("readActivity", { id: n.id })}
          className={"panel block " + (!n.read ? "!bg-lime" : "")}
        >
          <strong>
            @{players.find((p) => p.id === n.actor)?.handle || "Player"}{" "}
            {n.text}
          </strong>
          <p className="sub">{new Date(n.at).toLocaleString()}</p>
        </Link>
      ))}
      {!activity.length && (
        <p className="sub">Your recent activity will appear here.</p>
      )}
      <Status error={error} notice={notice} />
    </Flow>
  );
}
