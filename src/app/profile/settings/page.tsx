"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Flow } from "@/components/Flow";
import { Button } from "@/components/Button";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";
import { Status, useSocialAction } from "@/components/social/Controls";

const labels = {
  invites: "Invitations and requests",
  activity: "Challenge replies",
  discussions: "Discussion and reactions",
} as const;

export default function Settings() {
  const {
    user,
    players,
    preferences,
    blocks,
    demo,
    clearWorkspace,
    games,
    draft,
  } = useApp();
  const router = useRouter();
  const { run, busy, error, notice } = useSocialAction();
  const [confirm, setConfirm] = useState<"all" | "clear" | "current" | null>(
    null,
  );
  const [localNotice, setLocalNotice] = useState("");
  return (
    <Flow back="/profile">
      <h1 className="title">
        Settings<span className="text-violet-deep">.</span>
      </h1>
      <Status error={error} notice={localNotice || notice} />
      <section className="account-section">
        <h2>Account</h2>
        <div className="account-list">
          <Link className="account-row" href="/profile/edit">
            <div>
              <strong>Edit profile</strong>
              <small>@{user?.handle}</small>
            </div>
            <span aria-hidden>›</span>
          </Link>
          <div className="account-row">
            <div>
              <strong>Sign-in method</strong>
              <small>{demo ? "Demo username" : "Google account"}</small>
            </div>
            <span className="account-status">
              {demo ? "Test only" : "Connected"}
            </span>
          </div>
        </div>
      </section>
      <section className="account-section">
        <h2>Notifications</h2>
        <div className="account-list">
          {(Object.keys(labels) as Array<keyof typeof labels>).map((k) => (
            <label className="account-row" key={k}>
              <strong>{labels[k]}</strong>
              <input
                className="account-toggle"
                type="checkbox"
                role="switch"
                checked={preferences[k]}
                disabled={busy}
                onChange={(e) => {
                  setLocalNotice("");
                  void run(
                    "preferences",
                    { [k]: e.target.checked },
                    "Preferences saved.",
                  );
                }}
              />
            </label>
          ))}
        </div>
        <p className="sub">
          In-app activity only. Pending requests and positions you haven’t
          played remain accessible.
        </p>
      </section>
      <section className="account-section">
        <h2>
          Blocked players <span>{blocks.length}</span>
        </h2>
        <div className="account-list">
          {blocks.length ? (
            blocks.map((b) => (
              <div className="account-row" key={b.id}>
                <strong>
                  @{players.find((p) => p.id === b.to)?.handle || "Player"}
                </strong>
                <button
                  disabled={busy}
                  className="chip"
                  onClick={() => {
                    setLocalNotice("");
                    void run("unblock", { target: b.to }, "Player unblocked.");
                  }}
                >
                  Unblock
                </button>
              </div>
            ))
          ) : (
            <div className="account-row">
              <p className="sub">No blocked players.</p>
            </div>
          )}
        </div>
        {blocks.length > 0 && (
          <p className="sub">
            Unblocking does not restore a previous friendship or invitation.
          </p>
        )}
      </section>
      <section className="account-section">
        <h2>Local data</h2>
        <div className="account-list">
          <button
            className="account-row"
            disabled={busy || (!games.length && !draft)}
            onClick={() => {
              setConfirm("clear");
              setLocalNotice("");
            }}
          >
            <div>
              <strong>Clear imported games and draft</strong>
              <small>
                {games.length} imported {games.length === 1 ? "game" : "games"}
                {draft ? " · 1 draft" : ""} in this tab
              </small>
            </div>
            <span aria-hidden>›</span>
          </button>
          {confirm === "clear" && (
            <div className="account-confirm">
              <p className="sub">
                Clear {v1Mode?"saved":"local"} imports and your unfinished draft? Shared challenges
                and replies stay on SameMove.
              </p>
              <Button
                onClick={async () => {
                  try{await clearWorkspace();setConfirm(null);setLocalNotice("Games and draft cleared.");}catch(e){setLocalNotice(e instanceof Error?e.message:"Could not clear games.");}
                }}
              >
                Clear saved data
              </Button>
              <Button variant="ghost" onClick={() => setConfirm(null)}>
                Cancel
              </Button>
            </div>
          )}
        </div>
      </section>
      <section className="account-section">
        <h2>Sessions</h2>
        <div className="account-list">
          <button
            className="account-row"
            disabled={busy}
            onClick={async () => {
              if (games.length || draft) {
                setConfirm("current");
                return;
              }
              if (await run("logout")) router.replace("/");
            }}
          >
            <strong>Sign out</strong>
            <span aria-hidden>›</span>
          </button>
          {confirm === "current" && (
            <div className="account-confirm">
              <p className="sub">
                Signing out clears imported games and any unfinished draft in
                this tab. Published challenges stay on SameMove.
              </p>
              <Button
                disabled={busy}
                onClick={async () => {
                  if (await run("logout")) router.replace("/");
                }}
              >
                {busy ? "Signing out…" : "Sign out"}
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => setConfirm(null)}
              >
                Cancel
              </Button>
            </div>
          )}
          <button
            className="account-row"
            disabled={busy}
            onClick={() => {
              setConfirm("all");
              setLocalNotice("");
            }}
          >
            <strong>Sign out everywhere</strong>
            <span aria-hidden>›</span>
          </button>
          {confirm === "all" && (
            <div className="account-confirm">
              <p className="sub">
                End all SameMove sessions, including this one? Unsaved local
                imports and drafts in signed-out tabs will be cleared.
              </p>
              <Button
                disabled={busy}
                onClick={async () => {
                  if (await run("logoutAll")) router.replace("/");
                }}
              >
                {busy ? "Signing out…" : "Sign out everywhere"}
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => setConfirm(null)}
              >
                Cancel
              </Button>
            </div>
          )}
        </div>
      </section>
      <section className="account-section">
        <h2>About</h2>
        <div className="account-list">
          <Link className="account-row" href="/#how-it-works">
            <strong>How it works</strong>
            <span aria-hidden>›</span>
          </Link>
          <Link className="account-row" href="/privacy">
            <strong>Privacy</strong>
            <span aria-hidden>›</span>
          </Link>
          <Link className="account-row" href="/terms">
            <strong>Terms</strong>
            <span aria-hidden>›</span>
          </Link>
        </div>
      </section>
      <section className="account-section">
        <h2>Danger zone</h2>
        <Link
          href="/profile/delete"
          className="account-list account-row account-danger-link"
        >
          <strong>Delete account</strong>
          <span aria-hidden>›</span>
        </Link>
      </section>
    </Flow>
  );
}
