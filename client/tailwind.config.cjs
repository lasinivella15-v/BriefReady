/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        slate: {
          50: "var(--br-color-page)",
          100: "var(--br-color-surface)",
          200: "var(--br-color-border)",
          300: "var(--br-color-border-strong)",
          400: "var(--br-color-text-subtle)",
          500: "var(--br-color-text-muted)",
          600: "var(--br-color-text-muted)",
          700: "var(--br-color-text)",
          800: "var(--br-color-text-strong)",
          900: "var(--br-color-text-strong)",
          950: "var(--br-color-text-strong)",
        },
        indigo: {
          50: "var(--br-color-primary-subtle)",
          100: "var(--br-color-primary-border)",
          200: "var(--br-color-primary-border-strong)",
          300: "var(--br-color-primary-soft)",
          400: "var(--br-color-primary-soft)",
          500: "var(--br-color-primary-bright)",
          600: "var(--br-color-primary)",
          700: "var(--br-color-primary-text)",
          800: "var(--br-color-primary-text-strong)",
          900: "var(--br-color-primary-text-strong)",
          950: "var(--br-color-primary-text-strong)",
        },
        rose: {
          700: "var(--br-color-danger-text)",
          800: "var(--br-color-danger-text)",
        },
        amber: {
          800: "var(--br-color-warning-text)",
          900: "var(--br-color-warning-text)",
        },
        emerald: {
          500: "var(--br-color-success)",
        },
      },
    },
  },
  plugins: [],
};
