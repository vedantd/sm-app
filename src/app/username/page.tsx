"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Flow, Feedback, message, Notice } from "@/components/Flow";
import { Button } from "@/components/Button";
import { Rook } from "@/components/Rook";
import { nameError, normalizeName } from "@/lib/challenges";
import { destination } from "@/lib/navigation";
import { useApp } from "@/lib/store";
function Username() {
  const params = useSearchParams(),
    router = useRouter();
  const next = destination(params.get("next")),
    existing = params.get("mode") === "return";
  const { players, signIn, demo, needsName } = useApp();
  const [name, setName] = useState(""),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const handle = normalizeName(name);
  const invalid = existing ? "" : nameError(handle, players);
  if (!demo && !needsName)
    return (
      <Notice
        title="Sign in first"
        href={"/sign-in?next=" + encodeURIComponent(next)}
        action="Sign in"
      />
    );
  return (
    <Flow back={"/sign-in?next=" + encodeURIComponent(next)}>
      <Rook size={100} className="mx-auto -rotate-6" />
      <h1 className="title">
        {existing ? (
          <>
            Welcome <em>back.</em>
          </>
        ) : (
          <>
            Pick a <em>name.</em>
          </>
        )}
      </h1>
      <p className="sub">
        {existing
          ? "Enter an existing demo username."
          : "Friends will see this name next to your move."}
      </p>
      <form
        className="flex flex-1 flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!handle || invalid || saving) return;
          setSaving(true);
          try {
            await signIn(handle, existing);
            router.replace(next);
          } catch (e) {
            setError(message(e));
            setSaving(false);
          }
        }}
      >
        <label>
          <span className="eyebrow">Your username</span>
          <input
            className="field"
            value={name}
            placeholder="@username"
            autoComplete="username"
            autoCapitalize="none"
            maxLength={19}
            spellCheck={false}
            onChange={(e) => {
              setError("");
              setName(e.target.value);
            }}
          />
        </label>
        <Feedback error={error || (name && invalid)} />
        {!existing && handle && !invalid && (
          <p role="status" className="sub">
            Username format looks good
          </p>
        )}
        <div className="foot text-center">
          <Button type="submit" disabled={!handle || !!invalid || saving}>
            {saving
              ? "Signing in…"
              : next.startsWith("/play/")
                ? "Play the challenge"
                : "Continue"}
          </Button>
          {demo && (
            <Link
              className="block py-3 text-sm font-bold underline"
              href={
                "/username?mode=" +
                (existing ? "new" : "return") +
                "&next=" +
                encodeURIComponent(next)
              }
            >
              {existing ? "Create a demo profile" : "I already have a username"}
            </Link>
          )}
        </div>
      </form>
    </Flow>
  );
}
export default function Page() {
  return (
    <Suspense>
      <Username />
    </Suspense>
  );
}
