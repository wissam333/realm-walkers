import withNuxt from "./.nuxt/eslint.config.mjs";

export default withNuxt({
  ignores: [
    ".history/**",
    ".nuxt/**",
    ".output/**",
    "android/**",
    "dist/**",
    "docs/**",
    "my-app/node_modules/**",
    "my-app/public_nuxt/**",
    "node_modules/**",
  ],
});
