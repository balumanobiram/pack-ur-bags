/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', "ui-sans-serif", "system-ui", "-apple-system", '"Segoe UI"', "sans-serif"],
      },
      colors: {
        ink: "#1c1b1a",
        canvas: "#f5f4f2",
        brand: {
          50: "#fff5ee",
          100: "#ffe8d9",
          200: "#ffcfb0",
          300: "#ffad7d",
          400: "#ff8f4f",
          500: "#ff7a30",
          600: "#f0621b",
          700: "#c74b11",
          800: "#9e3c13",
          900: "#7f3413",
        },
      },
      boxShadow: {
        soft: "0 1px 2px rgba(28, 27, 26, 0.04), 0 8px 24px -12px rgba(28, 27, 26, 0.10)",
        glow: "0 10px 24px -10px rgba(255, 122, 48, 0.65)",
      },
    },
  },
  plugins: [],
};
