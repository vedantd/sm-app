"use client";
import { ProviderIcon } from "@/components/ProviderIcon";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/Button";
import { Flow, Feedback } from "@/components/Flow";
import { errorMessage } from "@/lib/errors";
import { useApp } from "@/lib/store";
import {
  nameError,
  normalizeName,
  providerNameError,
} from "@/lib/challenges";
import { providerName } from "@/lib/imports";

export default function EditProfile() {
  const { user, players, editProfile } = useApp();
  const router = useRouter();
  const [username, setUsername] = useState(user?.handle || "");
  const [names, setNames] = useState({
    chesscom: user?.chesscom || "",
    lichess: user?.lichess || "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const handle = normalizeName(username);
  const clean = {
    chesscom: normalizeName(names.chesscom),
    lichess: normalizeName(names.lichess),
  };
  const invalidName = nameError(handle, players, user?.id);
  const invalidChess = providerNameError(clean.chesscom);
  const invalidLichess = providerNameError(clean.lichess);
  const dirty =
    handle !== user?.handle ||
    clean.chesscom !== (user?.chesscom || "") ||
    clean.lichess !== (user?.lichess || "");
  const invalid = !!(invalidName || invalidChess || invalidLichess);
  return (
    <Flow back="/profile">
      <h1 className="title">
        Edit <em>profile.</em>
      </h1>
      <form
        className="flex flex-1 flex-col gap-5"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!dirty || invalid || saving) return;
          setSaving(true);
          setError("");
          try {
            await editProfile({
              handle,
              chesscom: clean.chesscom || undefined,
              lichess: clean.lichess || undefined,
            });
            router.replace("/profile");
          } catch (e) {
            setError(errorMessage(e));
            setSaving(false);
          }
        }}
      >
        <fieldset disabled={saving} className="space-y-5">
          <label className="block">
            <span className="eyebrow">SameMove username</span>
            <input
              className="field"
              value={username}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              maxLength={19}
              required
              aria-invalid={!!invalidName}
              onChange={(e) => {
                setUsername(e.target.value);
                setError("");
              }}
            />
            <span className="sub block mt-2">
              3–18 letters, numbers or underscores. Your profile link and past
              moves stay the same.
            </span>
          </label>
          <Feedback error={invalidName} />
          <section className="panel space-y-4">
            <h2 className="text-lg font-extrabold">Chess usernames</h2>
            <p className="sub">
              Save your username to import public games and discover highlights automatically.
              Remove it to stop future checks. This does not verify ownership or give SameMove access to your chess accounts.
            </p>
            {(["chesscom", "lichess"] as const).map((p) => (
              <div key={p} className="space-y-2">
                <label className="block">
                  <span className="eyebrow"><ProviderIcon provider={p}/>{providerName[p]} username</span>
                  <input
                    className="field"
                    value={names[p]}
                    placeholder="Not added"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={31}
                    aria-invalid={!!providerNameError(clean[p])}
                    onChange={(e) => {
                      setNames((v) => ({ ...v, [p]: e.target.value }));
                      setError("");
                    }}
                  />
                </label>
                {names[p] && (
                  <button
                    type="button"
                    className="text-xs font-bold underline"
                    onClick={() => {
                      setNames((v) => ({ ...v, [p]: "" }));
                      setError("");
                    }}
                  >
                    Remove {providerName[p]} username
                  </button>
                )}
                <Feedback error={providerNameError(clean[p])} />
              </div>
            ))}
          </section>
        </fieldset>
        <Feedback error={error} />
        <div className="foot">
          <Button type="submit" disabled={!dirty || invalid || saving}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
          <Button variant="ghost" href="/profile" disabled={saving}>
            Cancel
          </Button>
        </div>
      </form>
    </Flow>
  );
}
