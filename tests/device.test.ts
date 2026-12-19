import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
  describeDevice,
  installSteps,
  pushStateFor,
} from "../src/lib/device";

const UA = {
  iphoneSafari17:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1",
  iphoneSafari15:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1",
  iphone164:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 16_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.4 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1",
  iphoneFirefox:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/121.0 Mobile/15E148 Safari/605.1.15",
  ipadDesktopMode:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
  macChrome:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  windowsFirefox:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0",
  windowsEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.2210.91",
};

const granted = { capable: true, permission: "granted" as const };
const fresh = { capable: true, permission: "default" as const };

test("iPhone Safari tab must be installed before push", () => {
  const ctx = describeDevice({ ua: UA.iphoneSafari17 });
  assert.equal(ctx.platform, "ios");
  assert.equal(ctx.device, "iPhone");
  assert.equal(ctx.browser, "safari");
  assert.deepEqual(ctx.iosVersion, [17, 2]);
  assert.equal(ctx.label, "iPhone · Safari");
  // Safari tabs have no PushManager; still "install", never "unsupported".
  assert.equal(pushStateFor(ctx, { capable: false }), "install");
  assert.match(installSteps(ctx), /at the bottom/);
});

test("iPhone Home Screen app can turn push on", () => {
  const ctx = describeDevice({ ua: UA.iphoneSafari17, standalone: true });
  assert.equal(ctx.label, "iPhone · Home Screen app");
  assert.equal(pushStateFor(ctx, fresh), "default");
  assert.equal(pushStateFor(ctx, granted), "granted");
  assert.equal(pushStateFor(ctx, { capable: true, permission: "denied" }), "denied");
});

test("iOS before 16.4 cannot get web push at all", () => {
  const old = describeDevice({ ua: UA.iphoneSafari15, standalone: true });
  assert.deepEqual(old.iosVersion, [15, 7]);
  assert.equal(pushStateFor(old, fresh), "ios-too-old");
  assert.equal(pushStateFor(describeDevice({ ua: UA.iphone164 }), fresh), "install");
});

test("Chrome and Firefox on iPhone get their own install steps", () => {
  const chrome = describeDevice({ ua: UA.iphoneChrome });
  assert.equal(chrome.browser, "chrome");
  assert.equal(chrome.label, "iPhone · Chrome");
  assert.equal(pushStateFor(chrome, { capable: false }), "install");
  assert.match(installSteps(chrome), /address bar/);
  const firefox = describeDevice({ ua: UA.iphoneFirefox });
  assert.equal(firefox.browser, "firefox");
  assert.match(installSteps(firefox), /menu/);
});

test("iPad in desktop mode is still treated as iOS", () => {
  const ctx = describeDevice({
    ua: UA.ipadDesktopMode,
    platform: "MacIntel",
    maxTouchPoints: 5,
  });
  assert.equal(ctx.platform, "ios");
  assert.equal(ctx.device, "iPad");
  assert.deepEqual(ctx.iosVersion, [17, 2]);
  assert.equal(pushStateFor(ctx, fresh), "install");
  assert.match(installSteps(ctx), /at the top/);
});

test("Mac Safari is a desktop browser that can push directly", () => {
  const ctx = describeDevice({
    ua: UA.ipadDesktopMode,
    platform: "MacIntel",
    maxTouchPoints: 0,
  });
  assert.equal(ctx.platform, "desktop");
  assert.equal(ctx.label, "Mac · Safari");
  assert.equal(pushStateFor(ctx, fresh), "default");
});

test("Android and desktop browsers", () => {
  const android = describeDevice({ ua: UA.androidChrome });
  assert.equal(android.platform, "android");
  assert.equal(android.label, "Android phone · Chrome");
  assert.equal(pushStateFor(android, fresh), "default");
  assert.equal(describeDevice({ ua: UA.macChrome }).label, "Mac · Chrome");
  assert.equal(describeDevice({ ua: UA.windowsFirefox }).label, "Windows PC · Firefox");
  assert.equal(describeDevice({ ua: UA.windowsEdge }).label, "Windows PC · Edge");
  assert.equal(
    pushStateFor(describeDevice({ ua: UA.windowsFirefox }), { capable: false }),
    "unsupported",
  );
});

test("labels fit the server's allowed characters", () => {
  for (const ua of Object.values(UA))
    for (const standalone of [false, true])
      assert.match(
        describeDevice({ ua, standalone }).label,
        /^[\w .·()+\-]{1,60}$/,
      );
});
