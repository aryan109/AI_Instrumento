# Code signing and signed updates

Unsigned apps work, but Windows SmartScreen warns, macOS refuses to open them by double-click, and
app stores reject them. The scripts and settings are in place; they need **your** certificates.
Never put a certificate, key or password in the repo (`.gitignore` blocks the usual file types).

## Windows (Authenticode)

### Get a certificate (pick one)

| Option | Cost / effort | SmartScreen |
|---|---|---|
| **Azure Trusted Signing** | Monthly fee; identity check by Microsoft; no hardware | Trusted quickly |
| **EV code-signing certificate** | Yearly; hardware token (USB) or cloud HSM | Trusted at once |
| **OV code-signing certificate** | Yearly; since 2023 also on a token or cloud HSM | Builds reputation over downloads |

### Tell the build which certificate (one of)

```powershell
$env:WINDOWS_CERT_PFX = 'C:\secure\keysutra.pfx'; $env:WINDOWS_CERT_PASSWORD = '…'   # a .pfx file
$env:WINDOWS_CERT_THUMBPRINT = 'A1B2…'                                                 # installed in your certificate store (tokens)
$env:WINDOWS_SIGN_CMD = 'signtool sign /v /dlib … /dmdf metadata.json'                 # any other signer, e.g. Azure Trusted Signing
```

Optional: `WINDOWS_TIMESTAMP_URL` (default DigiCert's).

### Build signed

```bash
npm run build:signed -w @keysutra/desktop
```

Tauri calls `apps/desktop/scripts/sign-windows.ps1` for the program and the installer; the script
signs with SHA-256 and a timestamp and fails the build if the signature does not verify. Check by
hand:

```powershell
& "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.0.26100.0\x64\signtool.exe" verify /pa /v apps\desktop\src-tauri\target\release\bundle\nsis\KeySutra_0.1.0_x64-setup.exe
```

(or right-click the file → Properties → *Digital Signatures*).

## macOS and iOS

See [APPLE.md §5](APPLE.md#5-signing-for-other-people).

## Android

See [ANDROID.md §6](ANDROID.md#6-a-release-build-to-share).

## Signed updates (desktop)

The app can check for new versions and install them, but only versions signed with your update
key (a separate key from the code-signing certificate). It is off in normal builds; the `updater`
feature and `tauri.updater.conf.json` turn it on.

1. **Make the update key** (once; keep the private key and its password safe — without it you
   can never ship an update to existing installs):
   ```bash
   npx tauri signer generate -w C:\secure\keysutra-updater.key
   ```
2. Put the **public** key it prints into `apps/desktop/src-tauri/tauri.updater.conf.json` →
   `plugins.updater.pubkey`, and your update address into `endpoints`
   (e.g. `https://downloads.example.com/keysutra/latest.json`). Commit that file.
3. **Raise the version** in `apps/desktop/src-tauri/tauri.conf.json` (`version`) for every release.
4. Build:
   ```powershell
   $env:TAURI_SIGNING_PRIVATE_KEY = Get-Content C:\secure\keysutra-updater.key -Raw
   $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = '…'
   $env:UPDATE_BASE_URL = 'https://downloads.example.com/keysutra'
   npm run build:release -w @keysutra/desktop
   ```
   This builds signed (code signing as above, if set), writes a `.sig` next to each bundle, and
   `scripts/make-latest-json.mjs` writes `bundle/latest.json`.
5. **Upload** the installer(s) and `latest.json` to that address. Any web host works (S3,
   Cloudflare R2, GitHub Releases, your own server) as long as it is HTTPS.
6. In the app: **Privacy & data → Updates → Check for updates**.

Test it end to end once before relying on it: install version 0.1.0, publish 0.1.1, check from the
app, and confirm it installs and keeps your library.
