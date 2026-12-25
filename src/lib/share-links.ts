/** Where a public link was shared from; recorded on open so the sender sees which channel works. */
export const SOURCES = {
  native: "Share sheet",
  copy: "Copied link",
  wa: "WhatsApp",
  x: "X",
  tg: "Telegram",
  sms: "Messages",
  mail: "Email",
  story: "Story image",
  disc: "Public pages",
} as const;
export type Source = keyof typeof SOURCES;

export const isSource = (s: unknown): s is Source =>
  typeof s === "string" && Object.prototype.hasOwnProperty.call(SOURCES, s);

export function withSource(url: string, source: Source) {
  return url + (url.includes("?") ? "&" : "?") + "s=" + source;
}

export function shareText(creator: string | undefined, question: string) {
  const q = question.trim().replace(/\s+/g, " ");
  const ask = /what would you play\??$/i.test(q) ? q : `${q} What would you play?`;
  return creator ? `@${creator} sent you a chess position. ${ask}` : ask;
}

/** Deep links for apps without a Web Share target. `ios` picks the sms: body separator iOS expects. */
export function shareTargets(text: string, link: string, ios: boolean) {
  const e = encodeURIComponent;
  return {
    wa: "https://wa.me/?text=" + e(text + " " + withSource(link, "wa")),
    x: "https://x.com/intent/post?text=" + e(text) + "&url=" + e(withSource(link, "x")),
    tg: "https://t.me/share/url?url=" + e(withSource(link, "tg")) + "&text=" + e(text),
    sms: "sms:" + (ios ? "&" : "?") + "body=" + e(text + " " + withSource(link, "sms")),
    mail:
      "mailto:?subject=" + e("Your move on SameMove") + "&body=" + e(text + "\n\n" + withSource(link, "mail")),
  } satisfies Partial<Record<Source, string>>;
}

export const isIOS = (ua: string) => /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && /Mobile/.test(ua));
