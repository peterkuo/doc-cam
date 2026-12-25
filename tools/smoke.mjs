import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';

const allowed = /^(index\.html|offline\.html|versions\.js|history\/(?:index\.json|v\d{3,}\.html)|LICENSE|download\.js|style\.css|imaging\.js|ai-detector\.js|app\.js|version\.js|locales\.js|site\.js|sitemap\.xml|sw\.js|manifest\.webmanifest|icons\/app-\d+\.png|vendor\/ort(?:\.wasm\.min\.js|-wasm-simd-threaded\.(?:mjs|wasm))|models\/docaligner-lcnet100\.onnx)$/;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png'
};

async function checkRemoteUrl(baseUrl) {
  const expected = readFileSync(new URL('../version.js', import.meta.url), 'utf8').match(/RELEASE\s*=\s*'([^']+)'/)?.[1] || '';
  const target = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
  const [home, ver, offline] = await Promise.all([
    fetch(target),
    fetch(target + 'version.js'),
    fetch(target + 'offline.html')
  ]);
  const issues = [];
  if (!home.ok) issues.push(`index HTTP ${home.status}`);
  if (!ver.ok) issues.push(`version.js HTTP ${ver.status}`);
  if (!offline.ok) issues.push(`offline.html HTTP ${offline.status}`);
  const verText = ver.ok ? await ver.text() : '';
  if (expected && !verText.includes(expected)) issues.push(`version mismatch: expected ${expected}`);
  if (issues.length) {
    console.error('FAIL pages-smoke:', issues.join('; '));
    process.exit(1);
  }
  console.log(`PASS pages-smoke: ${target} (${expected || 'ok'}, index/version/offline 200)`);
}

async function runBrowserSmoke() {
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    console.error('FAIL smoke: playwright not installed. Run inside GitHub Actions or install playwright.');
    process.exit(1);
  }

  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    const file = path === '/' ? 'index.html' : path.slice(1);
    if (allowed.test(file)) {
      try {
        const data = await readFile(new URL('../' + file, import.meta.url));
        res.writeHead(200, { 'Content-Type': types[extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
        res.end(data);
        return;
      } catch { /* fallthrough 404 */ }
    }
    res.writeHead(404).end();
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/`;
  const browser = await playwright.chromium.launch();
  const failures = [];
  const viewports = [
    { name: 'desktop', width: 1280, height: 800 },
    { name: 'mobile', width: 390, height: 844 }
  ];

  try {
    for (const vp of viewports) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
      page.on('console', msg => { if (msg.type() === 'error') failures.push(`[${vp.name}] console.error: ${msg.text()}`); });
      page.on('pageerror', err => failures.push(`[${vp.name}] pageerror: ${err.message}`));
      page.on('response', res => { if (res.status() >= 400) failures.push(`[${vp.name}] HTTP ${res.status()}: ${res.url()}`); });
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForTimeout(300);

      const layout = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
        const help = document.getElementById('help')?.getBoundingClientRect();
        const pick = document.getElementById('pickFileBtn')?.getBoundingClientRect();
        const shutter = document.getElementById('shutterBtn')?.getBoundingClientRect();
        return {
          overflow,
          helpOk: help && help.width >= 44 && help.height >= 44,
          pickOk: pick && pick.width >= 44 && pick.height >= 44,
          shutterOk: shutter && shutter.width >= 44 && shutter.height >= 44
        };
      });
      if (layout.overflow) failures.push(`[${vp.name}] horizontal overflow detected`);
      if (!layout.helpOk) failures.push(`[${vp.name}] #help target < 44px or hidden`);
      if (!layout.pickOk) failures.push(`[${vp.name}] #pickFileBtn target < 44px or hidden`);
      if (!layout.shutterOk) failures.push(`[${vp.name}] #shutterBtn target < 44px or hidden`);

      // Help dialog & R053 share button check
      await page.keyboard.press('?');
      const shareVisible = await page.isVisible('#shareBtn');
      if (!shareVisible) failures.push(`[${vp.name}] ? shortcut did not open help or #shareBtn hidden`);
      await page.click('#shareBtn');
      await page.waitForTimeout(150);
      const toastShown = await page.evaluate(() => !document.getElementById('dialogToast')?.hidden);
      if (!toastShown) failures.push(`[${vp.name}] #shareBtn did not trigger dialog toast`);
      await page.keyboard.press('Escape');
      await page.close();
    }

    // Core 3-stage flow & localStorage persistence check
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on('console', msg => { if (msg.type() === 'error') failures.push(`[flow] console.error: ${msg.text()}`); });
    page.on('pageerror', err => failures.push(`[flow] pageerror: ${err.message}`));
    await page.goto(url, { waitUntil: 'load' });
    await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 240; c.height = 320;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#5c4e40'; ctx.fillRect(0, 0, 240, 320);
      ctx.fillStyle = '#f2f0ea'; ctx.fillRect(30, 36, 180, 248);
      await acceptSourceCanvas(c);
    });
    await page.waitForSelector('.stage-crop:not([hidden])');
    await page.click('#curveToggle');
    await page.click('#rotateCrop');
    await page.click('#confirmCrop');
    await page.waitForSelector('.stage-review:not([hidden])');
    await page.click('.mode-btn[data-mode="bw"]');
    await page.reload({ waitUntil: 'load' });
    const persisted = await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('doc-cam.settings') || '{}');
      return raw.schemaVersion === 1 && raw.filterMode === 'bw';
    });
    if (!persisted) failures.push('[flow] settings schemaVersion/filterMode did not persist after reload');

    // Offline file:// smoke check
    const offlineUrl = new URL('../offline.html', import.meta.url).href;
    await page.goto(offlineUrl, { waitUntil: 'load' });
    const offlineTitle = await page.title();
    if (!offlineTitle) failures.push('[offline] missing title on file:// load');
    await page.close();
  } finally {
    await browser.close();
    server.close();
  }

  if (failures.length) {
    console.error(`FAIL smoke (${failures.length} issues):\n` + failures.join('\n'));
    process.exit(1);
  }
  console.log('PASS smoke: desktop(1280x800) + mobile(390x844) + R053 share + 3-stage flow + offline file://');
}

const urlFlag = process.argv.indexOf('--url');
if (urlFlag !== -1 && process.argv[urlFlag + 1]) {
  await checkRemoteUrl(process.argv[urlFlag + 1]);
} else {
  await runBrowserSmoke();
}
