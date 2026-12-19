"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Flow, Feedback, message } from "@/components/Flow";
import { Button } from "@/components/Button";
import { useApp } from "@/lib/store";
import { nameError, normalizeName } from "@/lib/challenges";
export default function Settings() {
  const {
      players,
      user,
      editProfile,
      deleteProfile,
      preferences,
      blocks,
      act,
      demo,
    } = useApp(),
    router = useRouter();
  const [value, setValue] = useState(user?.handle || ""),
    [confirm, setConfirm] = useState(false),
    [error, setError] = useState("");
  const handle = normalizeName(value);
  const invalid = nameError(handle, players, user?.id);
  return (
    <Flow back="/profile">
      <h1 className="title">
        Your <em>account.</em>
      </h1>
      <label className="mt-6">
        <span className="eyebrow">Username</span>
        <input
          value={value}
          autoCapitalize="none"
          maxLength={19}
          className="field"
          onChange={(e) => {
            setValue(e.target.value);
            setError("");
          }}
        />
      </label>
      <Feedback error={invalid || error} />
      <Button
        disabled={!!invalid || handle === user?.handle}
        onClick={async () => {
          try {
            await editProfile({ handle });
            router.replace("/profile");
          } catch (e) {
            setError(message(e));
          }
        }}
      >
        Save username
      </Button>
      <p className="sub">
        Your new name will appear on previous replies. Your locked moves stay
        the same.
      </p>
      <div className="panel space-y-3">
        <h2 className="text-xl font-bold">Notifications</h2>
        <p className="sub">
          Choose which in-app activity appears in Inbox. Your turn stays
          available.
        </p>
        {(["invites", "activity", "discussions"] as const).map((k) => (
          <label key={k} className="flex items-center gap-2 text-sm font-bold">
            <input
              type="checkbox"
              className="size-5 accent-ink"
              checked={preferences[k]}
              onChange={async (e) => {
                try {
                  await act("preferences", { [k]: e.target.checked });
                } catch (e) {
                  setError(message(e));
                }
              }}
            />
            {k === "invites"
              ? "Invitations and requests"
              : k === "activity"
                ? "Challenge replies"
                : "Discussion replies and reactions"}
          </label>
        ))}
      </div>
      <div className="panel space-y-2">
        <h2 className="text-xl font-bold">Blocked players</h2>
        {blocks.map((b) => (
          <div key={b.id} className="flex items-center justify-between gap-2">
            <strong>
              @{players.find((p) => p.id === b.to)?.handle || "Player"}
            </strong>
            <button
              className="chip"
              onClick={async () => {
                try {
                  await act("unblock", { target: b.to });
                } catch (e) {
                  setError(message(e));
                }
              }}
            >
              Unblock
            </button>
          </div>
        ))}
        {!blocks.length && <p className="sub">No blocked players.</p>}
      </div>
      <p className="sub">
        {demo
          ? "Demo sign-in is for isolated testing only."
          : "Sign back in with the same Google account to restore access."}
      </p>
      <div className="foot">
        {confirm ? (
          <div className="panel space-y-4 !bg-coral-soft">
            <h2 className="text-xl font-bold">Delete @{user?.handle}?</h2>
            <p className="sub">
              This removes your SameMove profile, challenges and replies. It
              leaves your chess accounts untouched. This can’t be undone.
            </p>
            <Button
              onClick={async () => {
                try {
                  await deleteProfile();
                  router.replace("/");
                } catch (e) {
                  setError(message(e));
                }
              }}
            >
              Delete permanently
            </Button>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button variant="secondary" onClick={() => setConfirm(true)}>
            Delete account
          </Button>
        )}
      </div>
    </Flow>
  );
}
