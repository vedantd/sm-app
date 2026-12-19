import type { TimeCategory } from "@/lib/time-control";

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

/** Speed glyphs in the app's ink-outline sticker style. */
export function TimeControlIcon({
  category,
  size = 22,
}: {
  category?: TimeCategory;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden
      focusable="false"
    >
      {category === "bullet" && (
        <g {...stroke}>
          <path d="M4 9h9.5c3.5 0 6.5 1.4 6.5 3s-3 3-6.5 3H4z" fill="currentColor" fillOpacity=".12" />
          <path d="M8 9v6M4 9v6" />
          <path d="M1.5 12H3" />
        </g>
      )}
      {category === "blitz" && (
        <path
          {...stroke}
          d="M13.5 2.5 5 13.5h6l-1 8 8.5-11h-6z"
          fill="currentColor"
          fillOpacity=".18"
        />
      )}
      {category === "rapid" && (
        <g {...stroke}>
          <circle cx="12" cy="13.5" r="7.5" fill="currentColor" fillOpacity=".12" />
          <path d="M10 2.5h4M12 2.5V6M12 13.5l3-3M18.5 6.5l1.3-1.3" />
        </g>
      )}
      {category === "classical" && (
        <g {...stroke}>
          <path d="M6 2.5h12M6 21.5h12" />
          <path
            d="M7.5 2.5c0 4.5 4.5 6 4.5 9.5s-4.5 5-4.5 9.5h9c0-4.5-4.5-6-4.5-9.5s4.5-5 4.5-9.5"
            fill="currentColor"
            fillOpacity=".12"
          />
        </g>
      )}
      {category === "daily" && (
        <g {...stroke}>
          <circle cx="12" cy="12" r="4.5" fill="currentColor" fillOpacity=".18" />
          <path d="M12 1.8v2.4M12 19.8v2.4M1.8 12h2.4M19.8 12h2.4M4.8 4.8l1.7 1.7M17.5 17.5l1.7 1.7M4.8 19.2l1.7-1.7M17.5 6.5l1.7-1.7" />
        </g>
      )}
      {!category && (
        <g {...stroke}>
          <path d="M7 21h10M8.5 21c0-3 1-5 2.5-7-2 .5-3.5 0-4-1.5L11 7l.5-3.5c2.5.5 6 3.5 6 9 0 3.5-1 6-1 8.5" fill="currentColor" fillOpacity=".12" />
          <circle cx="12.8" cy="8.5" r=".6" fill="currentColor" />
        </g>
      )}
    </svg>
  );
}
