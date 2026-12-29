package com.realmwalkers.app;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.drawable.ColorDrawable;
import android.view.View;
import android.view.Window;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Applies the in-app light/dark theme to the Android window (system bars).
 *
 * The JS theme engine (composables/useTheme.js) calls
 * {@code ThemePrefs.setDark({dark})} on every theme change — this plugin is
 * the native end of that channel.
 */
@CapacitorPlugin(name = "ThemePrefs")
public class ThemePrefsPlugin extends Plugin {

    private static final String PREFS = "app_prefs";
    private static final String KEY_DARK = "theme_dark";

    // Must match useTheme.js background colours.
    private static final int BG_DARK = 0xFF12100E;
    private static final int BG_LIGHT = 0xFFEFE3CC;

    @Override
    public void load() {
        boolean dark = getContext()
                .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getBoolean(KEY_DARK, true);
        applySystemBars(dark);
    }

    @PluginMethod
    public void setDark(PluginCall call) {
        Boolean dark = call.getBoolean("dark");
        if (dark == null) {
            call.reject("dark is required");
            return;
        }
        getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit().putBoolean(KEY_DARK, dark).apply();
        applySystemBars(dark);
        call.resolve();
    }

    private void applySystemBars(final boolean dark) {
        final Activity activity = getActivity();
        if (activity == null) return;
        activity.runOnUiThread(() -> {
            try {
                Window window = activity.getWindow();
                if (window == null) return;
                int bg = dark ? BG_DARK : BG_LIGHT;
                window.setStatusBarColor(bg);
                window.setNavigationBarColor(bg);
                window.setBackgroundDrawable(new ColorDrawable(bg));
                View decor = window.getDecorView();
                if (decor == null) return;
                WindowInsetsControllerCompat controller =
                        WindowCompat.getInsetsController(window, decor);
                controller.setAppearanceLightStatusBars(!dark);
                controller.setAppearanceLightNavigationBars(!dark);
            } catch (Exception ignored) {
                // Window not ready yet — next setDark/load will re-apply.
            }
        });
    }
}
