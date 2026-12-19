export function Sparkle({
  className = "",
  size = 14,
}: {
  className?: string;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      className={`animate-spark ${className}`}
      aria-hidden
    >
      <path
        d="M8 0l1.8 6.2L16 8l-6.2 1.8L8 16l-1.8-6.2L0 8l6.2-1.8L8 0z"
        fill="#0B0B0B"
      />
    </svg>
  );
}

export function CrownMark({ size = 88 }: { size?: number }) {
  return (
    <svg width={size} height={size * 0.75} viewBox="0 0 100 75" aria-hidden>
      <path
        d="M12 58h76l-6 12H18L12 58Zm6-8 12-28 14 18 12-26 12 26 14-18 12 28H18Z"
        fill="#0B0B0B"
        stroke="#fff"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <circle cx="18" cy="22" r="5" fill="#0B0B0B" stroke="#fff" strokeWidth="3" />
      <circle cx="50" cy="10" r="5" fill="#0B0B0B" stroke="#fff" strokeWidth="3" />
      <circle cx="82" cy="22" r="5" fill="#0B0B0B" stroke="#fff" strokeWidth="3" />
    </svg>
  );
}
