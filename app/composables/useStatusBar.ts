export function useStatusBar() {
  let initialized = false

  function applyNativeSafeAreaFallback() {
    if (!import.meta.client) return
    const root = document.documentElement
    root.classList.add('capacitor-native')
    // The document declares `viewport-fit=cover`, so env(safe-area-inset-*)
    // now reports the real status/navigation bar insets. Do NOT inject a
    // fake minimum here: the WebView is no longer inset by the system, so a
    // hardcoded value would add phantom padding on top of the real inset.
    root.style.removeProperty('--safe-area-top-min')
    root.style.removeProperty('--safe-area-bottom-min')
  }

  async function applyStatusBarTheme(isDark: boolean) {
    try {
      const { Capacitor } = await import('@capacitor/core')
      if (!Capacitor.isNativePlatform()) return

      applyNativeSafeAreaFallback()

      const { StatusBar, Style } = await import('@capacitor/status-bar')

      if (!initialized) {
        await StatusBar.setOverlaysWebView({ overlay: true })
        initialized = true
      }

      // Capacitor's enum names the TEXT colour, not the mode:
      //   Style.Dark  = "Light text for dark backgrounds"
      //   Style.Light = "Dark text for light backgrounds"
      // So dark mode must pass Style.Dark, otherwise the icons render dark on a
      // dark bar (and light on a white one).
      await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light })
    } catch {
      // Plugins throw on web/desktop — silently ignore
    }
  }

  return { applyStatusBarTheme }
}
