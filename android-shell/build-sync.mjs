#!/usr/bin/env node
/*
 * 루트 정적 웹 자산(PulseNote PWA)을 android-shell/www/로 복사한다.
 * 루트 파일들은 GitHub Pages 라이브(PWA)가 그대로 사용하므로 복사만 하고 수정하지 않는다.
 *   사용: node build-sync.mjs   (android-shell/에서 실행)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const WWW = path.join(HERE, 'www');

const ITEMS = [
  'index.html',
  'privacypolicy.html',
  'manifest.webmanifest',
  'sw.js',
  'js',
  'css',
  'icons'
];

function main() {
  const missing = ITEMS.filter((it) => !fs.existsSync(path.join(ROOT, it)));
  if (missing.length) {
    console.error('[build-sync] 루트에서 찾을 수 없는 파일: ' + missing.join(', '));
    process.exit(1);
  }
  fs.rmSync(WWW, { recursive: true, force: true });
  fs.mkdirSync(WWW, { recursive: true });
  let count = 0;
  for (const it of ITEMS) {
    const src = path.join(ROOT, it);
    const dest = path.join(WWW, it);
    fs.cpSync(src, dest, { recursive: true });
    count++;
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(HERE, 'package.json'), 'utf8'));
  fs.writeFileSync(path.join(WWW, 'build-info.json'), JSON.stringify({
    source: 'root web assets (PWA)',
    shellVersion: pkg.version,
    capacitor: pkg.dependencies['@capacitor/core'],
    healthPlugin: pkg.dependencies['@capgo/capacitor-health'],
    copiedAt: new Date().toISOString()
  }, null, 2) + '\n');
  console.log('[build-sync] ' + count + '개 항목 → ' + path.relative(ROOT, WWW));
}

main();
