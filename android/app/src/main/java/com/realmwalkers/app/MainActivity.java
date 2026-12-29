package com.realmwalkers.app;

import android.content.Context;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

  @Override
  public void onCreate(Bundle savedInstanceState) {
    boolean isDark = getSharedPreferences("app_prefs", Context.MODE_PRIVATE)
      .getBoolean("theme_dark", true);
    setTheme(isDark ? R.style.AppTheme_NoActionBarLaunchDark : R.style.AppTheme_NoActionBarLaunch);
    // Paint the runtime window in the persisted theme so the edge-to-edge bar
    // regions never flash the launch theme's static color.
    getWindow().setBackgroundDrawable(new ColorDrawable(isDark ? 0xFF12100E : 0xFFEFE3CC));

    registerPlugin(FileSavePlugin.class);
    registerPlugin(ThemePrefsPlugin.class);
    registerPlugin(RealmLocationPlugin.class);
    registerPlugin(MapPackPlugin.class);
    super.onCreate(savedInstanceState);

    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      getWindow().setNavigationBarContrastEnforced(false);
      getWindow().setStatusBarContrastEnforced(false);
    }
  }

  public void onPermissionRequest(PermissionRequest request) {
    request.grant(request.getResources());
  }
}
