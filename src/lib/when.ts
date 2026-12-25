const DAY = 86_400_000;

const startOfDay = (at: number) => {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Compact relative time: "Just now", "5m ago", "2h ago", "Yesterday", "Mon", "Nov 12", "Nov 12, 2025". */
export function formatWhen(at?: number, now = Date.now()) {
  if (!at) return "";
  const diff = now - at;
  if (diff < 60_000) return "Just now";
  if (diff < 3_600_000) return Math.floor(diff / 60_000) + "m ago";
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY);
  if (days <= 0) return Math.floor(diff / 3_600_000) + "h ago";
  if (days === 1) return "Yesterday";
  const d = new Date(at);
  if (days < 7) return d.toLocaleDateString([], { weekday: "short" });
  return d.toLocaleDateString(
    [],
    new Date(now).getFullYear() === d.getFullYear()
      ? { month: "short", day: "numeric" }
      : { month: "short", day: "numeric", year: "numeric" },
  );
}

/** Spoken form for accessible labels: "2 hours ago", "yesterday", "on Nov 12". */
export function spokenWhen(at?: number, now = Date.now()) {
  const short = formatWhen(at, now);
  return short
    .replace(/^(\d+)m ago$/, (_, n) => n + (n === "1" ? " minute" : " minutes") + " ago")
    .replace(/^(\d+)h ago$/, (_, n) => n + (n === "1" ? " hour" : " hours") + " ago")
    .replace(/^Yesterday$/, "yesterday")
    .replace(/^Just now$/, "just now")
    .replace(/^([A-Z][a-z]{2}.*)$/, "on $1");
}

/** Chat list time: "3:42 PM" today, "Yesterday", then "Nov 12". */
export function chatStamp(at: number) {
  if (!at) return "";
  const d = new Date(at),
    today = new Date();
  if (d.toDateString() === today.toDateString())
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  return d.toDateString() === yesterday.toDateString()
    ? "Yesterday"
    : d.toLocaleDateString([], { month: "short", day: "numeric" });
}

/** Short date: "Nov 12", with the year only when it isn't this year. */
export function resultDate(at: number) {
  if (!at) return "";
  const date = new Date(at);
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() !== new Date().getFullYear()
      ? { year: "numeric" }
      : {}),
  });
}

/** List section heading: "Today", "Yesterday", "This week", then "November 2026". */
export function dateGroup(at?: number, now = Date.now()) {
  if (!at) return "Date unavailable";
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "This week";
  return new Date(at).toLocaleDateString([], { month: "long", year: "numeric" });
}


/** Sort by the provider's actual game timestamp, not the import or scan date.
 * Undated games belong after known dates; equal timestamps retain input order. */
export function newestGameFirst<T extends {finishedAt?: number | null}>(a:T,b:T) {
  return (b.finishedAt ?? 0) - (a.finishedAt ?? 0);
}

export function groupByGameDate<T extends {finishedAt?: number | null}>(items:readonly T[], now=Date.now()) {
  const groups = new Map<string,T[]>();
  for (const item of items) {
    const day=dateGroup(item.finishedAt ?? undefined,now);
    const group=groups.get(day);
    if(group)group.push(item);
    else groups.set(day,[item]);
  }
  return [...groups.entries()];
}
