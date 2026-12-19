import type { Config } from "tailwindcss";

export default {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        lime: {
          DEFAULT: "#C8FF3D",
          soft: "#D4FF6A",
          deep: "#A8E62E",
        },
        violet: {
          DEFAULT: "#B7A2FF",
          soft: "#D4C8FF",
          deep: "#8F78E8",
          ink: "#5C4A9E",
        },
        cream: {
          DEFAULT: "#FFF8E7",
          soft: "#FFFCF3",
          deep: "#F5EBD0",
        },
        coral: {
          DEFAULT: "#FF9B9B",
          soft: "#FFC2C2",
        },
        ink: {
          DEFAULT: "#0B0B0B",
          muted: "#5C5C5C",
          faint: "#9A9A9A",
        },
      },
      fontFamily: {
        display: ["var(--font-display)", "Georgia", "serif"],
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      boxShadow: {
        hard: "3px 3px 0 0 #0B0B0B",
        "hard-sm": "2px 2px 0 0 #0B0B0B",
      },
      borderRadius: {
        phone: "28px",
      },
      keyframes: {
        pop: {
          "0%": { transform: "scale(0.92)", opacity: "0" },
          "100%": { transform: "scale(1)", opacity: "1" },
        },
        float: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-6px)" },
        },
        spark: {
          "0%, 100%": { opacity: "1", transform: "scale(1)" },
          "50%": { opacity: "0.55", transform: "scale(0.85)" },
        },
        slideUp: {
          "0%": { transform: "translateY(100%)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
        pulseSoft: {
          "0%, 100%": { transform: "scale(1)" },
          "50%": { transform: "scale(1.03)" },
        },
      },
      animation: {
        pop: "pop 0.35s cubic-bezier(0.22, 1, 0.36, 1)",
        float: "float 3.2s ease-in-out infinite",
        spark: "spark 1.8s ease-in-out infinite",
        slideUp: "slideUp 0.28s cubic-bezier(0.22, 1, 0.36, 1)",
        pulseSoft: "pulseSoft 2.4s ease-in-out infinite",
      },
    },
  },
  plugins: [],
} satisfies Config;
