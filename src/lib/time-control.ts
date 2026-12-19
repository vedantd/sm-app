export type TimeCategory = "bullet" | "blitz" | "rapid" | "classical" | "daily";

export const categoryName: Record<TimeCategory, string> = {
  bullet: "Bullet",
  blitz: "Blitz",
  rapid: "Rapid",
  classical: "Classical",
  daily: "Daily",
};

/** Lichess-style speed from estimated duration: base + 40 × increment, in seconds. */
export function classify(base: number, increment = 0): TimeCategory {
  const estimate = base + 40 * increment;
  if (estimate < 180) return "bullet";
  if (estimate < 480) return "blitz";
  if (estimate < 1500) return "rapid";
  return "classical";
}

const minutes = (seconds: number) =>
  seconds < 60 ? seconds + "s" : String(Math.round((seconds / 60) * 10) / 10);

/**
 * Parses a PGN TimeControl header: "180+2", "600", Chess.com daily "1/86400",
 * or Lichess correspondence "-". Unknown values have no category.
 */
export function parseTimeControl(raw?: string | null): {
  category?: TimeCategory;
  label: string;
} {
  const value = (raw || "").trim();
  if (value === "-") return { category: "daily", label: "Daily" };
  const daily = value.match(/^1\/(\d+)$/);
  if (daily) {
    const days = Math.max(1, Math.round(Number(daily[1]) / 86400));
    return { category: "daily", label: days + (days === 1 ? " day" : " days") };
  }
  const live = value.match(/^(\d+)(?:\+(\d+))?$/);
  if (!live) return { label: "Standard" };
  const base = Number(live[1]),
    increment = Number(live[2] || 0);
  return {
    category: classify(base, increment),
    label: increment
      ? minutes(base) + "+" + increment
      : base < 60
        ? base + " sec"
        : minutes(base) + " min",
  };
}
