# iPhone, iPad and Mac apps

The code is written: the same Tauri 2 shell, the Swift MIDI plugin
(`apps/desktop/plugins/keysutra-midi/ios`, CoreMIDI), iOS settings (`ios/Info.plist`: Bluetooth
and local-network prompts, plain http to your own Wi-Fi), and macOS settings (minimum macOS 11,
hardened runtime, `macos/Entitlements.plist`). **None of it was compiled here** — Apple builds need
a Mac. The Mac app uses the desktop code (`midir` on CoreMIDI), which is the same code as Windows.

## 1. Install (once, on the Mac)

1. **Xcode 15 or newer** from the App Store; open it once and accept the licence. Then:
   ```bash
   xcode-select --install
   ```
2. **Homebrew** (<https://brew.sh>), then Node, uv and CocoaPods:
   ```bash
   brew install node uv cocoapods
   ```
3. **Rust**:
   ```bash
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   ```
   ```bash
   rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios aarch64-apple-darwin x86_64-apple-darwin
   ```
4. Clone or copy this repo to the Mac and run `npm install` in its root.

## 2. Mac app

```bash
npm run build -w @keysutra/desktop
```

Gives `KeySutra.app` and a `.dmg` under `apps/desktop/src-tauri/target/release/bundle/`. Unsigned,
macOS will refuse to open it by double-click: right-click → **Open** the first time. To give it
to others it must be signed and notarised (section 5).

For both Apple Silicon and Intel Macs in one file:

```bash
npx tauri build --target universal-apple-darwin
```

## 3. iPhone / iPad app on your own device

1. In Xcode → **Settings → Accounts**, add your Apple ID. A free Apple ID can run the app on your
   own devices for 7 days at a time; the paid Developer Program (yearly fee) removes that limit
   and is needed for TestFlight and the App Store.
2. Find your **Team ID** (Xcode → Settings → Accounts → your team, or developer.apple.com →
   Membership) and set it for Tauri:
   ```bash
   export APPLE_DEVELOPMENT_TEAM=ABCDE12345
   ```
3. Create the Xcode project (commit `src-tauri/gen/apple` afterwards):
   ```bash
   npm run ios:init -w @keysutra/desktop
   ```
4. Plug in the iPad or iPhone, unlock it, trust the computer. On the device: *Settings → Privacy &
   Security → Developer Mode* on (iOS 16+).
5. Run it:
   ```bash
   npm run ios:dev -w @keysutra/desktop
   ```
   Pick your device when asked (or a simulator — no MIDI there). The first time, the device asks
   you to trust the developer: *Settings → General → VPN & Device Management*.

## 4. What to check first

1. The app opens; the example songs play with sound (if silent, check the mute switch).
2. **Learn** with the on-screen piano.
3. A **USB MIDI keyboard** through Apple's USB camera adapter (Lightning) or a USB-C cable (iPad):
   keys light up. Unplug and replug it.
4. A **Bluetooth MIDI keyboard**: iOS connects Bluetooth MIDI through a MIDI app's Bluetooth
   panel (GarageBand: *Settings → Advanced → Bluetooth MIDI Devices*, or the free *midimittr*);
   once connected it is an ordinary input and appears in KeySutra. (A Bluetooth panel inside
   KeySutra — Apple's `CABTMIDICentralViewController` — is a small follow-up.)
5. The analyzer from your computer: start it with `--host 0.0.0.0` (see ANDROID.md §4) and set
   its address on **Privacy & data**. iOS asks for *Local network* access the first time — allow it.
6. Audio latency (**Learn → Calibrate**), and the iPad in both orientations.

## 5. Signing for other people

**Mac (outside the App Store)** — a *Developer ID Application* certificate (paid program), in
your Mac's keychain. Then:

```bash
export APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (ABCDE12345)"
export APPLE_ID=you@example.com
export APPLE_PASSWORD=xxxx-xxxx-xxxx-xxxx   # an app-specific password from appleid.apple.com
export APPLE_TEAM_ID=ABCDE12345
npm run build -w @keysutra/desktop
```

Tauri signs with the hardened runtime and our entitlements, sends it to Apple for notarisation and
staples the ticket. Instead of the Apple ID you can use an App Store Connect API key:
`APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_KEY_PATH`. Check: `spctl -a -vv KeySutra.app`
says *accepted, source=Notarized Developer ID*.

**iPhone / iPad (TestFlight, App Store)**:

```bash
npm run ios:build -w @keysutra/desktop
```

then open `src-tauri/gen/apple/*.xcodeproj` in Xcode → **Product → Archive → Distribute App**.
Xcode manages the certificates and profiles when *Automatically manage signing* is on.

## If it fails

- **Swift errors in `MidiPlugin.swift`** → compare with Tauri's iOS API in
  `~/.cargo/registry/src/*/tauri-2.*/mobile/ios-api/` (`Plugin`, `Invoke`, `trigger`). Send the
  error text if unsure.
- **"No development team"** → `APPLE_DEVELOPMENT_TEAM` is not set, or set the team in Xcode
  (*Signing & Capabilities*).
- **No MIDI devices on iOS** → the simulator has none; use a real device.
