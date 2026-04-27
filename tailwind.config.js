/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'media',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        'chat-bg': 'var(--chat-bg)',
        'chat-user': 'var(--chat-user)',
        'chat-llm': 'var(--chat-llm)',
        'chat-primary': 'var(--chat-primary)',
        'chat-secondary': 'var(--chat-secondary)',
        'chat-accent': 'var(--chat-accent)',
        'chat-border': 'var(--chat-border)',
      },
    },
  },
  plugins: [],
}
