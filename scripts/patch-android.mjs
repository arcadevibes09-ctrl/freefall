import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const RES = 'android/app/src/main/res';
const MANIFEST = 'android/app/src/main/AndroidManifest.xml';
const MAIN_ACTIVITY = 'android/app/src/main/java/com/arcadevibes/freefall/MainActivity.java';

// Minimal zero-dependency PNG encoder for legacy Android densities
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function encodePng(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// FREEFALL stairwell + red-square geometry
function inStair(u, v) {
  return (
    (u >= 36 && u <= 52 && v >= 14 && v <= 20) ||
    (u >= 36 && u <= 42 && v >= 20 && v <= 26) ||
    (u >= 24 && u <= 42 && v >= 26 && v <= 32) ||
    (u >= 24 && u <= 30 && v >= 32 && v <= 38) ||
    (u >= 12 && u <= 30 && v >= 38 && v <= 44) ||
    (u >= 12 && u <= 18 && v >= 44 && v <= 50)
  );
}
function inRedSquare(u, v) {
  return u >= 42 && u <= 52 && v >= 40 && v <= 50;
}

function renderIconPng(size, mode) {
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const u = mode === 'fg' ? ((x + 0.5) / size) * 108 - 22 : ((x + 0.5) / size) * 64;
      const v = mode === 'fg' ? ((y + 0.5) / size) * 108 - 22 : ((y + 0.5) / size) * 64;

      if (mode === 'round' && Math.hypot(u - 32, v - 32) > 31.2) {
        buf[idx + 3] = 0;
        continue;
      }

      if (inStair(u, v)) {
        buf[idx] = 216; buf[idx + 1] = 213; buf[idx + 2] = 204; buf[idx + 3] = 255;
      } else if (inRedSquare(u, v)) {
        buf[idx] = 200; buf[idx + 1] = 30; buf[idx + 2] = 36; buf[idx + 3] = 255;
      } else if (mode === 'fg') {
        buf[idx + 3] = 0;
      } else {
        buf[idx] = 5; buf[idx + 1] = 5; buf[idx + 2] = 6; buf[idx + 3] = 255;
      }
    }
  }
  return encodePng(size, size, buf);
}

// 1. Wipe ALL default Capacitor ic_launcher* files across every mipmap* and drawable* folder (incl. drawable-v24)
for (const entry of fs.readdirSync(RES)) {
  if (!entry.startsWith('mipmap-') && !entry.startsWith('drawable')) continue;
  const dir = path.join(RES, entry);
  if (!fs.statSync(dir).isDirectory()) continue;
  for (const f of fs.readdirSync(dir)) {
    if (f.startsWith('ic_launcher')) fs.unlinkSync(path.join(dir, f));
  }
}

for (const entry of fs.readdirSync(RES)) {
  if (!entry.startsWith('values')) continue;
  const bgFile = path.join(RES, entry, 'ic_launcher_background.xml');
  if (fs.existsSync(bgFile)) {
    fs.writeFileSync(
      bgFile,
      `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <color name="ic_launcher_background">#050506</color>\n</resources>\n`,
    );
  }
}

// 2. Write legacy PNG icons for all Android densities
const DENSITIES = [
  ['mipmap-mdpi', 48, 108],
  ['mipmap-hdpi', 72, 162],
  ['mipmap-xhdpi', 96, 216],
  ['mipmap-xxhdpi', 144, 324],
  ['mipmap-xxxhdpi', 192, 432],
];
for (const [folder, legacyPx, fgPx] of DENSITIES) {
  const dir = path.join(RES, folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'ic_launcher.png'), renderIconPng(legacyPx, 'square'));
  fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), renderIconPng(legacyPx, 'round'));
  fs.writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), renderIconPng(fgPx, 'fg'));
}

// 3. Adaptive icon layers with unique names so no default resource can override them
fs.mkdirSync(path.join(RES, 'drawable'), { recursive: true });
fs.writeFileSync(
  path.join(RES, 'drawable/ff_launcher_bg.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
  <path android:fillColor="#050506" android:pathData="M0,0h108v108h-108z"/>
</vector>
`,
);
fs.writeFileSync(
  path.join(RES, 'drawable/ff_launcher_fg.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
  <path android:fillColor="#D8D5CC"
        android:pathData="M34,72V60H46V48H58V36H74V42H64V54H52V66H40V72Z"/>
  <path android:fillColor="#C81E24"
        android:pathData="M64,62H74V72H64Z"/>
</vector>
`,
);
fs.writeFileSync(
  path.join(RES, 'drawable/ff_splash_empty.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
  <path android:fillColor="#00000000" android:pathData="M0,0h108v108h-108z"/>
</vector>
`,
);

const anydpi = path.join(RES, 'mipmap-anydpi-v26');
fs.mkdirSync(anydpi, { recursive: true });
const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@drawable/ff_launcher_bg"/>
  <foreground android:drawable="@drawable/ff_launcher_fg"/>
  <monochrome android:drawable="@drawable/ff_launcher_fg"/>
</adaptive-icon>
`;
fs.writeFileSync(path.join(anydpi, 'ic_launcher.xml'), adaptiveXml);
fs.writeFileSync(path.join(anydpi, 'ic_launcher_round.xml'), adaptiveXml);

// 4. Lock app name to FREEFALL
fs.writeFileSync(
  path.join(RES, 'values/strings.xml'),
  `<?xml version='1.0' encoding='utf-8'?>
<resources>
  <string name="app_name">FREEFALL</string>
  <string name="title_activity_main">FREEFALL</string>
  <string name="package_name">com.arcadevibes.freefall</string>
  <string name="custom_url_scheme">com.arcadevibes.freefall</string>
</resources>
`,
);

// 5. Pure-black fullscreen styles + Android 12+ zero-stretch transparent splash
fs.writeFileSync(
  path.join(RES, 'values/styles.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources xmlns:tools="http://schemas.android.com/tools">
  <style name="AppTheme" parent="Theme.AppCompat.DayNight.NoActionBar">
    <item name="colorPrimary">#000000</item>
    <item name="colorPrimaryDark">#000000</item>
    <item name="colorAccent">#C81E24</item>
    <item name="android:windowBackground">#000000</item>
    <item name="android:windowFullscreen">true</item>
    <item name="android:windowIsTranslucent">false</item>
    <item name="android:statusBarColor">@android:color/transparent</item>
    <item name="android:navigationBarColor">@android:color/transparent</item>
    <item name="android:windowLayoutInDisplayCutoutMode" tools:targetApi="p">shortEdges</item>
  </style>

  <style name="AppTheme.NoActionBar" parent="AppTheme">
    <item name="windowActionBar">false</item>
    <item name="windowNoTitle">true</item>
    <item name="android:windowBackground">#000000</item>
  </style>

  <style name="AppTheme.NoActionBarLaunch" parent="AppTheme.NoActionBar">
    <item name="android:windowBackground">#000000</item>
    <item name="android:background">#000000</item>
  </style>
</resources>
`,
);

fs.mkdirSync(path.join(RES, 'values-v31'), { recursive: true });
fs.writeFileSync(
  path.join(RES, 'values-v31/styles.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <style name="AppTheme.NoActionBarLaunch" parent="AppTheme.NoActionBar">
    <item name="android:windowBackground">#000000</item>
    <item name="android:windowFullscreen">true</item>
    <item name="android:windowSplashScreenBackground">#000000</item>
    <item name="android:windowSplashScreenAnimatedIcon">@drawable/ff_splash_empty</item>
    <item name="android:windowSplashScreenIconBackgroundColor">#000000</item>
    <item name="android:windowSplashScreenAnimationDuration">0</item>
    <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>
  </style>
</resources>
`,
);

// 6. Native immersive fullscreen + black boot curtain (masks WebView square-to-full stretch)
fs.writeFileSync(
  MAIN_ACTIVITY,
  `package com.arcadevibes.freefall;

import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        prepareWindow();
        super.onCreate(savedInstanceState);
        enableImmersiveFullscreen();
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setBackgroundColor(Color.BLACK);
        }
        installBootCurtain();
    }

    @Override
    public void onResume() {
        super.onResume();
        enableImmersiveFullscreen();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            enableImmersiveFullscreen();
        }
    }

    private void installBootCurtain() {
        final ViewGroup root = findViewById(android.R.id.content);
        if (root == null) return;
        final View curtain = new View(this);
        curtain.setBackgroundColor(Color.BLACK);
        curtain.setClickable(true);
        root.addView(
            curtain,
            new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        );
        curtain.postDelayed(new Runnable() {
            @Override
            public void run() {
                curtain.animate()
                    .alpha(0f)
                    .setDuration(220)
                    .withEndAction(new Runnable() {
                        @Override
                        public void run() {
                            if (curtain.getParent() instanceof ViewGroup) {
                                ((ViewGroup) curtain.getParent()).removeView(curtain);
                            }
                        }
                    })
                    .start();
            }
        }, 550);
    }

    private void prepareWindow() {
        if (getWindow() == null) return;
        getWindow().setBackgroundDrawable(new ColorDrawable(Color.BLACK));
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
    }

    @SuppressWarnings("deprecation")
    private void enableImmersiveFullscreen() {
        prepareWindow();
        if (getWindow() == null) return;
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        View decor = getWindow().getDecorView();
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), decor);
        if (controller != null) {
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            decor.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN
            );
        }
    }
}
`,
);

// 7. Portrait lock & icon attributes in AndroidManifest.xml
let mf = fs.readFileSync(MANIFEST, 'utf8');
if (!mf.includes('screenOrientation')) {
  mf = mf.replace(
    'android:name=".MainActivity"',
    'android:name=".MainActivity"\n            android:screenOrientation="portrait"',
  );
}
if (!mf.includes('android:icon=')) {
  mf = mf.replace('<application', '<application\n        android:icon="@mipmap/ic_launcher"');
}
if (!mf.includes('android:roundIcon=')) {
  mf = mf.replace('<application', '<application\n        android:roundIcon="@mipmap/ic_launcher_round"');
}
fs.writeFileSync(MANIFEST, mf);

console.log('Patched: ff_launcher icon, values-v31 zero-stretch splash, and immersive fullscreen.');

// 8. Inject release signing config into android/app/build.gradle when signing env vars exist
const APP_GRADLE = 'android/app/build.gradle';
if (fs.existsSync(APP_GRADLE)) {
  let gradle = fs.readFileSync(APP_GRADLE, 'utf8');
  if (!gradle.includes('FF_KEYSTORE_PATH')) {
    gradle += `
if (System.getenv("FF_KEYSTORE_PATH")) {
    android {
        signingConfigs {
            release {
                storeFile file(System.getenv("FF_KEYSTORE_PATH"))
                storeType "PKCS12"
                storePassword System.getenv("FF_KEYSTORE_PASSWORD")
                keyAlias System.getenv("FF_KEY_ALIAS")
                keyPassword System.getenv("FF_KEYSTORE_PASSWORD")
            }
        }
        buildTypes {
            release {
                signingConfig signingConfigs.release
            }
        }
    }
}
`;
    fs.writeFileSync(APP_GRADLE, gradle);
    console.log('Patched android/app/build.gradle with release signing config.');
  }
}
