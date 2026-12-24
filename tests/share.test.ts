import { test } from "node:test";
import * as assert from "node:assert/strict";
import { externalUrl, inAppBrowser } from "../src/lib/in-app-browser";
import { isSource, shareTargets, shareText, withSource } from "../src/lib/share-links";
import { restoreMove } from "../src/lib/pending-move";

const UA = {
  instagramIOS:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0 (iPhone15,2; iOS 17_4; en_US)",
  instagramAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0 Mobile Safari/537.36 Instagram 330.0.0.0 Android",
  facebookIOS:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/460.0.0]",
  messenger: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/MessengerForiOS;FBAV/450.0]",
  tiktok:
    "Mozilla/5.0 (Linux; Android 13; SM-S911B; wv) AppleWebKit/537.36 Version/4.0 Chrome/120.0 Mobile Safari/537.36 trill_330 BytedanceWebview/d8a21c6",
  snapchat: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Snapchat/13.0.0.0",
  androidWebView: "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 Version/4.0 Chrome/124.0 Mobile Safari/537.36",
  iosWebView: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  safari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
  chromeIOS:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0 Mobile/15E148 Safari/604.1",
  chromeAndroid: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36",
  desktop: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
};

test("embedded app browsers are detected, real browsers are not", () => {
  assert.deepEqual(inAppBrowser(UA.instagramIOS), { app: "Instagram", os: "ios" });
  assert.deepEqual(inAppBrowser(UA.instagramAndroid), { app: "Instagram", os: "android" });
  assert.equal(inAppBrowser(UA.facebookIOS)?.app, "Facebook");
  assert.equal(inAppBrowser(UA.messenger)?.app, "Messenger");
  assert.equal(inAppBrowser(UA.tiktok)?.app, "TikTok");
  assert.equal(inAppBrowser(UA.snapchat)?.app, "Snapchat");
  assert.equal(inAppBrowser(UA.androidWebView)?.app, "this app");
  assert.equal(inAppBrowser(UA.iosWebView)?.app, "this app");
  for (const ua of [UA.safari, UA.chromeIOS, UA.chromeAndroid, UA.desktop]) assert.equal(inAppBrowser(ua), undefined);
});

test("escape links open Chrome on Android and Safari on iOS", () => {
  const url = "https://samemove.app/play/abc?move=e2e4";
  const android = externalUrl(url, "android")!;
  assert.match(android, /^intent:\/\/samemove\.app\/play\/abc\?move=e2e4#Intent;scheme=https;package=com\.android\.chrome;/);
  assert.ok(android.includes("S.browser_fallback_url=" + encodeURIComponent(url)));
  assert.equal(externalUrl(url, "ios"), "x-safari-" + url);
  assert.equal(externalUrl(url, "other"), undefined);
});

test("share links carry their channel and personalised text", () => {
  const link = "https://samemove.app/c/abc";
  assert.equal(withSource(link, "wa"), link + "?s=wa");
  assert.equal(withSource(link + "?x=1", "x"), link + "?x=1&s=x");
  assert.equal(shareText("ana", "What would you play?"), "@ana sent you a chess position. What would you play?");
  assert.equal(shareText("ana", "Find the  win."), "@ana sent you a chess position. Find the win. What would you play?");
  const t = shareTargets("Hi", link, true);
  assert.ok(t.wa.startsWith("https://wa.me/?text=") && t.wa.includes(encodeURIComponent(link + "?s=wa")));
  assert.ok(t.x.includes("&url=" + encodeURIComponent(link + "?s=x")));
  assert.ok(t.sms.startsWith("sms:&body="));
  assert.ok(shareTargets("Hi", link, false).sms.startsWith("sms:?body="));
  assert.ok(isSource("story") && !isSource("bogus") && !isSource("toString"));
});

test("a move picked before sign-in is restored only if legal", () => {
  const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const m = restoreMove(start, "e2e4")!;
  assert.equal(m.san, "e4");
  assert.equal(m.from, "e2");
  assert.match(m.fen, /4P3/);
  assert.equal(restoreMove(start, "e2e5"), undefined);
  assert.equal(restoreMove(start, "zz"), undefined);
  assert.equal(restoreMove(start, null), undefined);
  const promo = restoreMove("8/P7/8/8/8/8/8/k6K w - - 0 1", "a7a8n")!;
  assert.equal(promo.uci, "a7a8n");
});

import { destination, projectionEndpoint } from "../src/lib/navigation";
import { publicProfileHref, positionHref, type PublicPosition } from "../src/lib/public-social";

test("public profile and discover return paths are allowlisted, not arbitrary redirects", () => {
  assert.equal(destination("/u/vedant_123"), "/u/vedant_123");
  assert.equal(destination("/discover"), "/discover");
  assert.equal(destination("/u/../profile"), "/inbox");
  assert.equal(publicProfileHref("vedant_123"), "/u/vedant_123");
  const position: PublicPosition = { id: "challenge-1", token: "share-1", creator: "vedant", question: "What would you play?", fen: "", sideToMove: "w", moveNumber: 1, publishedAt: 0, plays: 1, played: false, own: false };
  assert.equal(positionHref(position), "/c/share-1?s=disc");
  assert.equal(positionHref({ ...position, played: true }), "/c/share-1?s=disc");
  assert.ok(isSource("disc"));
  assert.equal(positionHref({ ...position, own: true }), "/responses/challenge-1");
});

test("recommended position survives sign-in on the scoped picker route",()=>{
  assert.equal(destination("/create/moment/abc?ply=6"),"/create/moment/abc?ply=6");
  assert.equal(destination("/create/moment/abc?ply=9999"),"/create/moment/abc");
  assert.equal(destination("/inbox?ply=6"),"/inbox");
});


test("send-back intent is short lived, account scoped and preserves alternate imports", async () => {
  const {makeIntent,parseIntent,gamesHref}=await import("../src/lib/share-intent");
  const now=123456;
  const intent=makeIntent("alice",{from:"reply",friend:"bobby"},now);
  assert.deepEqual(intent?.target,{kind:"friend",id:"bobby"});
  assert.ok(parseIntent(JSON.stringify(intent),"alice",now+1000));
  assert.equal(parseIntent(JSON.stringify(intent),"bob",now),undefined);
  assert.equal(parseIntent(JSON.stringify(intent),"alice",now+7200001),undefined);
  assert.equal(parseIntent("friend:bobby","alice",now),undefined);
  assert.equal(makeIntent("alice",{},now),undefined);
  assert.deepEqual(makeIntent("alice",{from:"reply"},now)?.target,undefined);
  assert.equal(gamesHref({from:"reply",circle:"group-id"}),"/games?from=reply&circle=group-id");
  assert.equal(gamesHref({from:"reply",friend:"//evil.test"}),"/games?from=reply");
});

test("private invitation and old-position reshare bootstrap the exact token",()=>{
  assert.equal(projectionEndpoint("/inbox/position/abc"),"/api/social?token=abc");
  assert.equal(projectionEndpoint("/responses/abc/share"),"/api/social?token=abc");
  assert.equal(projectionEndpoint("/responses/abc"),"/api/social?token=abc");
  assert.equal(projectionEndpoint("/responses"),"/api/social?");
  assert.equal(destination("/inbox/position/abc"),"/inbox/position/abc");
  assert.equal(destination("/responses/abc/share"),"/responses/abc/share");
  assert.equal(destination("/inbox/position/abc/evil"),"/inbox");
});

test("highlight deep links survive sign-in without accepting unrelated query parameters",()=>{
  assert.equal(destination("/create/moment/abc?ply=30&highlight=1"),"/create/moment/abc?ply=30&highlight=1");
  assert.equal(destination("/create/moment/abc?ply=30&highlight=2"),"/create/moment/abc?ply=30");
  assert.equal(destination("/home?highlight=1"),"/home");
  assert.equal(destination("/games?filter=highlights"),"/games?filter=highlights");
});
