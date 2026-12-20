"use client";
import { Suspense, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Flow, Feedback, Notice } from "@/components/Flow";
import { errorMessage } from "@/lib/errors";
import { Button } from "@/components/Button";
import { PageLoading } from "@/components/PhoneShell";
import { Rook } from "@/components/Rook";
import { nameError, normalizeName } from "@/lib/challenges";
import { destination } from "@/lib/navigation";
import { useApp } from "@/lib/store";
import { v1Mode } from "@/lib/api/compat";
function Username() {
  const params = useSearchParams(),
    router = useRouter();
  const next = destination(params.get("next") || (v1Mode ? "/home" : "/inbox")),
    existing = params.get("mode") === "return";
  const app = useApp();
  const { players, signIn, signOut, deleteProfile, needsName } = app;
  const demo = !v1Mode && app.demo, hostedDemo = !v1Mode && app.hostedDemo;
  const [name, setName] = useState(""),
    [error, setError] = useState(""),
    [password, setPassword] = useState(""),
    [saving, setSaving] = useState(false),
    [cancelSignup, setCancelSignup] = useState(false);
  const handle = normalizeName(name);
  const invalid = existing ? "" : nameError(handle, players);
  useEffect(() => { if (app.user && !demo && !needsName) router.replace(next); }, [app.user, demo, needsName, router, next]);
  if (app.user && !demo && !needsName) return <PageLoading />;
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
          : v1Mode ? "This is your public SameMove username. Your private games and messages stay private." : "Friends will see this name next to your move."}
      </p>
      <form
        className="flex flex-1 flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!handle || invalid || saving || (hostedDemo && password.length < 8)) return;
          setSaving(true);
          try {
            await signIn(handle, existing, password);
            router.replace(next);
          } catch (e) {
            setError(errorMessage(e));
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
        {hostedDemo && (
          <label>
            <span className="eyebrow">Password</span>
            <input className="field" type="password" value={password}
              autoComplete={existing ? "current-password" : "new-password"}
              minLength={8} maxLength={128} required
              placeholder={existing ? "Your password" : "At least 8 characters"}
              onChange={(e) => { setError(""); setPassword(e.target.value); }}
            />
          </label>
        )}
        <Feedback error={error || (name && invalid)} />
        {!existing && handle && !invalid && (
          <p role="status" className="sub">
            Username format looks good
          </p>
        )}
        <div className="foot text-center">
          <Button type="submit" disabled={!handle || !!invalid || saving || (hostedDemo && password.length < 8)}>
            {saving
              ? "Signing in…"
              : /^(?:\/play\/|\/daily\/|\/c\/|\/inbox\/position\/)/.test(next)
                ? "Play the position"
                : "Continue"}
          </Button>
          {needsName && !demo && (
            <div className="space-y-2">
              {cancelSignup ? (
                <>
                  <p className="sub">
                    Delete this unfinished SameMove account? Your Google account
                    will not be affected.
                  </p>
                  <Button
                    variant="secondary"
                    disabled={saving}
                    onClick={async () => {
                      setSaving(true);
                      setError("");
                      try {
                        await deleteProfile("DELETE");
                        router.replace("/");
                      } catch (e) {
                        setError(errorMessage(e));
                        setSaving(false);
                      }
                    }}
                  >
                    Delete unfinished account
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={saving}
                    onClick={() => setCancelSignup(false)}
                  >
                    Keep signing up
                  </Button>
                </>
              ) : (
                <button
                  type="button"
                  className="text-sm font-bold underline"
                  disabled={saving}
                  onClick={() => setCancelSignup(true)}
                >
                  Cancel sign-up
                </button>
              )}
              <Button
                variant="ghost"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  setError("");
                  try {
                    await signOut();
                    router.replace("/sign-in?next=" + encodeURIComponent(next));
                  } catch (e) {
                    setError(errorMessage(e));
                    setSaving(false);
                  }
                }}
              >
                Sign out / switch account
              </Button>
            </div>
          )}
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
    <Suspense fallback={<PageLoading />}>
      <Username />
    </Suspense>
  );
}
