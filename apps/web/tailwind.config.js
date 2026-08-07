/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ["class"],
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        hospital: {
          bg: "#F3F7F5",
          ink: "#102A23",
          accent: "#0B6E4F",
          warn: "#B45309",
          critical: "#B91C1C",
          panel: "#FFFFFF",
          muted: "#5B726A",
        },
      },
      fontFamily: {
        display: ["var(--font-display)", "Georgia", "serif"],
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
