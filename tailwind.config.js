/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        'chat-bg': '#f5f5f5',
        'chat-user': '#e3f2fd',
        'chat-llm': '#ffffff',
        'chat-primary': '#212121',
        'chat-secondary': '#757575',
        'chat-accent': '#0d0d0d',
        'chat-border': '#e0e0e0',
      },
    },
  },
  plugins: [],
}
