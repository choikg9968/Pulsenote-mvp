#!/usr/bin/env node
/*
 * `npx cap add android` 후 생성된 android/app/src/main/AndroidManifest.xml을 최소 권한으로 패치한다.
 *   · health 읽기 6개(READ_HEART_RATE · READ_RESTING_HEART_RATE · READ_HEART_RATE_VARIABILITY · READ_SLEEP · READ_STEPS · READ_BLOOD_PRESSURE)만 남김
 *   · @capgo/capacitor-health 플러그인 매니페스트가 병합하는 나머지 health 권한(WRITE_* 포함)은 tools:node="remove"로 제거
 *   · v1.3.3: 카메라 손가락 PPG(getUserMedia + 플래시/torch)용 android.permission.CAMERA + <uses-feature> camera · camera.flash(required=false) 보장
 *   · <queries><package android:name="com.google.android.apps.healthdata"...> 등 플러그인 선언은 그대로 둠
 * idempotent — 여러 번 실행해도 동일 결과(중복 선언 없음).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ANDROID = path.join(HERE, 'android');
const APP_MANIFEST = path.join(ANDROID, 'app', 'src', 'main', 'AndroidManifest.xml');
const PLUGIN_MANIFEST = path.join(HERE, 'node_modules', '@capgo', 'capacitor-health', 'android', 'src', 'main', 'AndroidManifest.xml');

const KEEP_READ = [
  'android.permission.health.READ_HEART_RATE',
  'android.permission.health.READ_RESTING_HEART_RATE',
  'android.permission.health.READ_HEART_RATE_VARIABILITY',
  'android.permission.health.READ_SLEEP',
  'android.permission.health.READ_STEPS',
  'android.permission.health.READ_BLOOD_PRESSURE'
];
const CAMERA_PERMISSION = 'android.permission.CAMERA';
const CAMERA_FEATURES = [
  'android.hardware.camera',
  'android.hardware.camera.flash'
];

function main() {
  if (!fs.existsSync(APP_MANIFEST)) {
    console.error('[patch-android] android/app/src/main/AndroidManifest.xml 이 없습니다 — 먼저 `npx cap add android`를 실행하세요.');
    process.exit(1);
  }
  if (!fs.existsSync(PLUGIN_MANIFEST)) {
    console.error('[patch-android] 플러그인 매니페스트가 없습니다 — `npm ci`를 먼저 실행하세요.');
    process.exit(1);
  }
  const pluginXml = fs.readFileSync(PLUGIN_MANIFEST, 'utf8');
  const pluginHealthPerms = Array.from(pluginXml.matchAll(/<uses-permission[^>]*android:name="(android\.permission\.health\.[^"]+)"/g)).map((m) => m[1]);
  const removeList = Array.from(new Set(pluginHealthPerms.filter((p) => !KEEP_READ.includes(p)))).sort();

  let xml = fs.readFileSync(APP_MANIFEST, 'utf8');

  /* xmlns:tools 보장 */
  if (!/xmlns:tools=/.test(xml)) {
    xml = xml.replace(/<manifest\s([^>]*)>/, (m, attrs) => '<manifest ' + attrs.replace(/\s+$/, '') + ' xmlns:tools="http://schemas.android.com/tools">');
  }

  /* v1.3.2: 유지 권한이 예전 실행에서 tools:node="remove"로 남아 있으면 그 줄을 지운다(READ_BLOOD_PRESSURE 승격) */
  for (const p of KEEP_READ) {
    const stale = new RegExp('\\n?[ \\t]*<uses-permission[^>]*android:name="' + p.replace(/\./g, '\\.') + '"[^>]*tools:node="remove"[^>]*/>');
    xml = xml.replace(stale, '');
  }

  const addLines = [];
  for (const p of KEEP_READ) {
    if (!new RegExp('android:name="' + p.replace(/\./g, '\\.') + '"(?![^>]*tools:node="remove")').test(xml)) {
      addLines.push('    <uses-permission android:name="' + p + '" />');
    }
  }
  for (const p of removeList) {
    if (!new RegExp('android:name="' + p.replace(/\./g, '\\.') + '"[^>]*tools:node="remove"').test(xml)) {
      addLines.push('    <uses-permission android:name="' + p + '" tools:node="remove" />');
    }
  }
  if (addLines.length) {
    /* 예전 실행이 남긴 같은 주석은 지우고 새 블록 하나로 다시 쓴다 */
    xml = xml.replace(/\n?[ \t]*<!-- PulseNote 최소 권한[^\n]*patch-android\.mjs -->/g, '');
    const block = '\n    <!-- PulseNote 최소 권한 (읽기 6개만 · 쓰기/미사용 health 권한 제거) — patch-android.mjs -->\n' + addLines.join('\n') + '\n';
    xml = xml.replace(/<\/manifest>\s*$/, block + '</manifest>\n');
  }

  /* v1.3.3: 카메라 손가락 PPG(getUserMedia + 플래시/torch) — CAMERA 권한과 카메라/플래시 기능(required=false)을 보장한다.
     이미 있으면 다시 쓰지 않고(중복 선언 금지), 예전 실행이 남긴 tools:node="remove" CAMERA 줄은 지우고 활성 선언으로 승격한다. */
  const staleCam = new RegExp('\\n?[ \\t]*<uses-permission[^>]*android:name="' + CAMERA_PERMISSION.replace(/\./g, '\\.') + '"[^>]*tools:node="remove"[^>]*/>');
  xml = xml.replace(staleCam, '');
  const camLines = [];
  if (!new RegExp('android:name="' + CAMERA_PERMISSION.replace(/\./g, '\\.') + '"(?![^>]*tools:node="remove")').test(xml)) {
    camLines.push('    <uses-permission android:name="' + CAMERA_PERMISSION + '" />');
  }
  for (const f of CAMERA_FEATURES) {
    if (!new RegExp('<uses-feature[^>]*android:name="' + f.replace(/\./g, '\\.') + '"').test(xml)) {
      camLines.push('    <uses-feature android:name="' + f + '" android:required="false" />');
    }
  }
  if (camLines.length) {
    xml = xml.replace(/\n?[ \t]*<!-- PulseNote 카메라 PPG[^\n]*patch-android\.mjs -->/g, '');
    const block = '\n    <!-- PulseNote 카메라 PPG(getUserMedia · 플래시) — CAMERA 권한 · 카메라/플래시 기능(required=false) · patch-android.mjs -->\n' + camLines.join('\n') + '\n';
    xml = xml.replace(/<\/manifest>\s*$/, block + '</manifest>\n');
  }

  fs.writeFileSync(APP_MANIFEST, xml);
  console.log('[patch-android] 읽기 유지 ' + KEEP_READ.length + '개 · 제거 ' + removeList.length + '개 · 카메라 ' + CAMERA_PERMISSION + ' + uses-feature ' + CAMERA_FEATURES.length + '종');
  console.log('[patch-android] ' + APP_MANIFEST);
}

main();
