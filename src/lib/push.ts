import { v1Mode, v1Request } from "./api/compat";
import {
  describeDevice,
  pushStateFor,
  type DeviceContext,
  type PushState,
} from "./device";

export type { PushState } from "./device";

const PROMPT_KEY = "samemove-push-prompt";
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

export function deviceContext(): DeviceContext {
  if (typeof navigator === "undefined")
    return describeDevice({ ua: "" });
  return describeDevice({
    ua: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone:
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
  });
}

export function pushState(): PushState {
  if (typeof window === "undefined" || !v1Mode) return "unsupported";
  const capable =
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  return pushStateFor(deviceContext(), {
    capable,
    permission: capable ? Notification.permission : undefined,
  });
}

function keyBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Registered at app load so iOS has an active worker before the user taps "Turn on". */
export async function registerWorker() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) return existing;
  return navigator.serviceWorker.register("/sw.js", {
    scope: "/",
    updateViaCache: "none",
  });
}

async function readyRegistration() {
  await registerWorker();
  return navigator.serviceWorker.ready;
}

async function save(sub: PushSubscription) {
  const json = sub.toJSON();
  const ctx = deviceContext();
  await v1Request("/me/push-subscriptions", "POST", {
    endpoint: sub.endpoint,
    p256dh: json.keys?.p256dh,
    auth: json.keys?.auth,
    label: ctx.label,
    platform: ctx.platform,
  });
}

async function subscribe(key: string) {
  const reg = await readyRegistration();
  const current = await reg.pushManager.getSubscription();
  if (current) return current;
  return reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(key),
  });
}

async function currentSubscription() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/**
 * Must run directly from a tap: iOS only shows the permission sheet when
 * requestPermission is the first thing awaited inside the user gesture.
 */
export async function enablePush(key: string) {
  const state = pushState();
  if (state !== "default" && state !== "granted") return false;
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return false;
  const sub = await subscribe(key);
  await save(sub);
  void sendTest().catch(() => undefined);
  return true;
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  await v1Request("/me/push-subscriptions", "DELETE", {
    endpoint: sub.endpoint,
  }).catch(() => undefined);
  await sub.unsubscribe().catch(() => undefined);
}

export async function isSubscribed() {
  if (pushState() !== "granted") return false;
  return !!(await currentSubscription());
}

/** The endpoint of this browser's subscription, used to mark "this device". */
export async function thisEndpoint() {
  return (await currentSubscription())?.endpoint;
}

/** Matches the `tag` the server returns for each entry in pushDevices. */
export async function thisDeviceTag() {
  const endpoint = await thisEndpoint();
  if (!endpoint || !crypto?.subtle) return undefined;
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(endpoint),
  );
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16);
}

/** Sends "Notifications are on" to this device only. */
export async function sendTest() {
  const endpoint = await thisEndpoint();
  if (!endpoint) return false;
  const r = await v1Request<{ delivered: boolean }>(
    "/me/push-subscriptions/test",
    "POST",
    { endpoint },
  );
  return r.delivered;
}

export async function removeDevice(id: string) {
  await v1Request(
    "/me/push-subscriptions/" + encodeURIComponent(id),
    "DELETE",
  );
}

/**
 * Keeps this device's subscription attached to the signed-in account and
 * re-subscribes when the browser dropped it (iOS does after data clears).
 * Never prompts.
 */
export async function syncPush(key: string) {
  if (pushState() !== "granted") return;
  try {
    await save(await subscribe(key));
  } catch {}
}

/** Home Screen icon badge (iOS 16.4+ installed app, desktop installed PWAs). */
export function setBadge(count: number) {
  const nav = navigator as Navigator & {
    setAppBadge?: (n?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  if (!nav.setAppBadge || !deviceContext().standalone) return;
  void (count > 0 ? nav.setAppBadge(count) : nav.clearAppBadge?.())?.catch(
    () => undefined,
  );
}

type PromptMemo = { until: number; count: number };
function memo(): PromptMemo {
  try {
    return JSON.parse(localStorage.getItem(PROMPT_KEY) || "") as PromptMemo;
  } catch {
    return { until: 0, count: 0 };
  }
}
export function promptSnoozed() {
  const m = memo();
  return m.count >= 2 || Date.now() < m.until;
}
export function snoozePrompt() {
  const m = memo();
  try {
    localStorage.setItem(
      PROMPT_KEY,
      JSON.stringify({ until: Date.now() + SNOOZE_MS, count: m.count + 1 }),
    );
  } catch {}
}
