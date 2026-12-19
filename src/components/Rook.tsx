type RookProps = {
  color?: "lime" | "violet" | "coral" | "cream";
  size?: number;
  className?: string;
  eyes?: "happy" | "wow" | "cool";
};

const fills = {
  lime: "#C8FF3D",
  violet: "#B7A2FF",
  coral: "#FF9B9B",
  cream: "#FFF8E7",
};

export function Rook({
  color = "lime",
  size = 56,
  className = "",
  eyes = "happy",
}: RookProps) {
  const fill = fills[color];
  return (
    <svg
      width={size}
      height={size}
      viewBox="-110 -110 220 220"
      className={className}
      fill="#0B0B0B"
      aria-hidden
    >
      <g stroke="#0B0B0B" strokeLinejoin="round" strokeLinecap="round">
        <path
          strokeWidth="9"
          fill={fill}
          d="M-97-83Q-97-92-88-92H-55Q-47-92-47-84V-60H-26V-84Q-26-92-18-92H18Q26-92 26-84V-60H47V-84Q47-92 55-92H88Q97-92 97-83V-37Q97-29 91-25L77-16V52L88 60Q96 65 96 75V87Q96 94 89 94H-89Q-96 94-96 87V75Q-96 65-88 60L-77 52V-16L-91-25Q-97-29-97-37Z"
        />
        <path d="M-80 56H80" strokeWidth="7" />
        {eyes === "cool" ? (
          <path
            d="M-60-16H60M-56-15Q-30 55-5-15M5-15Q30 55 56-15"
            strokeWidth="8"
          />
        ) : (
          [-30, 30].map((x) => (
            <g key={x} transform={`translate(${x} 0)`}>
              <ellipse rx="23" ry="29" fill="white" strokeWidth="6" />
              <ellipse cx={color === "violet" ? 6 : -6} rx="11" ry="17" />
              <circle
                cx={color === "violet" ? 9 : -3}
                cy="-6"
                r="3"
                fill="white"
                stroke="none"
              />
            </g>
          ))
        )}
        {eyes === "wow" ? (
          <ellipse cy="37" rx="7" ry="9" />
        ) : (
          <path d="M-12 32Q0 47 12 32" fill="none" strokeWidth="6" />
        )}
      </g>
    </svg>
  );
}

export function TwinRooks({
  size = 28,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`relative inline-flex items-end ${className}`}
      style={{ width: size * 1.55, height: size }}
    >
      <Rook
        color="violet"
        size={size * 0.92}
        className="absolute left-0 bottom-[10%] -rotate-12"
      />
      <Rook
        color="lime"
        size={size}
        className="absolute right-0 -bottom-[6%] rotate-[10deg]"
      />
    </span>
  );
}
