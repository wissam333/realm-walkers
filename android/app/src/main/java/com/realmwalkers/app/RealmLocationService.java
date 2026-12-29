package com.realmwalkers.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;

/**
 * Foreground service that keeps recording raw location fixes while the app is
 * backgrounded or the screen is off. Uses the platform LocationManager (GPS +
 * network) so no Google Play Services dependency is needed; filtering and fog
 * reveal happen in JS when the fixes are drained, so the rule set has a single
 * source of truth.
 */
public class RealmLocationService extends Service implements LocationListener {

  public static final Object FILE_LOCK = new Object();
  private static final String CHANNEL_ID = "realm_tracking";
  private static final int NOTIFICATION_ID = 41;

  private LocationManager locationManager;

  public static File fixFile(Context context) {
    return new File(context.getFilesDir(), "track/fixes.jsonl");
  }

  @Override
  public void onCreate() {
    super.onCreate();
    createChannel();
    startForeground(NOTIFICATION_ID, buildNotification());
    locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
    requestUpdates();
  }

  private void requestUpdates() {
    if (locationManager == null) return;
    try {
      if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
        locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 4000, 5f, this);
      }
      if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
        locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 8000, 10f, this);
      }
    } catch (SecurityException ignored) {
      // Permission revoked while running; the next start() re-requests it.
    }
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    requestUpdates();
    return START_STICKY;
  }

  @Override
  public void onLocationChanged(@NonNull Location location) {
    append(location);
  }

  @Override
  public void onProviderEnabled(@NonNull String provider) {}

  @Override
  public void onProviderDisabled(@NonNull String provider) {}

  private void append(Location location) {
    JSONObject fix = new JSONObject();
    try {
      fix.put("lat", location.getLatitude());
      fix.put("lng", location.getLongitude());
      fix.put("accuracy", location.hasAccuracy() ? location.getAccuracy() : -1);
      fix.put("timestamp", location.getTime());
      fix.put("speed", location.hasSpeed() ? location.getSpeed() : 0);
      fix.put("provider", location.getProvider());
      boolean mocked = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
        ? location.isMock()
        : location.isFromMockProvider();
      fix.put("mocked", mocked);
    } catch (Exception error) {
      return;
    }

    File file = fixFile(this);
    synchronized (FILE_LOCK) {
      try {
        File dir = file.getParentFile();
        if (dir != null && !dir.exists()) dir.mkdirs();
        try (
          OutputStreamWriter writer = new OutputStreamWriter(
            new FileOutputStream(file, true),
            StandardCharsets.UTF_8
          )
        ) {
          writer.write(fix.toString());
          writer.write("\n");
        }
      } catch (Exception ignored) {
        // Disk full or permission problem; drop this fix, keep the service up.
      }
    }
  }

  private void createChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
    NotificationManager manager =
      (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
    NotificationChannel channel = new NotificationChannel(
      CHANNEL_ID,
      "Expedition tracking",
      NotificationManager.IMPORTANCE_LOW
    );
    channel.setDescription("Keeps recording your trail while the app is in the background.");
    manager.createNotificationChannel(channel);
  }

  private Notification buildNotification() {
    Intent open = new Intent(this, MainActivity.class);
    open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);

    int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
    }
    PendingIntent contentIntent = PendingIntent.getActivity(this, 0, open, pendingFlags);

    return new NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle("RealmWalkers")
      .setContentText("Recording your expedition")
      .setSmallIcon(android.R.drawable.ic_menu_mylocation)
      .setContentIntent(contentIntent)
      .setOngoing(true)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .build();
  }

  @Override
  public void onDestroy() {
    if (locationManager != null) {
      try {
        locationManager.removeUpdates(this);
      } catch (Exception ignored) {
        // Already unregistered.
      }
    }
    super.onDestroy();
  }

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }
}
