/**
 * Package Android APKs from Rust libraries that are already built, without symbolic links.
 *
 * `tauri android build` links each built library into src-tauri/gen/android/app/src/main/jniLibs,
 * and Windows only allows symbolic links with Developer Mode on. When that step fails (after the
 * Rust build has finished), run this: it copies the libraries in and runs Gradle with the Rust
 * step skipped.
 *
 *   npx tauri android build --apk --target aarch64     (fails at "symbolic link": fine)
 *   npx tauri android build --apk --target armv7
 *   node scripts/android-package.mjs                    (release; --debug for debug libraries)
 *   node scripts/android-package.mjs aarch64            (only these targets, e.g. for one tablet)
 *
 * Release APKs are signed with keystore.properties when it exists (android-signing.mjs). Without it
 * they are signed with this computer's Android debug key (~/.android/debug.keystore), which is fine
 * for installing on your own devices but not for Google Play.
 * Output: src-tauri/gen/android/app/build/outputs/apk/<arch>/<profile>/.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const tauri = path.join(here, '..', 'src-tauri');
const android = path.join(tauri, 'gen', 'android');
const profile = process.argv.includes('--debug') ? 'debug' : 'release';
const Profile = profile[0].toUpperCase() + profile.slice(1);
const LIB = 'libkeysutra_desktop_lib.so';
// Rust target → Android ABI folder → Gradle flavour (as in buildSrc RustPlugin.kt)
const TARGETS = [
  ['aarch64-linux-android', 'arm64-v8a', 'Arm64'],
  ['armv7-linux-androideabi', 'armeabi-v7a', 'Arm'],
  ['i686-linux-android', 'x86', 'X86'],
  ['x86_64-linux-android', 'x86_64', 'X86_64'],
];

if (!existsSync(android)) {
  console.error('Run `npm run android:init` first.');
  process.exit(1);
}
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const built = TARGETS.filter(([t]) => (!only.length || only.some((o) => t.startsWith(o))) && existsSync(path.join(tauri, 'target', t, profile, LIB)));
if (!built.length) {
  console.error(`No ${profile} libraries in src-tauri/target. Run \`npx tauri android build --apk --target aarch64\` first.`);
  process.exit(1);
}

const run = (file, args, opts = {}) => execFileSync(file, args, { stdio: 'inherit', shell: process.platform === 'win32', ...opts });
const gradlew = path.join(android, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
for (const [target, abi, flavour] of built) {
  const dir = path.join(android, 'app', 'src', 'main', 'jniLibs', abi);
  mkdirSync(dir, { recursive: true });
  copyFileSync(path.join(tauri, 'target', target, profile, LIB), path.join(dir, LIB));
  console.log(`${abi}: copied the ${profile} library`);
  run(`"${gradlew}"`, [`assemble${flavour}${Profile}`, '-x', `rustBuild${flavour}${Profile}`, '--console=plain'], { cwd: android });
}

if (profile === 'release' && !existsSync(path.join(android, 'keystore.properties'))) {
  const sdk = process.env.ANDROID_HOME ?? path.join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk');
  const tools = path.join(sdk, 'build-tools');
  const latest = readdirSync(tools).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
  const apksigner = path.join(tools, latest, process.platform === 'win32' ? 'apksigner.bat' : 'apksigner');
  const key = path.join(os.homedir(), '.android', 'debug.keystore');
  for (const [, , flavour] of built) {
    const out = path.join(android, 'app', 'build', 'outputs', 'apk', flavour.toLowerCase(), 'release');
    const unsigned = readdirSync(out).find((f) => f.endsWith('-unsigned.apk'));
    if (!unsigned) continue;
    const signed = path.join(out, unsigned.replace('-unsigned', ''));
    run(`"${apksigner}"`, ['sign', '--ks', `"${key}"`, '--ks-pass', 'pass:android', '--key-pass', 'pass:android', '--ks-key-alias', 'androiddebugkey', '--out', `"${signed}"`, `"${path.join(out, unsigned)}"`]);
    console.log(`signed with the debug key: ${signed}`);
  }
}
