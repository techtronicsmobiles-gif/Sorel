import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'
import { cwd } from 'node:process'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const { VITE_SITE_ORIGIN: origin } = loadEnv(mode, cwd())
  return {
    devtools: {
      // Remove this `apply` property to enable devtools for build as well
      apply: 'serve',
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'social-image-url',
        transformIndexHtml(html) {
          return origin
            ? html.replace(
                'content="/social-card.png"',
                'content="' + new URL('/social-card.png', origin).href + '"',
              )
            : html
        },
      },
    ],
  }
})
