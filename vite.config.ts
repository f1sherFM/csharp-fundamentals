import { defineConfig } from 'vitest/config'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: '/csharp-fundamentals/',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'local-only',
      apply: 'build',
      transformIndexHtml: () => [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content:
              "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'",
          },
          injectTo: 'head-prepend',
        },
      ],
    },
  ],
  build: {
    license: { fileName: 'LICENSES.txt' },
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules\/(react|react-dom|scheduler)\// },
            { name: 'temporal', test: /node_modules\/(@js-temporal|jsbi)\// },
            { name: 'data', test: /node_modules\/(dexie|zod)\// },
          ],
        },
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'] },
})
