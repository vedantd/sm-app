"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/lib/store";
import {
  enablePush,
  isSubscribed,
  promptSnoozed,
  pushState,
  snoozePrompt,
  type PushState,
} from "@/lib/push";

const copy = {
  inbox: {
    title: "Never miss your move",
    body: "Get a ping when a friend sends you a position or answers yours.",
  },
  games: {
    title: "New: move alerts",
    body: "Turn on notifications to hear the moment friends play your positions.",
  },
  sent: {
    title: "Get pinged when they answer",
    body: "Turn on notifications to hear the moment they lock in their move.",
  },
} as const;

/** Opt-in card for web push. Shows once per device until enabled, snoozed twice, or blocked. */
export function PushPrompt({ context }: { context: keyof typeof copy }) {
  const { pushKey, user } = useApp();
  const [state, setState] = useState<PushState | "subscribed" | null>(null);
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let live = true;
    const s = pushState();
    if (s === "granted")
      void isSubscribed().then((on) => live && setState(on ? "subscribed" : s));
    else setState(s);
    return () => {
      live = false;
    };
  }, []);
  if (
    !pushKey ||
    !user ||
    hidden ||
    (state !== "default" &&
      state !== "install" &&
      state !== "granted" &&
      state !== "denied") ||
    ((context !== "sent" || state === "denied") && promptSnoozed())
  )
    return null;
  const later = () => {
    snoozePrompt();
    setHidden(true);
  };
  if (state === "denied")
    return (
      <aside className="push-card" aria-label="Notifications">
        <span className="push-card-icon" aria-hidden>
          🔕
        </span>
        <div className="push-card-body">
          <strong>Notifications are blocked</strong>
          <p>
            To hear when friends play, allow notifications for SameMove in your
            browser’s site settings (on iPhone: Settings → Notifications →
            SameMove).
          </p>
          <div className="push-card-actions">
            <button className="push-card-later" onClick={later}>
              Got it
            </button>
          </div>
        </div>
      </aside>
    );
  if (state === "install")
    return (
      <aside className="push-card" aria-label="Notifications">
        <span className="push-card-icon" aria-hidden>
          🔔
        </span>
        <div className="push-card-body">
          <strong>Get move alerts on your iPhone</strong>
          <p>
            Tap <b>Share</b> <span aria-hidden>⬆︎</span> then{" "}
            <b>Add to Home Screen</b>. Open SameMove from there to turn on
            notifications.
          </p>
          <div className="push-card-actions">
            <button className="push-card-later" onClick={later}>
              Got it
            </button>
          </div>
        </div>
      </aside>
    );
  return (
    <aside className="push-card" aria-label="Notifications">
      <span className="push-card-icon" aria-hidden>
        🔔
      </span>
      <div className="push-card-body">
        <strong>{copy[context].title}</strong>
        <p>{copy[context].body}</p>
        <div className="push-card-actions">
          <button
            className="push-card-on"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const on = await enablePush(pushKey);
                setState(on ? "subscribed" : pushState());
              } catch {
                setState(pushState());
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Turning on…" : "Turn on"}
          </button>
          <button className="push-card-later" onClick={later}>
            Not now
          </button>
        </div>
      </div>
    </aside>
  );
}
