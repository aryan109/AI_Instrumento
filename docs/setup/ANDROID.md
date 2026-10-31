# Android phone and tablet app

The code is written: the Tauri 2 shell (`apps/desktop`), the Kotlin MIDI plugin
(`apps/desktop/plugins/keysutra-midi/android`), the Android settings in `tauri.conf.json`
(`minSdkVersion` 26 = Android 8) and a release-signing script. **It builds on this computer**
(2026-11-01: JDK 17, SDK platform 37, NDK 27.2, APKs for arm64 and 32-bit ARM), but it has not yet
been run on a phone: that is owner test H5 and session P.

**Every finished song is built into the app** (section 4): no hub, no Wi-Fi, nothing to download.
New songs come as a new version of the app.

Ready-made APK from that build (install on your own devices; see "Install an APK" below):

- `apps/desktop/src-tauri/gen/android/app/build/outputs/apk/arm64/release/app-arm64-release.apk`
  (about 345 MB, with the songs): the Galaxy Tab S9/S10 Ultra and almost every phone or tablet from
  2017 on.

## 1. Install (once, on your Windows computer)

1. **Android Studio** (accept Google's licences): <https://developer.android.com/studio>.
   Open it once and finish the setup wizard.
2. In Android Studio → **Settings → Languages & Frameworks → Android SDK**:
   - *SDK Platforms*: **Android 14 (API 34)** (or newer).
   - *SDK Tools*: **Android SDK Build-Tools**, **NDK (Side by side)**, **Android SDK Command-line
     Tools**, **Android SDK Platform-Tools**.
3. **JDK 17**: Android Studio brings one (`C:\Program Files\Android\Android Studio\jbr`).
4. Environment variables (Windows: *Edit the system environment variables* → *Environment
   Variables*; then open a new terminal):

   | Variable | Value (typical) |
   |---|---|
   | `JAVA_HOME` | `C:\Program Files\Android\Android Studio\jbr` |
   | `ANDROID_HOME` | `%LOCALAPPDATA%\Android\Sdk` |
   | `NDK_HOME` | `%LOCALAPPDATA%\Android\Sdk\ndk\<the version you installed>` |

   And add `%ANDROID_HOME%\platform-tools` to `Path` (for `adb`).
5. The Rust targets for Android:
   ```bash
   rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
   ```

Check: `adb version` and `java -version` (17) both answer.

## 2. Your device

1. On the phone: *Settings → About phone* → tap **Build number** seven times (developer options).
2. *Settings → Developer options* → **USB debugging** on.
3. Plug it in, accept the "Allow USB debugging?" prompt; `adb devices` lists it.
4. For MIDI: a USB keyboard needs a **USB-OTG adapter** (USB-C to USB-A); a Bluetooth keyboard
   needs Bluetooth LE MIDI (most since ~2018).

## 3. Create the Android project and run it

In `apps/desktop`:

```bash
npm run android:init
```

This runs `tauri android init` (creates `src-tauri/gen/android` — commit that folder) and then
`scripts/android-signing.mjs` (adds release signing that reads `keystore.properties`).

```bash
npm run android:dev
```

The first build takes 5–15 minutes (Gradle downloads). The app opens on your phone.

### Without Windows Developer Mode

Tauri links the built Rust library into the Android project with a symbolic link, which Windows
only allows with **Developer Mode** on (*Settings → System → For developers*). With it on, the
`npm run android:*` commands work as they are. Without it they stop at *"Creation symbolic link is
not allowed"* after the Rust build has finished; then package the APKs with the script instead:

```bash
npx tauri android build --apk --target aarch64
npx tauri android build --apk --target armv7
node scripts/android-package.mjs
```

The script copies each built library into the project, runs Gradle without the Rust step, and
signs release APKs with `keystore.properties` or, if that is missing, this computer's Android debug
key (fine for your own phones, not for Google Play). `--debug` packages debug libraries instead,
but those are unoptimized and much slower on a weak phone.

### Install an APK

Copy the `.apk` to the phone and open it (allow *Install unknown apps* for the file manager), or
with USB debugging on: `adb install -r app-arm64-release.apk`. An APK signed with the debug key
must be uninstalled before installing one signed with your release key, and the other way round.

## 4. Songs built into the app

The computer renders every song's video once (the hub, [HUB.md](HUB.md)); the Android build copies
each finished video and its timeline into the app. **Play** lists them straight away and plays
them with no network, so even a slow device has all of Learn, Practise, sections and slow-down.
The videos are 1080p, sharp on a 14-inch tablet.

`npx tauri android build` does this by itself (`src-tauri/tauri.android.conf.json` builds the
pages, then `scripts/android-songs.mjs` copies the songs in). The desktop apps are not affected.

### Adding songs = a new version of the app

1. Put the new MIDI files in `hub/songs/` and render them at 1080p:
   `npm run hub -- --res 1080p` (wait until every song is ready; the build refuses otherwise).
2. Raise `"version"` in `apps/desktop/src-tauri/tauri.android.conf.json` (e.g. `1.0.0` → `1.1.0`).
   Android only installs over the old app when this number goes up.
3. Build and package (section 3, *Without Windows Developer Mode*):
   `npx tauri android build --apk --target aarch64`, then `node scripts/android-package.mjs aarch64`.
4. Install the new APK over the old one (`adb install -r …` or open it on the tablet).

Updates only install over the old app when both are signed with **the same key**. The APKs here are
signed with this computer's debug key (`%USERPROFILE%\.android\debug.keystore`): keep a copy of that
file, or make your own release key now (section 6) before relying on the tablet, since switching
keys later means uninstalling the app once.

Each song adds about 110 MB per 70 seconds of video (1080p); three songs make an APK of about 345 MB. That is
fine to install by cable or file copy; Google Play would need a smaller app or downloads.

Later, songs could be downloaded straight into the installed app instead of a new version; the
hub's download and keep-offline code (`apps/web/src/components/play/hub-client.ts`, `offline.ts`) is
a starting point. Not built yet.

### The hub screen (desktop apps)

The desktop apps have no songs built in and show the hub screen instead: start `npm run hub` on the
computer, then in **Play** enter its address and access code → **Connect**; **Keep every song on
this device** downloads them for use without Wi-Fi. The hub speaks plain `http` on your own network;
`npm run android:init` still allows that in Android release builds (`scripts/android-signing.mjs`).

### The analyzer (only for adding songs on the phone itself)

The phone cannot run Python. On your computer, start the analyzer so the Wi-Fi can reach it:

```bash
uv run --project services/analyzer uvicorn analyzer.main:app --host 0.0.0.0 --port 8000
```

(Windows Firewall asks once — allow *Private networks*.) Find the computer's address with
`ipconfig` (e.g. `192.168.1.20`). In the app: **Privacy & data → Song analyzer address** →
`http://192.168.1.20:8000` → **Save**; it says *Connected* when it works.

## 5. What to check first (in this order)

1. With Wi-Fi off, the app opens; **Play** lists the built-in songs, a song plays and Practise
   works. On the tablet in landscape the video, controls and keys fit on one screen.
2. **Library** shows the example songs; one plays with sound.
3. **Learn** with the on-screen piano (touch).
4. A **USB keyboard** through OTG: keys light up as you play. Unplug and replug it.
5. A **Bluetooth MIDI keyboard**: pair it in the phone's Bluetooth settings, then in the app
   **Privacy & data → Bluetooth MIDI devices** → tap its name (Android 12+ asks for the *Nearby
   devices* permission the first time). Android only offers a Bluetooth keyboard as a MIDI input
   after an app opens it, which that button does — once per app start.
6. Audio latency: **Learn → Calibrate** (tap along); note the number. Over ~60 ms we add a native
   audio path.
7. Turn the screen sideways; the keyboard still fits.

Write the results in `evidence/owner-tests/` (owner guide session P).

## 6. A release build to share

1. Make your upload key (keep it and its passwords safe — losing it means a new app listing):
   ```bash
   keytool -genkeypair -v -keystore C:\Users\you\keysutra-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias keysutra
   ```
2. Create `apps/desktop/src-tauri/gen/android/keystore.properties` (git ignores it):
   ```
   storeFile=C:/Users/you/keysutra-upload.jks
   storePassword=…
   keyAlias=keysutra
   keyPassword=…
   ```
3. Build:
   ```bash
   npm run android:build
   ```
   The `.apk` (install directly) and `.aab` (Google Play) are under
   `src-tauri/gen/android/app/build/outputs/`.
4. For Google Play: a developer account (one-off fee), upload the `.aab`, and turn on *Play App
   Signing* (Google keeps the final key; yours is the upload key).

## If it fails

- **"Creation symbolic link is not allowed"** → see "Without Windows Developer Mode" above.
- **"requires … to compile against version 36 or later"** → a plugin's `compileSdk` is too old;
  the MIDI plugin uses 37, the same as the app.
- **Kotlin "this and base files have different roots"** → the Tauri sources are on another drive
  than the project; `kotlin.incremental=false` in `src-tauri/gen/android/gradle.properties` handles it.

- **"NDK not found"** → `NDK_HOME` points to a folder that does not exist; use the exact version folder.
- **Kotlin errors in `MidiPlugin.kt`** → Tauri's Android plugin API changed between versions;
  compare with `~/.cargo/registry/src/*/tauri-2.*/mobile/android/` (`Plugin`, `Invoke`,
  `JSObject`, `@Command`) and adjust. Send us the error text if unsure.
- **`midir` errors when building for Android** → it must only be a dependency for desktop
  targets (it is, in `src-tauri/Cargo.toml`); make sure nothing else pulls it in.
- **Play says no hub answers** → same Wi-Fi? Is `npm run hub` running? Try the number address
  it prints, and open `http://<address>/play` in the phone's browser.
- **The phone cannot reach the analyzer** → same Wi-Fi? firewall? `--host 0.0.0.0`? Try
  `http://<address>:8000/examples` in the phone's browser.
