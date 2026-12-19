"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { Feedback } from "@/components/Flow";
import { changePublicVisibility, profileVisibility, publicProfileHref } from "@/lib/public-social";
import { errorMessage } from "@/lib/errors";
import { v1Mode } from "@/lib/api/compat";

export function ProfileVisibility({ handle }: { handle: string }) {
  const [enabled, setEnabled] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!v1Mode) return;
    let live = true;
    profileVisibility().then(r => { if (live) { setEnabled(r.enabled); setError(""); } }).catch(e => { if (live) setError(errorMessage(e)); });
    return () => { live = false; };
  }, [revision]);
  async function toggle(next: boolean) {
    setBusy(true); setError("");
    try { const r = await changePublicVisibility(next); setEnabled(r.enabled); setConfirm(false); }
    catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  if (!v1Mode) return null;
  return <section className="account-section space-y-3">
    <h2>Public profile</h2>
    {enabled === undefined ? error ? <><Feedback error={error} /><button className="chip" onClick={() => setRevision(n => n + 1)}>Retry</button></> : <p className="sub" role="status">Loading…</p> : <>
      <p className="sub">{enabled ? "People can find your public profile, follow you and play your published positions. Your private games and chats stay private." : "Make your SameMove username discoverable, follow players and build a collection of public positions. Your chess handles and private activity stay private."}</p>
      {enabled ? <><Button href={publicProfileHref(handle)} variant="lime">View public profile</Button>{confirm ? <><p className="font-bold text-sm">Turning off your public profile unlists all your positions and removes your followers and following relationships. Existing share links continue to work.</p><Button variant="secondary" disabled={busy} onClick={() => void toggle(false)}>Confirm turn off</Button><Button variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button></> : <button className="chip" onClick={() => setConfirm(true)}>Turn off public profile</button>}</> : <Button variant="secondary" disabled={busy} onClick={() => void toggle(true)}>{busy ? "Enabling…" : "Enable public profile"}</Button>}
      <Feedback error={error} />
    </>}
  </section>;
}
