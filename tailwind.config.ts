import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx}",
    "./components/**/*.{js,ts,jsx,tsx}",
    "./lib/**/*.{js,ts,jsx,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        urgent: "#ef4444",
        caution: "#f97316",
        focus: "#22c55e",
        schedule: "#3b82f6",
        ink: "#0f172a",
        mist: "#f8fafc"
      },
      boxShadow: {
        soft: "0 20px 40px -24px rgba(15, 23, 42, 0.4)"
      }
    }
  },
  plugins: []
};

export default config;
