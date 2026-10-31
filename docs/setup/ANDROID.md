# Android phone and tablet app

The code is written: the Tauri 2 shell (`apps/desktop`), the Kotlin MIDI plugin
(`apps/desktop/plugins/keysutra-midi/android`), the Android settings in `tauri.conf.json`
(`minSdkVersion` 26 = Android 8) and a release-signing script. **It has not been compiled here**
(no Android SDK on this computer), so expect to fix small things on the first build — the
"If it fails" section lists the likely ones.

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

## 4. Connect the phone to the hub (pre-rendered songs)

This is the main way to use a phone: the computer makes every song's video once, and the phone
plays finished videos, so even a slow phone has all of Learn, Practise, sections and slow-down.

1. On the computer: `npm run hub` (see [HUB.md](HUB.md)). It prints the address and the access code.
2. In the app: **Play** → hub address (`keysutra.local`, or the printed number address) and the
   access code → **Connect**.
3. **Keep every song on this device** is on by default: the songs download one by one, then play
   with no Wi-Fi.

The hub speaks plain `http` on your own network. Debug builds allow that; for release builds
`npm run android:init` sets `usesCleartextTraffic` for you (`scripts/android-signing.mjs`).

### The analyzer (only for adding songs on the phone itself)

The phone cannot run Python. On your computer, start the analyzer so the Wi-Fi can reach it:

```bash
uv run --project services/analyzer uvicorn analyzer.main:app --host 0.0.0.0 --port 8000
```

(Windows Firewall asks once — allow *Private networks*.) Find the computer's address with
`ipconfig` (e.g. `192.168.1.20`). In the app: **Privacy & data → Song analyzer address** →
`http://192.168.1.20:8000` → **Save**; it says *Connected* when it works.

## 5. What to check first (in this order)

1. The app opens; **Play** connects to the hub, every song downloads, and with Wi-Fi off a song
   still plays and Practise works.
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
