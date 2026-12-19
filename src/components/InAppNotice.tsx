"use client";
import { useState, useSyncExternalStore } from "react";
import { externalUrl, inAppBrowser } from "@/lib/in-app-browser";

const noop = () => () => {};

/** The embedded browser this page is open in, if any. Empty on the server so hydration matches. */
export function useInApp() {
  const ua = useSyncExternalStore(
    noop,
    () => navigator.userAgent,
    () => "",
  );
  return ua ? inAppBrowser(ua) : undefined;
}

/**
 * Google blocks sign-in inside Instagram, TikTok, Facebook and similar apps. Offer a way out to the
 * real browser; `url` is where the browser should land (defaults to this page).
 */
export function InAppNotice({ url, compact = false }: { url?: string; compact?: boolean }) {
  const inApp = useInApp();
  const [copied, setCopied] = useState(false);
  if (!inApp) return null;
  const target = url ?? location.href;
  const out = externalUrl(target, inApp.os);
  const browser = inApp.os === "android" ? "Chrome" : inApp.os === "ios" ? "Safari" : "your browser";
  return (
    <div className={compact ? "in-app-notice is-compact" : "in-app-notice"} role="note">
      <p className="font-extrabold">
        {compact ? `Opened in ${inApp.app}?` : `Google sign-in doesn't work inside ${inApp.app}.`}
      </p>
      <p className="text-sm">
        {compact
          ? `You can pick your move here. To sign in, open this page in ${browser}.`
          : `Open this page in ${browser} to sign in. Your move comes with you.`}
      </p>
      <div className="flex flex-wrap gap-2">
        {out && (
          <a className="chip chip-dark" href={out}>
            Open in {browser}
          </a>
        )}
        <button
          type="button"
          className="chip"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(target);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? "Link copied" : "Copy link"}
        </button>
      </div>
      {!compact && (
        <p className="text-xs text-ink/70">
          {inApp.os === "ios"
            ? "If nothing happens, tap ••• or the share icon, then Open in Safari (or paste the link)."
            : "If nothing happens, tap ⋮ and choose Open in browser (or paste the link)."}
        </p>
      )}
    </div>
  );
}
