import { v1Mode, v1Request } from "./api/compat";

export type PushState =
  | "unsupported"
  | "install"
  | "denied"
  | "default"
  | "granted";

const PROMPT_KEY = "samemove-push-prompt";
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

export const isIOS = () =>
  typeof navigator !== "undefined" &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

export const isStandalone = () =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

export function pushState(): PushState {
  if (typeof window === "undefined" || !v1Mode) return "unsupported";
  const capable =
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  // iOS only exposes web push to sites added to the Home Screen.
  if (isIOS() && !isStandalone()) return "install";
  if (!capable) return "unsupported";
  return Notification.permission as PushState;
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

async function registration() {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) return existing;
  await navigator.serviceWorker.register("/sw.js", {
    scope: "/",
    updateViaCache: "none",
  });
  return navigator.serviceWorker.ready;
}

async function save(sub: PushSubscription) {
  const json = sub.toJSON();
  await v1Request("/me/push-subscriptions", "POST", {
    endpoint: sub.endpoint,
    p256dh: json.keys?.p256dh,
    auth: json.keys?.auth,
  });
}

async function subscribe(key: string) {
  const reg = await registration();
  const current = await reg.pushManager.getSubscription();
  if (current) return current;
  return reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(key),
  });
}

/** Must run inside a user gesture: it may show the browser permission prompt. */
export async function enablePush(key: string) {
  if (pushState() === "install" || pushState() === "unsupported") return false;
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return false;
  await save(await subscribe(key));
  return true;
}

export async function disablePush() {
  if (!("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await v1Request("/me/push-subscriptions", "DELETE", {
    endpoint: sub.endpoint,
  }).catch(() => undefined);
  await sub.unsubscribe().catch(() => undefined);
}

export async function isSubscribed() {
  if (pushState() !== "granted") return false;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return !!(await reg?.pushManager.getSubscription());
}

/** Keeps this device's subscription attached to the signed-in account. Never prompts. */
export async function syncPush(key: string) {
  if (pushState() !== "granted") return;
  try {
    await save(await subscribe(key));
  } catch {}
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
