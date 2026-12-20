/** Short-lived, tab-local send context; never carries a move or private game.
 * Preset destinations are hints, not permission to send. The picker and API
 * still validate current friendship/group membership and require confirmation.
 */
export const SHARE_INTENT_KEY = "samemove-share-target";
const ttl = 2 * 60 * 60 * 1000;
const validId = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(v);
export type SendIntent = {
  owner: string;
  expiresAt: number;
  reply: boolean;
  target?: {kind: "friend" | "circle"; id: string};
};
export function makeIntent(owner: string, query: {friend?: unknown; circle?: unknown; from?: unknown}, now = Date.now()): SendIntent | undefined {
  const target = validId(query.circle) ? {kind:"circle" as const,id:query.circle} :
    validId(query.friend) ? {kind:"friend" as const,id:query.friend} : undefined;
  const reply = query.from === "reply";
  return target || reply ? {owner, expiresAt:now+ttl, reply, target} : undefined;
}
export function parseIntent(value: string | null, owner: string, now = Date.now()): SendIntent | undefined {
  try {
    const v = JSON.parse(value || "null");
    if (!v || v.owner !== owner || typeof v.reply !== "boolean" || !Number.isFinite(v.expiresAt) || v.expiresAt <= now || v.expiresAt > now+ttl) return;
    if (v.target && (!validId(v.target.id) || !["friend","circle"].includes(v.target.kind))) return;
    if (!v.target && !v.reply) return;
    return v;
  } catch {return;}
}
export function storeIntent(intent?: SendIntent) {
  try {
    if (intent) sessionStorage.setItem(SHARE_INTENT_KEY, JSON.stringify(intent));
    else sessionStorage.removeItem(SHARE_INTENT_KEY);
  } catch {}
}
export function readIntent(owner: string) {
  try { return parseIntent(sessionStorage.getItem(SHARE_INTENT_KEY), owner); }
  catch { return undefined; }
}
export function consumeIntent(owner: string) {
  try {
    const intent = parseIntent(sessionStorage.getItem(SHARE_INTENT_KEY), owner);
    sessionStorage.removeItem(SHARE_INTENT_KEY);
    return intent;
  } catch {return;}
}

/** Keep the destination explicit on the alternate-import route and return. */
export function gamesHref(query: {friend?: unknown;circle?: unknown;from?: unknown}) {
  const params=new URLSearchParams();
  if(query.from==="reply")params.set("from","reply");
  if(validId(query.circle))params.set("circle",query.circle);
  else if(validId(query.friend))params.set("friend",query.friend);
  return "/games"+(params.size?"?"+params.toString():"");
}
