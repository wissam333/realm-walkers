// Dark-fantasy theme. Dark is the default; the light "parchment" mode is
// opt-in from settings. Colours live in assets/scss/theme/variables.scss.
export const useTheme = () => {
  const isDark = useState("isDark", () => true);

  const persistNativeTheme = async (dark) => {
    if (!import.meta.client) return;
    try {
      const { Capacitor, registerPlugin } = await import("@capacitor/core");
      if (!Capacitor.isNativePlatform()) return;
      const ThemePrefs = registerPlugin("ThemePrefs");
      await ThemePrefs.setDark({ dark });
    } catch {
      // Native shell without ThemePrefs — harmless.
    }
  };

  const applyTheme = (dark) => {
    if (!import.meta.client) return;
    const root = document.documentElement;
    root.classList.toggle("dark", dark);
    root.classList.toggle("light", !dark);
    root.style.colorScheme = dark ? "dark" : "light";
    document.documentElement.style.backgroundColor = dark ? "#12100e" : "#efe3cc";
    document.body.style.backgroundColor = dark ? "#12100e" : "#efe3cc";
    localStorage.setItem("theme-dark", String(dark));
    persistNativeTheme(dark);
  };

  const setDark = (dark) => {
    isDark.value = Boolean(dark);
    applyTheme(isDark.value);
  };

  const toggleDark = () => setDark(!isDark.value);

  const init = () => {
    if (!import.meta.client) return;
    const saved = localStorage.getItem("theme-dark");
    isDark.value = saved === null ? true : saved === "true";
    applyTheme(isDark.value);
  };

  return { isDark, setDark, toggleDark, init };
};
