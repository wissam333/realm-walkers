package com.realmwalkers.app;

import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.RandomAccessFile;

/**
 * Range reader for the bundled PMTiles map pack. The WebView's local file
 * server does not reliably honour HTTP Range requests, and PMTiles needs them,
 * so the web layer asks native for byte ranges directly.
 */
@CapacitorPlugin(name = "MapPack")
public class MapPackPlugin extends Plugin {

  private static final String BUNDLED_ASSET = "public/maps/world.pmtiles";
  private static final Object COPY_LOCK = new Object();

  @PluginMethod
  public void stat(PluginCall call) {
    String path = call.getString("path");
    if (path == null) {
      call.reject("path is required");
      return;
    }
    File file = new File(getContext().getFilesDir(), path);
    if (file.exists()) {
      resolveSize(call, file);
      return;
    }
    // The pack ships inside the APK. Copy it out once so PMTiles can seek
    // through it; importing a different pack later simply overwrites it.
    new Thread(() -> {
      try {
        copyBundled(file);
        resolveSize(call, file);
      } catch (Exception error) {
        call.reject("not found");
      }
    }).start();
  }

  private void resolveSize(PluginCall call, File file) {
    JSObject result = new JSObject();
    result.put("size", file.length());
    call.resolve(result);
  }

  private void copyBundled(File target) throws Exception {
    synchronized (COPY_LOCK) {
      if (target.exists()) return;
      File parent = target.getParentFile();
      if (parent != null && !parent.exists() && !parent.mkdirs()) {
        throw new Exception("cannot create map directory");
      }
      File temp = new File(target.getPath() + ".tmp");
      try (InputStream input = getContext().getAssets().open(BUNDLED_ASSET);
           FileOutputStream output = new FileOutputStream(temp)) {
        byte[] buffer = new byte[1 << 16];
        int read;
        while ((read = input.read(buffer)) != -1) {
          output.write(buffer, 0, read);
        }
      }
      if (!temp.renameTo(target)) {
        temp.delete();
        throw new Exception("cannot move map pack into place");
      }
    }
  }

  @PluginMethod
  public void readRange(PluginCall call) {
    String path = call.getString("path");
    // Capacitor parses JS numbers as Integer/Double, never Long, so getLong
    // here would always be null and every tile request would fail.
    Double offsetValue = call.getDouble("offset");
    Double lengthValue = call.getDouble("length");
    if (path == null || offsetValue == null || lengthValue == null) {
      call.reject("path, offset and length are required");
      return;
    }
    long offset = offsetValue.longValue();
    long length = lengthValue.longValue();

    File file = new File(getContext().getFilesDir(), path);
    if (!file.exists()) {
      call.reject("not found");
      return;
    }

    try (RandomAccessFile raf = new RandomAccessFile(file, "r")) {
      long available = Math.max(0, file.length() - offset);
      int size = (int) Math.min(length, available);
      byte[] buffer = new byte[size];
      raf.seek(offset);
      raf.readFully(buffer);
      JSObject result = new JSObject();
      result.put("data", Base64.encodeToString(buffer, Base64.NO_WRAP));
      call.resolve(result);
    } catch (Exception error) {
      call.reject("range read failed: " + error.getMessage());
    }
  }
}
