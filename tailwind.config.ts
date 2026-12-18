import type { Config } from "tailwindcss";

const tailwindConfig = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#102a2e",
        teal: { 50: "#effaf7", 100: "#d7f2e9", 500: "#138a72", 600: "#0d6f5d", 700: "#0b584b", 900: "#123b35" },
        saffron: { 50: "#fff8eb", 100: "#ffefc7", 500: "#f4a261", 600: "#df8134" },
        canvas: "#f5f7f6",
      },
      boxShadow: {
        soft: "0 16px 45px rgba(16, 42, 46, 0.08)",
        card: "0 1px 2px rgba(16,42,46,.04), 0 8px 24px rgba(16,42,46,.05)",
      },
      borderRadius: { "4xl": "2rem" },
      keyframes: {
        "fade-up": { "0%": { opacity: "0", transform: "translateY(12px)" }, "100%": { opacity: "1", transform: "translateY(0)" } },
        pulseSoft: { "0%, 100%": { opacity: "1" }, "50%": { opacity: ".55" } },
      },
      animation: { "fade-up": "fade-up .55s ease-out both", "pulse-soft": "pulseSoft 2s ease-in-out infinite" },
    },
  },
  plugins: [],
} satisfies Config;

export default tailwindConfig;
