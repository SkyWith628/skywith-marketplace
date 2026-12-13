#!/usr/bin/env node
// 웹 앱 데모를 장면별로 녹화한다. 사람처럼 커서를 움직이고 타이핑한다.
// 사용: node record.mjs video/shots.json [--manifest video/narration/manifest.json] [--out video/raw] [--only s01 s02]
// shots.json 형식은 SKILL.md 참고. Playwright(page.screencast, v1.59+)가 필요하다.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  ({ chromium } = await import('playwright'));
}

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const shotsFile = args[0];
if (!shotsFile) {
  console.error('사용: node record.mjs <shots.json> [--manifest m.json] [--out dir] [--only id ...]');
  process.exit(2);
}
const plan = JSON.parse(fs.readFileSync(shotsFile, 'utf8'));
const manifestFile = opt('--manifest', 'video/narration/manifest.json');
const durations = {};
if (!fs.existsSync(manifestFile)) {
  console.warn(`경고: 나레이션 manifest(${manifestFile})가 없어 장면 길이를 나레이션에 맞추지 않습니다. contest-voice를 먼저 돌리거나 --manifest로 경로를 주세요.`);
} else {
  const m = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  for (const l of m.lines) durations[l.id] = l.duration + (m.gap ?? 0.35);
}
const outDir = opt('--out', 'video/raw');
const onlyAt = args.indexOf('--only');
let only = null;
if (onlyAt >= 0) {
  only = new Set();
  for (const a of args.slice(onlyAt + 1)) {
    if (a.startsWith('--')) break;
    only.add(a);
  }
}
fs.mkdirSync(outDir, { recursive: true });

const viewport = plan.viewport ?? { width: 1920, height: 1080 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (lo, hi) => lo + Math.random() * (hi - lo);

// 녹화에는 OS 커서가 안 찍히므로 페이지 안에 커서를 그린다.
const CURSOR = `(() => {
  if (window.__demoCursor) return; window.__demoCursor = true;
  const add = () => {
    const c = document.createElement('div');
    c.id = '__demo_cursor';
    c.style.cssText = 'position:fixed;left:0;top:0;width:30px;height:30px;z-index:2147483647;pointer-events:none;transform:translate(-3px,-2px);transition:transform 80ms ease-out';
    c.innerHTML = '<svg width="30" height="30" viewBox="0 0 22 22"><path d="M3 2 L3 18 L7.5 14 L10.5 20.5 L13 19.3 L10.1 13 L16 13 Z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(c);
    let x = -50, y = -50;
    addEventListener('mousemove', (e) => { x = e.clientX; y = e.clientY; c.style.left = x + 'px'; c.style.top = y + 'px'; }, true);
    addEventListener('mousedown', () => { c.style.transform = 'translate(-3px,-2px) scale(0.85)'; }, true);
    addEventListener('mouseup', () => { c.style.transform = 'translate(-3px,-2px) scale(1)'; }, true);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', add); else add();
})();`;

let mouse = { x: viewport.width / 2, y: viewport.height / 2 };

async function moveTo(page, x, y) {
  // 거리에 비례한 시간, 처음과 끝이 느린 곡선, 약간 휘는 경로.
  const dist = Math.hypot(x - mouse.x, y - mouse.y);
  const steps = Math.max(12, Math.min(60, Math.round(dist / 18)));
  const bend = jitter(-0.12, 0.12) * dist;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const nx = mouse.x + (x - mouse.x) * e + Math.sin(Math.PI * t) * bend * 0.15;
    const ny = mouse.y + (y - mouse.y) * e + Math.sin(Math.PI * t) * bend * 0.1;
    await page.mouse.move(nx, ny);
    await sleep(8 + Math.random() * 6);
  }
  mouse = { x, y };
}

async function pointAt(page, selector) {
  const loc = page.locator(selector).first();
  await loc.waitFor({ state: 'visible', timeout: 15000 });
  await loc.scrollIntoViewIfNeeded();
  const box = await loc.boundingBox();
  const x = box.x + box.width * jitter(0.35, 0.65);
  const y = box.y + box.height * jitter(0.4, 0.6);
  await moveTo(page, x, y);
  return loc;
}

async function runStep(page, s, base) {
  switch (s.do) {
    case 'goto':
      // networkidle은 폴링·SSE가 있는 앱에서 끝나지 않으므로 기본은 load. 필요하면 waitFor로 기다린다.
      await page.goto(new URL(s.url, base).toString(), { waitUntil: s.waitUntil ?? plan.waitUntil ?? 'load' });
      break;
    case 'move':
      if (s.selector) await pointAt(page, s.selector);
      else await moveTo(page, s.x, s.y);
      break;
    case 'click': {
      await pointAt(page, s.selector);
      await sleep(jitter(180, 380));
      await page.mouse.down();
      await sleep(jitter(60, 110));
      await page.mouse.up();
      break;
    }
    case 'type': {
      await pointAt(page, s.selector);
      await sleep(jitter(150, 300));
      // loc.click()은 커서를 요소 정중앙으로 순간이동시키므로 지금 위치에서 누른다.
      await page.mouse.down();
      await sleep(jitter(50, 90));
      await page.mouse.up();
      for (const ch of s.text) {
        await page.keyboard.type(ch);
        await sleep(ch === ' ' ? jitter(60, 160) : jitter(35, 110));
      }
      if (s.enter) {
        await sleep(jitter(250, 450));
        await page.keyboard.press('Enter');
      }
      break;
    }
    case 'scroll': {
      const total = s.y ?? 400;
      const n = Math.max(6, Math.round(Math.abs(total) / 60));
      for (let i = 0; i < n; i++) {
        await page.mouse.wheel(0, total / n);
        await sleep(16 + Math.random() * 10);
      }
      break;
    }
    case 'waitFor':
      await page.locator(s.selector).first().waitFor({ state: 'visible', timeout: s.timeout ?? 60000 });
      break;
    case 'wait':
    case 'hold':
      await sleep(s.ms ?? 1000);
      break;
    default:
      throw new Error(`알 수 없는 단계: ${s.do}`);
  }
}

const browser = await chromium.launch();
const failed = [];
let context = null;
let page = null;
try {
  for (const shot of plan.shots) {
    if (only && !only.has(shot.id)) continue;
    const out = path.join(outDir, `${shot.id}.webm`);
    // "continue": true면 앞 장면의 페이지를 그대로 이어서 찍는다(입력·결과 상태 유지).
    // 아니면 장면마다 새 브라우저 컨텍스트에서 시작하므로 필요한 상태는 setup에서 만든다.
    const reuse = Boolean(shot.continue && page);
    if (shot.continue && !page) console.warn(`경고 ${shot.id}: 이어 찍을 앞 장면이 없어 새로 시작합니다(--only로 골랐거나 앞 장면이 실패).`);
    let recording = false;
    let started = Date.now();
    try {
      if (!reuse) {
        if (context) await context.close().catch(() => {});
        context = await browser.newContext({
          viewport,
          deviceScaleFactor: 1,
          locale: plan.locale ?? 'ko-KR',
          timezoneId: plan.timezone ?? 'Asia/Seoul',
          colorScheme: plan.colorScheme ?? 'light',
          ...(plan.storageState ? { storageState: plan.storageState } : {}),
        });
        await context.addInitScript(CURSOR);
        page = await context.newPage();
      }
      // 준비 단계(녹화 전): 로그인 상태 만들기, 첫 화면 띄우기.
      for (const s of shot.setup ?? []) await runStep(page, s, plan.url);
      if (!reuse) {
        mouse = { x: viewport.width * 0.62, y: viewport.height * 0.58 };
        await page.mouse.move(mouse.x, mouse.y);
      }

      if (!page.screencast?.start) throw new Error('page.screencast가 없습니다. Playwright 1.59 이상이 필요합니다.');
      await page.screencast.start({ path: out, size: viewport, quality: 90 });
      recording = true;
      started = Date.now();
      for (const s of shot.steps) await runStep(page, s, plan.url);
      const target = (durations[shot.id] ?? shot.minSeconds ?? 0) * 1000;
      const left = target - (Date.now() - started);
      if (left > 0) await sleep(left + 300);
      else if (target > 0) console.warn(`경고 ${shot.id}: 녹화가 나레이션보다 ${(-left / 1000).toFixed(1)}초 깁니다. edit.json에서 "fit": "speed"로 맞추거나 trim_start로 앞을 자르세요.`);
      await page.screencast.stop();
      recording = false;
      console.log(`녹화 ${shot.id} ${((Date.now() - started) / 1000).toFixed(1)}초 → ${out}`);
    } catch (err) {
      // 한 장면이 실패해도 나머지 장면은 계속 찍는다. 실패한 장면의 페이지는 버린다.
      failed.push(shot.id);
      console.error(`실패 ${shot.id}: ${err.message.split('\n')[0]}`);
      if (recording) await page.screencast.stop().catch(() => {});
      if (context) await context.close().catch(() => {});
      context = null;
      page = null;
    }
  }
} finally {
  if (context) await context.close().catch(() => {});
  await browser.close();
}
if (failed.length) {
  console.error(`실패한 장면: ${failed.join(' ')} — 고친 뒤 --only ${failed.join(' ')} 로 다시 찍으세요. "continue" 장면은 이어지는 앞 장면부터 같이 고르세요.`);
  process.exitCode = 1;
}
