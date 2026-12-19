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

/** List section heading: "Today", "Yesterday", "This week", then "November 2026". */
export function dateGroup(at?: number, now = Date.now()) {
  if (!at) return "Earlier imports";
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "This week";
  return new Date(at).toLocaleDateString([], { month: "long", year: "numeric" });
}
