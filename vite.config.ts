import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import webExtension from 'vite-plugin-web-extension'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const isDev = mode === 'development'
  
  return {
    plugins: [
      react(),
      webExtension({
        manifest: 'public/manifest.json',
        additionalInputs: ['index.html', 'src/background/index.ts'],
        skipManifestValidation: true,
      }),
    ],
    define: {
      'process.env.NODE_ENV': JSON.stringify(isDev ? 'development' : 'production'),
      'process.env': JSON.stringify({}),
      // Inject __DEV__ constant for logger utility
      '__DEV__': JSON.stringify(isDev),
    },
    base: './',
    build: {
      // Generate source maps for better debugging
      sourcemap: isDev ? 'inline' : false,
      // Disable minification in development mode for easier debugging
      minify: isDev ? false : 'esbuild',
      // Increase chunk size warning limit to 1000KB for Chrome extension
      chunkSizeWarningLimit: 1000,
    },
    // Optimize dev server experience
    server: {
      sourcemapIgnoreList: false,
    },
  }
})
