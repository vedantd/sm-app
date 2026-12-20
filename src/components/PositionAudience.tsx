"use client";

import { useState } from "react";
import Link from "next/link";
import { ResultStatusPill } from "@/components/ResultStatus";
import { publicProfileHref } from "@/lib/public-social";
import { v1Mode } from "@/lib/api/compat";
import { ChatAvatar } from "@/components/social/ChatAvatar";
import { CopyField, useSocialAction } from "@/components/social/Controls";
import type { ChallengeView, LinkStats } from "@/lib/social-types";
import { SOURCES, type Source } from "@/lib/share-links";
import { chatUrl, groupChat, personChat } from "@/lib/conversations";
import { audienceLabel, type positionResults } from "@/lib/position-results";

type Results = ReturnType<typeof positionResults>;

/**
 * Who was sent the position and hasn't played yet. Nudge sends it again to
 * their chats and groups; the server brings unplayed cards back to the top
 * and pushes at most once per 10 minutes.
 */
export function WaitingList({ results, c }: { results: Results; c?: ChallengeView }) {
  const nudge = useSocialAction();
  const [nudged, setNudged] = useState(false);
  const open = results.waiting.flatMap((p) => p.destinations).filter((d) => d.open && d.target);
  const targets = [...new Set(open.filter((d) => d.kind === "direct").map((d) => d.target!))];
  const circles = [...new Set(open.filter((d) => d.kind === "circle").map((d) => d.target!))];
  const canNudge = !!c && !results.closed && targets.length + circles.length > 0;
  return (
    <section className="result-section">
      <h2>
        Waiting <span className="result-waiting-count">{results.waiting.length}</span>
        {canNudge && (
          <button
            className="chip ml-auto !min-h-8 !px-3 !text-xs"
            disabled={nudge.busy || nudged}
            onClick={async () => {
              const r = await nudge.run("send", { challenge: c.token, targets, circles });
              if (r !== undefined) setNudged(true);
            }}
          >
            {nudged ? "Nudged" : nudge.busy ? "Nudging…" : "Nudge"}
          </button>
        )}
      </h2>
      {nudged && (
        <p className="sub" role="status">
          Sent again. It’s back at the top of their inbox.
        </p>
      )}
      {nudge.error && <p className="sub" role="alert">{nudge.error}</p>}
      {results.waiting.map((p) => (
        <div className="result-waiting-row" key={p.person.id}>
          <ChatAvatar title={p.person.handle} small />
          <div className="min-w-0 flex-1">
            <strong className="block truncate" title={"@" + p.person.handle}>{v1Mode ? <Link className="underline underline-offset-2" href={publicProfileHref(p.person.handle)}>@{p.person.handle}</Link> : "@"+p.person.handle}</strong>
            <p className="position-meta truncate">
              {p.destinations.map(audienceLabel).join(" · ")}
            </p>
          </div>
          <ResultStatusPill status={p.status === "opened" ? "seen" : "waiting"} />
        </div>
      ))}
      {!results.waiting.length && <p className="sub">No one waiting.</p>}
      {results.unavailablePlayers.length > 0 && (
        <details>
          <summary className="text-sm font-bold">
            {results.unavailablePlayers.length} no longer able to play
          </summary>
          {results.unavailablePlayers.map((p) => (
            <p key={p.person.id} className="sub mt-2">
              @{p.person.handle}
            </p>
          ))}
        </details>
      )}
    </section>
  );
}

/** Every chat, group and link the position went to, with the invitation link when open. */
export function SharedWith({
  results,
  linkUrl,
  stats,
}: {
  results: Results;
  linkUrl?: string;
  stats?: LinkStats;
}) {
  const top = stats && Object.entries(stats.bySource).sort((a, b) => b[1] - a[1])[0];
  return (
    <section className="result-section">
      <h2>Shared with</h2>
      {results.destinations.map((d) => (
        <div key={d.id} className="result-destination">
          <ChatAvatar
            group={d.kind === "circle"}
            title={d.kind === "link" ? "Link" : d.name}
            small
          />
          <div className="flex-1 min-w-0">
            <strong>{d.name}</strong>
            <p className="position-meta">
              {d.kind === "link"
                ? "Invitation link"
                : d.kind === "circle"
                  ? "Group"
                  : "Personal"}{" "}
              ·{" "}
              {d.recipients.filter((r) => r.status === "responded").length}/
              {d.recipients.length} {d.kind === "link" ? "known " : ""}played
              {!d.open ? " · Closed" : ""}
            </p>
          </div>
          {d.target && d.open && d.kind !== "link" ? (
            <Link
              className="results-text-link"
              href={chatUrl(
                d.kind === "circle"
                  ? groupChat(d.target)
                  : personChat(d.target),
              )}
            >
              Chat
            </Link>
          ) : null}
        </div>
      ))}
      {!results.destinations.length && (
        <p className="sub">
          {results.notShared
            ? "You haven't shared this position yet."
            : "No currently visible sharing destinations."}
        </p>
      )}
      {results.openLink && (
        <>
          {stats ? (
            <div className="link-funnel" aria-label="Public link funnel">
              <span><strong>{stats.opens}</strong> opened</span>
              {!!stats.picks && <span><strong>{stats.picks}</strong> picked a move</span>}
              <span><strong>{stats.signins}</strong> started sign-in</span>
              <span><strong>{stats.played}</strong> played</span>
              {top && (
                <p className="sub w-full">
                  Most opens from {SOURCES[top[0] as Source] ?? top[0]}.
                </p>
              )}
            </div>
          ) : (
            <p className="sub">Opens show up here once someone taps the link. No one is identified until they sign in.</p>
          )}
          {linkUrl && <CopyField value={linkUrl} label="Invitation link" />}
        </>
      )}
    </section>
  );
}
