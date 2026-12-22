"use client";
import { useState } from "react";
import Link from "next/link";
import { PublicLinkShare } from "@/components/PublicLinkShare";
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
  const [collection,setCollection]=useState(challenge.publicCollection||"");
  if (!v1Mode || !user || challenge.owner !== user.id) return null;
  const listed = pending ?? !!challenge.publicListed;
  async function toggle(next: boolean) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await changeListing(challenge.canonicalId ?? challenge.token, next, next?collection:undefined);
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
          ? "People can discover this position and play it. Only attempts made through its public link contribute to your public profile."
          : "Publish to Discover and your public profile. A separate public link keeps unlisted audiences and their responses distinct."}</p>
      </div>
      {(listed||confirm) && <label className="block"><span className="eyebrow">Public collection (optional)</span><input maxLength={48} className="field" aria-label="Public collection" placeholder="e.g. Blitz tactics" value={collection} onChange={e=>setCollection(e.target.value)}/></label>}
      {listed ? <>
        {collection.trim()!==(challenge.publicCollection||"") && <Button variant="secondary" disabled={busy} onClick={()=>void toggle(true)}>Save collection</Button>}
        <Link className="chip" href={publicProfileHref(user.handle)}>Open profile →</Link>
        {challenge.publicLinkId && <PublicLinkShare label="Public share link" linkId={challenge.publicLinkId} link={location.origin+"/c/"+challenge.publicLinkId} creator={user.handle} question={challenge.question}/>}
        <Button variant="secondary" disabled={busy} onClick={() => void toggle(false)}>{busy ? "Removing…" : "Remove from profile"}</Button>
        <p className="sub">Removing the listing hides it from Discover and your profile. Existing links still work.</p>
      </> : confirm ? <>
        <p className="font-bold text-sm">Anyone can play this position and see the original game and note after their attempt. Publish it?</p>
        <Button disabled={busy} onClick={() => void toggle(true)}>{busy ? "Publishing…" : "Confirm public publish"}</Button>
        <Button disabled={busy} variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
      </> : <Button variant="lime" disabled={busy} onClick={() => setConfirm(true)}>Publish to profile</Button>}
      <Feedback error={error} />
    </section>
  );
}
