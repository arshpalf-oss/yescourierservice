import type { Config } from "tailwindcss";

const accent = (shade: number) => `rgb(var(--accent-${shade}) / <alpha-value>)`;

const tailwindConfig = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#151d3f",
        brand: {
          50: "#f4f6ff",
          100: "#e9edff",
          200: "#d7deff",
          400: "#6676c9",
          500: "#4054a5",
          600: "#31438c",
          700: "#293873",
          800: "#222e5e",
          900: "#182044",
          950: "#0e1430",
        },
        accent: {
          50: accent(50),
          100: accent(100),
          200: accent(200),
          500: accent(500),
          600: accent(600),
          700: accent(700),
          800: accent(800),
          900: accent(900),
          950: accent(950),
        },
        canvas: "#f5f6fa",
      },
      boxShadow: {
        soft: "0 18px 50px rgba(21, 29, 63, 0.13)",
        card: "0 1px 2px rgba(21,29,63,.04), 0 8px 24px rgba(21,29,63,.06)",
      },
      borderRadius: { "4xl": "2rem" },
      transitionTimingFunction: { fluent: "cubic-bezier(0.22, 1, 0.36, 1)" },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(12px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "fade-in": { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
        popover: {
          "0%": { opacity: "0", transform: "translateY(-5px) scale(.98)" },
          "100%": { opacity: "1", transform: "translateY(0) scale(1)" },
        },
        "toast-in": {
          "0%": { opacity: "0", transform: "translateX(14px) scale(.98)" },
          "100%": { opacity: "1", transform: "translateX(0) scale(1)" },
        },
        pulseSoft: { "0%, 100%": { opacity: "1" }, "50%": { opacity: ".55" } },
      },
      animation: {
        "fade-up": "fade-up .45s cubic-bezier(0.22, 1, 0.36, 1) both",
        "fade-in": "fade-in .2s ease-out both",
        popover: "popover .18s cubic-bezier(0.22, 1, 0.36, 1) both",
        "toast-in": "toast-in .24s cubic-bezier(0.22, 1, 0.36, 1) both",
        "pulse-soft": "pulseSoft 2s ease-in-out infinite",
      },
    },
  },
  plugins: [],
} satisfies Config;

export default tailwindConfig;
