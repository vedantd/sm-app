"use client";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/Button";
import { Feedback } from "@/components/Flow";
import { v1Mode } from "@/lib/api/compat";
import { changeListing, publicProfileHref } from "@/lib/public-social";
import { errorMessage } from "@/lib/errors";
import { useApp } from "@/lib/store";
import type { ChallengeView } from "@/lib/social-types";

/** Public listing is separate from making or revoking a share link. */
export function ListingControl({ challenge }: { challenge: ChallengeView }) {
  const { user, refresh } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<boolean | null>(null);
  const [confirm, setConfirm] = useState(false);
  if (!v1Mode || !user || challenge.owner !== user.id) return null;
  const listed = pending ?? !!challenge.publicListed;
  async function toggle(next: boolean) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await changeListing(challenge.canonicalId ?? challenge.token, next);
      setPending(next); setConfirm(false);
      await refresh();
      setPending(null);
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  return (
    <section className="share-option public-listing-option" aria-label="Publish to your profile">
      <div>
        <p className="share-option-kicker">Public profile</p>
        <h2 className="section-title">{listed ? "Published to your profile" : "Publish for everyone"}</h2>
        <p className="sub">{listed
          ? "People can discover this position and play it. New public moves contribute to your profile."
          : "List this position in Discover and on your public profile. Your SameMove username, board and question become public; your move, replay and note unlock after they play."}</p>
      </div>
      {listed ? <>
        <Link className="chip" href={publicProfileHref(user.handle)}>Open profile →</Link>
        <Button variant="secondary" disabled={busy} onClick={() => void toggle(false)}>{busy ? "Removing…" : "Remove from profile"}</Button>
        <p className="sub">Removing the listing keeps any existing link and private shares working.</p>
      </> : confirm ? <>
        <p className="font-bold text-sm">Anyone can play this position and see the original game and note after their attempt. Publish it?</p>
        <Button disabled={busy} onClick={() => void toggle(true)}>{busy ? "Publishing…" : "Confirm public publish"}</Button>
        <Button disabled={busy} variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
      </> : <Button variant="lime" disabled={busy} onClick={() => setConfirm(true)}>Publish to profile</Button>}
      <Feedback error={error} />
    </section>
  );
}
