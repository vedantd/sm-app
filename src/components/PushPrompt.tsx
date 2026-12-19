"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/lib/store";
import {
  deviceContext,
  enablePush,
  isSubscribed,
  promptSnoozed,
  pushState,
  snoozePrompt,
  type PushState,
} from "@/lib/push";
import { blockedHelp, installSteps, type DeviceContext } from "@/lib/device";

const copy = {
  inbox: "Get a ping when a friend sends you a position or answers yours.",
  games: "Know when friends play your positions.",
  sent: "Get pinged when they lock in their move.",
} as const;

function Card({
  icon,
  title,
  children,
  actions,
}: {
  icon: string;
  title: string;
  children: React.ReactNode;
  actions: React.ReactNode;
}) {
  return (
    <aside className="push-card" aria-label="Notifications">
      <span className="push-card-icon" aria-hidden>
        {icon}
      </span>
      <div className="push-card-body">
        <strong>{title}</strong>
        {children}
        <div className="push-card-actions">{actions}</div>
      </div>
    </aside>
  );
}

/**
 * Opt-in card for web push on *this* device. Other devices being on never
 * hides it; it shows until enabled here, snoozed twice, or blocked.
 */
export function PushPrompt({ context }: { context: keyof typeof copy }) {
  const { pushKey, user, pushDevices = [], refresh } = useApp();
  const [state, setState] = useState<PushState | "subscribed" | "enabled" | null>(null);
  const [ctx, setCtx] = useState<DeviceContext | null>(null);
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let live = true;
    setCtx(deviceContext());
    const s = pushState();
    if (s === "granted")
      void isSubscribed().then((on) => live && setState(on ? "subscribed" : s));
    else setState(s);
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (state !== "enabled") return;
    const t = setTimeout(() => setHidden(true), 6000);
    return () => clearTimeout(t);
  }, [state]);
  if (!pushKey || !user || !ctx || hidden || !state) return null;
  if (state === "subscribed" || state === "unsupported" || state === "ios-too-old")
    return null;
  if ((context !== "sent" || state === "denied" || state === "install") && promptSnoozed())
    return null;
  const later = (
    <button
      className="btn btn-ghost btn-sm"
      onClick={() => {
        snoozePrompt();
        setHidden(true);
      }}
    >
      {state === "default" || state === "granted" ? "Not now" : "Got it"}
    </button>
  );
  const elsewhere = pushDevices.map((d) => d.label);
  if (state === "enabled")
    return (
      <Card icon="✅" title={"Notifications are on for this " + ctx.device} actions={null}>
        <p>We just sent a test notification. Other devices are set up separately.</p>
      </Card>
    );
  if (state === "install") {
    const appOn = pushDevices.some(
      (d) => d.platform === "ios" && d.label === ctx.device + " · Home Screen app",
    );
    if (appOn)
      return (
        <Card icon="📲" title={"You’re set on your " + ctx.device + " app"} actions={later}>
          <p>
            Notifications are on in the SameMove Home Screen app. Open SameMove
            from your Home Screen to get them.
          </p>
        </Card>
      );
    return (
      <Card icon="🔔" title={"Get move alerts on your " + ctx.device} actions={later}>
        <p>
          {ctx.device}s only allow notifications from apps on the Home Screen.{" "}
          {installSteps(ctx)} Then open SameMove from the new icon and sign in
          once more (the Home Screen app keeps its own sign-in).
        </p>
      </Card>
    );
  }
  if (state === "denied")
    return (
      <Card icon="🔕" title={"Notifications are blocked on this " + ctx.device} actions={later}>
        <p>{blockedHelp(ctx)}</p>
      </Card>
    );
  return (
    <Card
      icon="🔔"
      title={"Turn on notifications for this " + ctx.device}
      actions={
        <>
          <button
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const on = await enablePush(pushKey);
                setState(on ? "enabled" : pushState());
                if (on) await refresh();
              } catch {
                setState(pushState());
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Turning on…" : "Turn on"}
          </button>
          {later}
        </>
      }
    >
      <p>{copy[context]}</p>
      {elsewhere.length > 0 && (
        <p className="push-card-note">
          Already on for {elsewhere.slice(0, 2).join(", ")}
          {elsewhere.length > 2 ? " and " + (elsewhere.length - 2) + " more" : ""}.
          Each device is set up separately.
        </p>
      )}
    </Card>
  );
}
