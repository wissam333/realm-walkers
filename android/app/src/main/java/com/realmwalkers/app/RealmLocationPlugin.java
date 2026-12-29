package com.realmwalkers.app;

import android.Manifest;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

/**
 * Starts/stops the background tracking service and hands recorded fixes to
 * the web layer. The service appends raw fixes to a JSONL file in app data;
 * drain() returns them and clears the file, so nothing is processed twice.
 */
@CapacitorPlugin(
  name = "RealmLocation",
  permissions = {
    @Permission(
      alias = "location",
      strings = {
        Manifest.permission.ACCESS_FINE_LOCATION,
        Manifest.permission.ACCESS_COARSE_LOCATION
      }
    ),
    @Permission(
      alias = "notifications",
      strings = { Manifest.permission.POST_NOTIFICATIONS }
    )
  }
)
public class RealmLocationPlugin extends Plugin {

  @PluginMethod
  public void start(PluginCall call) {
    tryStart(call);
  }

  private void tryStart(PluginCall call) {
    PermissionState location = getPermissionState("location");
    if (location != PermissionState.GRANTED) {
      if (location == PermissionState.PROMPT) {
        requestPermissionForAlias("location", call, "locationCallback");
      } else {
        call.reject("Location permission is required.");
      }
      return;
    }

    // shortcut: only foreground location is requested. The running foreground
    // service keeps location access, so "always" is not needed; request it if
    // tracking must resume after the process is killed while backgrounded.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      PermissionState notifications = getPermissionState("notifications");
      if (notifications == PermissionState.PROMPT) {
        requestPermissionForAlias("notifications", call, "notificationCallback");
        return;
      }
    }

    launch(call);
  }

  @PermissionCallback
  private void locationCallback(PluginCall call) {
    tryStart(call);
  }

  @PermissionCallback
  private void notificationCallback(PluginCall call) {
    tryStart(call);
  }

  private void launch(PluginCall call) {
    Intent intent = new Intent(getContext(), RealmLocationService.class);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      ContextCompat.startForegroundService(getContext(), intent);
    } else {
      getContext().startService(intent);
    }
    JSObject result = new JSObject();
    result.put("active", true);
    call.resolve(result);
  }

  @PluginMethod
  public void stop(PluginCall call) {
    getContext().stopService(new Intent(getContext(), RealmLocationService.class));
    JSObject result = new JSObject();
    result.put("active", false);
    call.resolve(result);
  }

  @PluginMethod
  public void drain(PluginCall call) {
    JSArray fixes = new JSArray();
    File file = RealmLocationService.fixFile(getContext());

    synchronized (RealmLocationService.FILE_LOCK) {
      if (file.exists()) {
        try (
          BufferedReader reader = new BufferedReader(
            new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8)
          )
        ) {
          String line;
          while ((line = reader.readLine()) != null) {
            line = line.trim();
            if (line.isEmpty()) continue;
            try {
              fixes.put(new JSObject(line));
            } catch (Exception ignored) {
              // Corrupt line; skip it rather than lose the rest.
            }
          }
          // Delete only after a successful read so a failure keeps the data.
          file.delete();
        } catch (Exception ignored) {
          // Leave the file in place; the next drain retries.
        }
      }
    }

    JSObject result = new JSObject();
    result.put("fixes", fixes);
    call.resolve(result);
  }

  @PluginMethod
  public void openBatterySettings(PluginCall call) {
    try {
      Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(intent);
      call.resolve();
    } catch (Exception error) {
      try {
        Intent fallback = new Intent(
          Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
          Uri.parse("package:" + getContext().getPackageName())
        );
        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(fallback);
        call.resolve();
      } catch (Exception nested) {
        call.reject("Could not open battery settings.");
      }
    }
  }
}
