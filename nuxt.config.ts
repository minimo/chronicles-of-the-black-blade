import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  ssr: false,
  nitro: { preset: 'static' },
  devtools: { enabled: false },
  modules: ['@pinia/nuxt'],
  css: ['~/assets/css/main.css'],
  typescript: { strict: true },
  app: {
    head: {
      htmlAttrs: { lang: 'ja' },
      title: 'Chronicles of the Black Blade — The Cosmic Balance',
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }]
    }
  },
  vite: {
    plugins: [tailwindcss()],
    // Rapier は WASM を内包するため、エンジンのチャンクが大きくなる
    build: { chunkSizeWarningLimit: 6000 }
  }
})
