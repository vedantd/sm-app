export type InApp = { app: string; os: "ios" | "android" | "other" };

const APPS: [RegExp, string][] = [
  [/Instagram/i, "Instagram"],
  [/FBAN\/Messenger|MessengerForiOS|Orca-Android/i, "Messenger"],
  [/FBAN|FBAV|FB_IAB|FBIOS/i, "Facebook"],
  [/BytedanceWebview|musical_ly|TikTok/i, "TikTok"],
  [/Snapchat/i, "Snapchat"],
  [/LinkedInApp/i, "LinkedIn"],
  [/Twitter/i, "X"],
  [/\bLine\//, "LINE"],
  [/MicroMessenger/i, "WeChat"],
  [/GSA\//, "the Google app"],
];

/**
 * Embedded browsers where Google refuses OAuth (disallowed_useragent). Safari View Controller and
 * Chrome Custom Tabs, used by WhatsApp, Telegram and iMessage, are real browsers and not matched.
 */
export function inAppBrowser(ua: string): InApp | undefined {
  const os = /iPhone|iPad|iPod/.test(ua) ? "ios" : /Android/.test(ua) ? "android" : "other";
  const named = APPS.find(([re]) => re.test(ua))?.[1];
  if (named) return { app: named, os };
  if (os === "android" && /; wv\)/.test(ua)) return { app: "this app", os };
  if (os === "ios" && /AppleWebKit/.test(ua) && !/Safari\//.test(ua)) return { app: "this app", os };
  return undefined;
}

/** A link that leaves the embedded browser: Chrome on Android (falling back to the web), Safari on iOS 17+. */
export function externalUrl(url: string, os: InApp["os"]): string | undefined {
  const u = new URL(url);
  if (os === "android")
    return (
      `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(":", "")};` +
      `package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`
    );
  if (os === "ios") return "x-safari-" + url;
  return undefined;
}
