// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  devtools: { enabled: true },
  modules: ["@nuxt/icon", "@nuxt/fonts", "@nuxtjs/i18n", "@nuxt/eslint"],

  icon: {
    fallbackToApi: false,
    provider: "client",
    clientBundle: {
      scan: true,
      includeCustomCollections: false,
    },
    serverBundle: {
      collections: ["ph", "mdi"],
    },
  },

  ssr: false,

  i18n: {
    strategy: "no_prefix",
    langDir: "locales/",
    defaultLocale: "ar",
    lazy: false,
    detectBrowserLanguage: false,
    locales: [
      {
        code: "ar",
        iso: "ar-SY",
        name: "العربية",
        file: "ar.json",
        dir: "rtl",
      },
      {
        code: "en",
        iso: "en-US",
        name: "English",
        file: "en.json",
        dir: "ltr",
      },
    ],
  },

  css: ["@/assets/scss/main.scss"],

  app: {
    baseURL: "/",
    head: {
      title: "RealmWalkers",
      htmlAttrs: { lang: "ar", dir: "rtl" },
      meta: [
        { charset: "utf-8" },
        {
          name: "viewport",
          content:
            "width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no",
        },
        { name: "theme-color", content: "#12100e" },
        {
          name: "description",
          content:
            "RealmWalkers — an offline fog-of-war exploration RPG for the real world.",
        },
      ],
    },
  },

  vite: {
    build: { target: "esnext" },
    assetsInclude: ["**/*.pmtiles"],
  },

  runtimeConfig: {
    public: {
      version: "1.0.0",
    },
  },
});
