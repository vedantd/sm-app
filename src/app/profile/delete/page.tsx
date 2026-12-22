"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/Button";
import { Flow, Feedback } from "@/components/Flow";
import { ApiError, v1Mode } from "@/lib/api/compat";
import { errorMessage, errorText } from "@/lib/errors";
import { useApp } from "@/lib/store";

export default function DeleteAccount() {
  const { user, deleteProfile, guest } = useApp();
  const router = useRouter();
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const code = new URLSearchParams(location.search).get("error");
    if (code) setError(errorText(code));
  }, []);
  const [reauth, setReauth] = useState(false);
  return (
    <Flow back={guest ? "/home" : "/profile/settings"}>
      <h1 className="title">
        Delete <em>account.</em>
      </h1>
      <section className="card card-error space-y-3">
        <h2 className="font-extrabold text-xl">This cannot be undone.</h2>
        <p className="sub">
          {guest ? "This permanently removes your guest nickname, moves and session." : <>This removes @{user?.handle}, your positions, moves, messages and friends, and signs you out everywhere. Groups you own pass to another member. Your Google, Chess.com and Lichess accounts aren’t affected.</>}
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
            setError(errorMessage(e));
            setReauth(e instanceof ApiError && e.code === "REAUTH_REQUIRED");
            setBusy(false);
          }
        }}
      >
        <label className="block">
          <span className="text-sm font-bold">
            Type {user?.handle} to confirm.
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
              setReauth(false);
            }}
          />
        </label>
        <Feedback error={error} />
        {v1Mode && reauth && <Button onClick={()=>window.location.assign("/api/v1/auth/google/start?purpose=reauth&next=/profile/delete")}>Confirm your Google account</Button>}
        <div className="foot">
          <button
            className="account-danger-button"
            type="submit"
            disabled={busy || confirm !== user?.handle}
          >
            {busy ? "Deleting…" : "Delete account permanently"}
          </button>
          <Button href={guest ? "/home" : "/profile/settings"} variant="secondary" disabled={busy}>
            Keep my account
          </Button>
        </div>
      </form>
    </Flow>
  );
}
