# RealmWalkers

Offline fog-of-war exploration RPG for Android, built with Nuxt 4, Capacitor, MapLibre GL, and a bundled PMTiles map pack.

## Build the Android APK locally

Prerequisites: Node.js 24, JDK 21, and the Android SDK (API 35).

```bash
npm ci
npm run generate
npx cap sync android
cd android
./gradlew assembleDebug
```

`npm run generate` assembles the bundled PMTiles map pack (~39 MB) from the parts tracked in `assets/map-pack/` if it is not already present.

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.

## GitHub Actions

`.github/workflows/android.yml` builds the debug APK on pushes to `main`, pull requests, and manual runs. Each run uploads the APK as the `realmwalkers-debug-apk` artifact.

`.github/workflows/release.yml` publishes the debug APK to GitHub Releases on `v*` tags or manual runs with a tag name (default `v1.0.0`).
