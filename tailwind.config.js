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
        'surface-app': 'var(--surface-app)',
        'surface-header': 'var(--surface-header)',
        'surface-card': 'var(--surface-card)',
        'surface-hover': 'var(--surface-hover)',
        'surface-active': 'var(--surface-active)',
        'text-primary': 'var(--text-primary)',
        'text-secondary': 'var(--text-secondary)',
        'text-muted': 'var(--text-muted)',
        'text-on-active': 'var(--text-on-active)',
        'border-primary': 'var(--border-primary)',
        'border-secondary': 'var(--border-secondary)',
        'accent': 'var(--accent)',
        'accent-hover': 'var(--accent-hover)',
        'status-error-text': 'var(--status-error-text)',
        'status-error-surface': 'var(--status-error-surface)',
        'status-error-border': 'var(--status-error-border)',
        'status-warning-text': 'var(--status-warning-text)',
        'status-warning-surface': 'var(--status-warning-surface)',
        'status-warning-border': 'var(--status-warning-border)',
        'code-inline-bg': 'var(--code-inline-bg)',
        'code-block-bg': 'var(--code-block-bg)',
        'code-block-border': 'var(--code-block-border)',
        'table-header-bg': 'var(--table-header-bg)',
        'table-row-hover-bg': 'var(--table-row-hover-bg)',
      },
    },
  },
  plugins: [],
}
