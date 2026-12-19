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
  const eyeY = eyes === "cool" ? 22 : 20;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden
    >
      <path
        d="M14 54h36v4H14v-4Zm4-6h28l2-18H16l2 18Zm-2-22h36l-3-8H19l-3 8Zm6-12h4v-6h4v6h4v-6h4v6h4v-6h4l2 6H16l2-6h4v6Z"
        fill={fill}
        stroke="#0B0B0B"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      {eyes === "cool" ? (
        <>
          <path d="M22 22h8M34 22h8" stroke="#0B0B0B" strokeWidth="3" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="26" cy={eyeY} r="4.2" fill="#fff" stroke="#0B0B0B" strokeWidth="1.8" />
          <circle cx="38" cy={eyeY} r="4.2" fill="#fff" stroke="#0B0B0B" strokeWidth="1.8" />
          <circle cx="27" cy={eyeY + 0.5} r="1.6" fill="#0B0B0B" />
          <circle cx="39" cy={eyeY + 0.5} r="1.6" fill="#0B0B0B" />
        </>
      )}
      {eyes === "wow" ? (
        <ellipse cx="32" cy="30" rx="3.5" ry="4" fill="#0B0B0B" />
      ) : (
        <path
          d="M28 30c2 2.5 6 2.5 8 0"
          stroke="#0B0B0B"
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
      <path d="M24 12h3M37 12h3" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
    </svg>
  );
}

export function TwinRooks({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`relative inline-flex items-end ${className}`} style={{ width: size * 1.55, height: size }}>
      <Rook color="violet" size={size * 0.92} className="absolute left-0 bottom-0" />
      <Rook color="lime" size={size} className="absolute right-0 bottom-0" />
    </span>
  );
}
