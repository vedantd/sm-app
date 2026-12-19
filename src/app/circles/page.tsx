"use client";
import { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useApp } from "@/lib/store";
import { Flow } from "@/components/Flow";
import { Button } from "@/components/Button";
import { PageLoading } from "@/components/PhoneShell";
import { Status, useSocialAction } from "@/components/social/Controls";
import { ChatAvatar } from "@/components/social/ChatInbox";
import { chatUrl, groupChat } from "@/lib/conversations";

function Create() {
  const { user, players, friends, sent } = useApp(),
    router = useRouter(),
    params = useSearchParams();
  const { run, busy, error, notice } = useSocialAction();
  const [name, setName] = useState(""),
    [selected, setSelected] = useState<string[]>([]),
    [search, setSearch] = useState("");
  const c = sent.find((c) => c.token === params.get("from"));
  const ids = new Set([
    ...friends
      .filter((f) => f.status === "accepted")
      .map((f) => (f.from === user!.id ? f.to : f.from)),
    ...(c?.replies.map((r) => r.playerId) || []),
  ]);
  const people = players
    .filter((p) => ids.has(p.id) && !p.id.startsWith("sample-"))
    .sort((a, b) => a.handle.localeCompare(b.handle));
  const visible = people.filter((p) =>
    p.handle
      .toLowerCase()
      .includes(search.trim().replace(/^@/, "").toLowerCase()),
  );
  return (
    <Flow back="/inbox">
      <div className="flex items-center gap-3">
        <ChatAvatar title="Group" group />
        <h1 className="title">
          New <em>group.</em>
        </h1>
      </div>
      <label className="text-sm font-bold">
        Group name
        <input
          className="field"
          placeholder="Friday blitz"
          maxLength={48}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-extrabold">Add friends</h2>
        <p className="sub">{selected.length} selected</p>
      </div>
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {people
            .filter((p) => selected.includes(p.id))
            .map((p) => (
              <button
                key={p.id}
                className="chip !bg-violet-soft"
                onClick={() => setSelected((v) => v.filter((x) => x !== p.id))}
              >
                @{p.handle} ×
              </button>
            ))}
        </div>
      )}
      {people.length > 0 && (
        <label className="chat-search !mt-0">
          <span aria-hidden>⌕</span>
          <input
            aria-label="Search friends to invite"
            placeholder="Search friends"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      )}
      <div className="divide-y divide-ink/10">
        {visible.map((p) => (
          <label key={p.id} className="friends-row cursor-pointer">
            <ChatAvatar title={p.handle} />
            <strong className="flex-1">@{p.handle}</strong>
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
          </label>
        ))}
      </div>
      {!visible.length && (
        <p className="sub">
          {search
            ? "No matching friends."
            : "You can create a group and invite friends with a link."}
        </p>
      )}
      <Status error={error} notice={notice} />
      <div className="foot">
        <Button
          disabled={!name.trim() || selected.length > 24 || busy}
          onClick={async () => {
            const id = await run<string>("circleCreate", {
              name,
              targets: selected,
            });
            if (id) router.replace(chatUrl(groupChat(id)));
          }}
        >
          {busy
            ? "Creating…"
            : "Create group" +
              (selected.length ? " · " + selected.length : "") +
              " ↗"}
        </Button>
        <p className="sub text-center">
          Friends receive an invitation to join.
        </p>
      </div>
    </Flow>
  );
}
export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Create />
    </Suspense>
  );
}
