"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Flow, Feedback, message } from "@/components/Flow";
import { Button } from "@/components/Button";
import { useApp } from "@/lib/store";
import { nameError, normalizeName } from "@/lib/challenges";
export default function Settings() {
  const { players, user, editProfile, deleteProfile } = useApp(),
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
      <div className="foot">
        {confirm ? (
          <div className="panel space-y-4 !bg-coral-soft">
            <h2 className="text-xl font-bold">Delete @{user?.handle}?</h2>
            <p className="sub">
              This removes your local profile, challenges and replies from this
              browser. It leaves your chess accounts untouched. This can’t be
              undone.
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
            Delete local profile
          </Button>
        )}
      </div>
    </Flow>
  );
}
