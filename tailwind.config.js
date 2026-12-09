/** @type {import('tailwindcss').Config} */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      // Semantic tokens from the Figma "Color" collection (see src/index.css).
      colors: {
        canvas: v("bg-base"),
        surface: { DEFAULT: v("bg-surface"), high: v("bg-surface-high"), highest: v("bg-surface-highest") },
        inverse: v("bg-inverse"),
        line: { DEFAULT: v("border-default"), strong: v("border-strong") },
        ink: { DEFAULT: v("text-primary"), 2: v("text-secondary"), 3: v("text-tertiary"), inverse: v("text-inverse") },
        accent: { DEFAULT: v("accent"), on: v("accent-on"), container: v("accent-container"), "on-container": v("accent-on-container") },
        red: { DEFAULT: v("red"), container: v("red-container"), on: v("red-on-container") },
        yellow: { DEFAULT: v("yellow"), container: v("yellow-container"), on: v("yellow-on-container") },
        green: { DEFAULT: v("green"), container: v("green-container"), on: v("green-on-container") },
        unknown: v("unknown"),
        src: { manual: v("src-manual"), simulator: v("src-simulator") },
        scrim: v("scrim"),
      },
      boxShadow: {
        e2: "0 4px 12px rgba(0,0,0,.25)",
        e3: "0 8px 24px rgba(0,0,0,.35)",
      },
    },
  },
  plugins: [],
};
