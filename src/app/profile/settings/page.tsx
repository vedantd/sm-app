"use client";
import { useEffect, useState } from "react";
import {
  deviceContext,
  disablePush,
  enablePush,
  isSubscribed,
  pushState,
  removeDevice,
  sendTest,
  thisDeviceTag,
  type PushState,
} from "@/lib/push";
import { blockedHelp, installSteps, type DeviceContext } from "@/lib/device";
import { spokenWhen } from "@/lib/when";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Flow, message } from "@/components/Flow";
import { Button } from "@/components/Button";
import { v1Mode } from "@/lib/api/compat";
import { useApp } from "@/lib/store";
import { Status, useSocialAction } from "@/components/social/Controls";

const labels = {
  invites: "Invitations and requests",
  activity: "Moves on your positions",
  discussions: "Discussion and reactions",
} as const;

const deviceIcon = { ios: "📱", android: "📱", desktop: "💻" } as const;

function PushSetting() {
  const { pushKey, pushDevices = [], refresh } = useApp();
  const [state, setState] = useState<PushState | null>(null),
    [ctx, setCtx] = useState<DeviceContext | null>(null),
    [tag, setTag] = useState<string>(),
    [on, setOn] = useState(false),
    [busy, setBusy] = useState(false),
    [note, setNote] = useState("");
  const sync = async () => {
    setState(pushState());
    const subscribed = await isSubscribed();
    setOn(subscribed);
    setTag(subscribed ? await thisDeviceTag() : undefined);
  };
  useEffect(() => {
    setCtx(deviceContext());
    void sync();
  }, []);
  if (!state || !ctx) return null;
  const name = ctx.device;
  const hint = !pushKey
    ? "Push notifications aren’t available right now."
    : state === "ios-too-old"
      ? `Notifications need iOS 16.4 or later. Update this ${name} in Settings, then General, then Software Update.`
      : state === "install"
        ? `${installSteps(ctx)} Then open SameMove from the new icon, sign in, and turn this on there.`
        : state === "unsupported"
          ? "This browser doesn’t support push notifications."
          : state === "denied"
            ? blockedHelp(ctx)
            : on
              ? `On for this ${name}.`
              : `Get notified on this ${name} when friends send or play positions.`;
  const others = pushDevices.filter((d) => !tag || d.tag !== tag);
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setNote("");
    try {
      await task();
    } catch (e) {
      setNote(message(e));
    } finally {
      await sync();
      await refresh();
      setBusy(false);
    }
  };
  return (
    <>
      <label className="account-row">
        <div>
          <strong>Push on this device</strong>
          <small>
            {ctx.label}. {hint}
          </small>
        </div>
        <input
          className="account-toggle"
          type="checkbox"
          role="switch"
          aria-label={"Push notifications on this " + name}
          checked={on}
          disabled={
            busy ||
            !pushKey ||
            state === "install" ||
            state === "ios-too-old" ||
            state === "unsupported" ||
            (state === "denied" && !on)
          }
          onChange={(e) => {
            const want = e.target.checked;
            if (want && pushKey) {
              // requestPermission must be the first await inside the tap on iOS.
              const enabling = enablePush(pushKey);
              void run(async () => {
                if (await enabling)
                  setNote(`On for this ${name}. We sent a test notification.`);
              });
            } else void run(disablePush);
          }}
        />
      </label>
      {on && (
        <div className="account-row">
          <div>
            <strong>Test notification</strong>
            <small>{note || `Send a ping to this ${name} only.`}</small>
          </div>
          <button
            className="chip"
            disabled={busy}
            onClick={() =>
              void run(async () =>
                setNote(
                  (await sendTest())
                    ? "Sent. It should arrive in a few seconds."
                    : "Couldn’t reach this device. Turn push off and on again.",
                ),
              )
            }
          >
            Send test
          </button>
        </div>
      )}
      {!on && note && (
        <div className="account-row">
          <small>{note}</small>
        </div>
      )}
      {(on || others.length > 0) && (
        <div className="account-row push-devices">
          <div className="w-full">
            <strong>Devices with notifications</strong>
            {!others.length && (
              <small>Only this {name}. Turn it on on your other devices too.</small>
            )}
          </div>
          {pushDevices.map((d) => {
            const mine = !!tag && d.tag === tag;
            return (
              <div className="push-device mt-2.5 w-full" key={d.id}>
                <span className="push-device-icon" aria-hidden>
                  {deviceIcon[d.platform] ?? "💻"}
                </span>
                <div className="min-w-0 flex-1">
                  <strong className="text-[13.5px]">
                    {d.label}
                    {mine && <span className="pill pill-info ml-1.5">This device</span>}
                  </strong>
                  <small>
                    {d.lastSuccessAt
                      ? "Last notified " + spokenWhen(d.lastSuccessAt)
                      : "Added " + spokenWhen(d.createdAt ?? undefined)}
                  </small>
                </div>
                {!mine && (
                  <button
                    className="chip"
                    disabled={busy}
                    aria-label={"Remove " + d.label}
                    onClick={() => void run(() => removeDevice(d.id))}
                  >
                    Remove
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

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
        Settings<em>.</em>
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
            {!demo && <span className="pill pill-success">Connected</span>}
          </div>
        </div>
      </section>
      <section className="account-section">
        <h2>Notifications</h2>
        <div className="account-list">
          {v1Mode && <PushSetting />}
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
        <p className="sub">Applies to Activity and push notifications.</p>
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
          <p className="sub">Unblocking doesn’t restore the friendship.</p>
        )}
      </section>
      {!v1Mode && <section className="account-section">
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
                Clear imported games and your unfinished draft? Positions you sent stay on SameMove.
              </p>
              <Button
                onClick={async () => {
                  try{await clearWorkspace();setConfirm(null);setLocalNotice("Games and draft cleared.");}catch(e){setLocalNotice(message(e));}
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
      </section>}
      <section className="account-section">
        <h2>Sessions</h2>
        <div className="account-list">
          <button
            className="account-row"
            disabled={busy}
            onClick={async () => {
              if (!v1Mode && (games.length || draft)) {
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
                Signing out clears imported games and your unfinished draft in
                this tab. Positions you sent stay on SameMove.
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
                Sign out on every device, including this one?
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
