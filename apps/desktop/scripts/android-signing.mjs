/**
 * After `tauri android init`: sign release builds with your keystore. Adds a signing config to
 * src-tauri/gen/android/app/build.gradle.kts that reads src-tauri/gen/android/keystore.properties
 * (never committed):
 *   storeFile=C:/Users/you/keysutra-upload.jks
 *   storePassword=...
 *   keyAlias=keysutra
 *   keyPassword=...
 * Without that file release builds stay unsigned (as Tauri makes them), so this is safe to run.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const gradle = path.join(here, '..', 'src-tauri', 'gen', 'android', 'app', 'build.gradle.kts');
if (!existsSync(gradle)) {
  console.error('Run `npx tauri android init` first (it creates src-tauri/gen/android).');
  process.exit(1);
}
let s = readFileSync(gradle, 'utf8');
if (s.includes('keystore.properties')) {
  console.log('signing is already set up');
  process.exit(0);
}
// imports come first in a Gradle Kotlin script, then plugins {}: the import goes on top, the
// properties just before android { }
s = `import java.io.FileInputStream
${s}`;
s = s.replace(/^android\s*\{/m, `// KeySutra release signing (scripts/android-signing.mjs): keystore.properties, never committed
val keystoreProperties = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) load(FileInputStream(f))
}

android {
    signingConfigs {
        create("release") {
            if (keystoreProperties.containsKey("storeFile")) {
                storeFile = file(keystoreProperties["storeFile"] as String)
                storePassword = keystoreProperties["storePassword"] as String
                keyAlias = keystoreProperties["keyAlias"] as String
                keyPassword = keystoreProperties["keyPassword"] as String
            }
        }
    }`);
if (!s.includes('import java.util.Properties')) s = `import java.util.Properties
${s}`;
s = s.replace(/getByName\("release"\)\s*\{/, (m) => `${m}
            if (keystoreProperties.containsKey("storeFile")) signingConfig = signingConfigs.getByName("release")`);
writeFileSync(gradle, s);
console.log(`signing added to ${gradle}`);
