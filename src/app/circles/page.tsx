"use client";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useApp } from "@/lib/store";
import { Flow } from "@/components/Flow";
import { Button } from "@/components/Button";
import { Status, useSocialAction } from "@/components/social/Controls";
import { Rook } from "@/components/Rook";
function Create() {
  const { user, players, friends, sent } = useApp(),
    router = useRouter(),
    params = useSearchParams();
  const { run, busy, error, notice } = useSocialAction();
  const [name, setName] = useState(""),
    [selected, setSelected] = useState<string[]>([]);
  const c = sent.find((c) => c.token === params.get("from"));
  const ids = new Set([
    ...friends
      .filter((f) => f.status === "accepted")
      .map((f) => (f.from === user!.id ? f.to : f.from)),
    ...(c?.replies.map((r) => r.playerId) || []),
  ]);
  const people = players.filter(
    (p) => ids.has(p.id) && !p.id.startsWith("sample-"),
  );
  return (
    <Flow back="/people">
      <Rook size={85} className="mx-auto" />
      <h1 className="title">
        Start a <em>circle.</em>
      </h1>
      <p className="sub">
        A private group for your chess friends. Everyone chooses whether to
        join.
      </p>
      <label className="text-sm font-bold">
        Circle name
        <input
          className="field"
          placeholder="Friday Blitz"
          maxLength={48}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <h2 className="eyebrow">Invite people · {selected.length}</h2>
      {people.map((p) => (
        <label key={p.id} className="panel flex items-center gap-3">
          <input
            type="checkbox"
            className="size-5 accent-ink"
            checked={selected.includes(p.id)}
            onChange={(e) =>
              setSelected((v) =>
                e.target.checked ? [...v, p.id] : v.filter((x) => x !== p.id),
              )
            }
          />
          <Rook size={32} color="violet" />@{p.handle}
        </label>
      ))}
      {!people.length && (
        <p className="sub">
          Create the circle now and share its invitation link afterward.
        </p>
      )}
      <Status error={error} notice={notice} />
      <Button
        disabled={!name.trim() || busy}
        onClick={async () => {
          const id = await run<string>("circleCreate", {
            name,
            targets: selected,
          });
          if (id) router.push("/circles/" + id);
        }}
      >
        Create circle ↗
      </Button>
    </Flow>
  );
}
export default function Page() {
  return (
    <Suspense>
      <Create />
    </Suspense>
  );
}
