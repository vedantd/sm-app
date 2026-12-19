export type Platform = "ios" | "android" | "desktop";
export type Browser = "safari" | "chrome" | "firefox" | "edge" | "other";
export type DeviceContext = {
  platform: Platform;
  /** "iPhone", "iPad", "Mac", "Android phone", "Windows PC"… */
  device: string;
  browser: Browser;
  /** [major, minor] for iPhone/iPad, otherwise undefined. */
  iosVersion?: [number, number];
  /** Opened from the Home Screen (iOS) or as an installed app. */
  standalone: boolean;
  /** Stable, human label sent with the subscription, e.g. "iPhone · Home Screen app". */
  label: string;
};
export type PushState =
  | "unsupported"
  | "ios-too-old"
  | "install"
  | "denied"
  | "default"
  | "granted";

const browserName: Record<Browser, string> = {
  safari: "Safari",
  chrome: "Chrome",
  firefox: "Firefox",
  edge: "Edge",
  other: "Browser",
};

/** Pure user-agent interpretation so every device can be unit-tested. */
export function describeDevice(input: {
  ua: string;
  platform?: string;
  maxTouchPoints?: number;
  standalone?: boolean;
}): DeviceContext {
  const { ua } = input;
  const iPad =
    /iPad/.test(ua) ||
    (input.platform === "MacIntel" && (input.maxTouchPoints ?? 0) > 1);
  const iPhone = /iPhone|iPod/.test(ua);
  const ios = iPad || iPhone;
  const android = !ios && /Android/.test(ua);
  const browser: Browser = /CriOS|EdgiOS|FxiOS/.test(ua)
    ? /CriOS/.test(ua) ? "chrome" : /EdgiOS/.test(ua) ? "edge" : "firefox"
    : /Edg\//.test(ua)
      ? "edge"
      : /Firefox\//.test(ua)
        ? "firefox"
        : /Chrome\/|Chromium\//.test(ua)
          ? "chrome"
          : /Safari\//.test(ua)
            ? "safari"
            : "other";
  let iosVersion: [number, number] | undefined;
  if (ios) {
    const os = ua.match(/OS (\d+)[_.](\d+)/) || ua.match(/Version\/(\d+)\.(\d+)/);
    if (os) iosVersion = [Number(os[1]), Number(os[2])];
  }
  const device = iPhone
    ? "iPhone"
    : iPad
      ? "iPad"
      : android
        ? /Mobile/.test(ua) ? "Android phone" : "Android tablet"
        : /CrOS/.test(ua)
          ? "Chromebook"
          : /Mac OS X|Macintosh/.test(ua)
            ? "Mac"
            : /Windows/.test(ua)
              ? "Windows PC"
              : /Linux/.test(ua)
                ? "Linux PC"
                : "Computer";
  const standalone = !!input.standalone;
  return {
    platform: ios ? "ios" : android ? "android" : "desktop",
    device,
    browser,
    iosVersion,
    standalone,
    label:
      device +
      " · " +
      (standalone ? "Home Screen app" : browserName[browser]),
  };
}

/** Web push on iPhone/iPad needs iOS 16.4+ and the Home Screen app. */
export function pushStateFor(
  ctx: DeviceContext,
  env: { capable: boolean; permission?: NotificationPermission },
): PushState {
  if (ctx.platform === "ios") {
    const [major, minor] = ctx.iosVersion ?? [99, 0];
    if (major < 16 || (major === 16 && minor < 4)) return "ios-too-old";
    if (!ctx.standalone) return "install";
  }
  if (!env.capable || !env.permission) return "unsupported";
  return env.permission;
}

/** How to un-block notifications where the browser will no longer ask. */
export function blockedHelp(ctx: DeviceContext) {
  if (ctx.platform === "ios")
    return `Open the ${ctx.device} Settings app, then Notifications, then SameMove, and turn on Allow Notifications.`;
  if (ctx.platform === "android")
    return "Open Android Settings, then Apps, then SameMove (or your browser), then Notifications, and allow them for this site.";
  if (ctx.browser === "safari")
    return "In Safari, open Settings, then Websites, then Notifications, and set SameMove to Allow.";
  return "Click the icon left of the address bar, open Site settings, and set Notifications to Allow. Then reload.";
}

/** Where "Add to Home Screen" lives in each iPhone/iPad browser. */
export function installSteps(ctx: DeviceContext) {
  switch (ctx.browser) {
    case "chrome":
      return "Tap Share (⬆︎) in the address bar, then Add to Home Screen.";
    case "edge":
      return "Tap the ⋯ menu, then Share, then Add to Home Screen.";
    case "firefox":
      return "Tap the ☰ menu, then Share, then Add to Home Screen.";
    default:
      return ctx.device === "iPad"
        ? "Tap Share (⬆︎) at the top, then Add to Home Screen."
        : "Tap Share (⬆︎) at the bottom, then Add to Home Screen.";
  }
}
