"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/Button";
import { Flow, Feedback, message } from "@/components/Flow";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";

export default function DeleteAccount() {
  const { user, deleteProfile } = useApp();
  const router = useRouter();
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Flow back="/profile/settings">
      <h1 className="title">
        Delete <em>account.</em>
      </h1>
      <section className="panel !bg-coral-soft space-y-3">
        <h2 className="font-extrabold text-xl">This cannot be undone.</h2>
        <p className="sub">
          Deleting @{user?.handle} removes your SameMove profile, published
          challenges, replies, comments, friendships and pending requests. You
          will be signed out everywhere.
        </p>
        <p className="sub">
          Groups with other active members stay with a new owner. Other players’
          content and private moderation reports submitted by others may remain.
          Your Google, Chess.com and Lichess accounts are unaffected.
        </p>
      </section>
      <form
        className="flex flex-1 flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || confirm !== user?.handle) return;
          setBusy(true);
          setError("");
          try {
            await deleteProfile(confirm);
            router.replace("/");
          } catch (e) {
            setError(message(e));
            setBusy(false);
          }
        }}
      >
        <label className="block">
          <span className="text-sm font-bold">
            Type your username, {user?.handle}, to confirm.
          </span>
          <input
            className="field"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={confirm}
            disabled={busy}
            onChange={(e) => {
              setConfirm(e.target.value);
              setError("");
            }}
          />
        </label>
        <Feedback error={error} />
        {v1Mode && error.includes("Sign in again") && <Button onClick={()=>window.location.assign("/api/v1/auth/google/start?purpose=reauth&next=/profile/delete")}>Confirm your Google account</Button>}
        <div className="foot">
          <button
            className="account-danger-button"
            type="submit"
            disabled={busy || confirm !== user?.handle}
          >
            {busy ? "Deleting…" : "Delete account permanently"}
          </button>
          <Button href="/profile/settings" variant="secondary" disabled={busy}>
            Keep my account
          </Button>
        </div>
      </form>
    </Flow>
  );
}
