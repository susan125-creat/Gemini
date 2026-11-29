// Membuat ikon PWA (PNG) dari logo SVG memakai Chromium (Playwright).
//   npm run icons
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BRAND = '#0F3B30';
const PAPER = '#EAF2EC';
const ACCENT = '#E5A031';

const svg = ({ size, padding = 0.2, radius = 0.22, bg = BRAND, mono = false }) => {
  const s = size;
  const inner = s * (1 - padding * 2);
  const r1 = inner * 0.31;
  const r2 = inner * 0.285;
  const cx = s / 2;
  const cy = s / 2;
  const offset = inner * 0.155;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
    ${bg ? `<rect width="${s}" height="${s}" rx="${s * radius}" fill="${bg}"/>` : ''}
    <circle cx="${cx - offset}" cy="${cy}" r="${r1}" fill="${mono ? '#fff' : PAPER}"/>
    <circle cx="${cx + offset}" cy="${cy}" r="${r2}" fill="none" stroke="${mono ? '#fff' : ACCENT}" stroke-width="${inner * 0.055}"/>
  </svg>`;
};

const targets = [
  { file: 'public/icons/icon-192.png', size: 192, opts: { padding: 0.16, radius: 0.22 } },
  { file: 'public/icons/icon-512.png', size: 512, opts: { padding: 0.16, radius: 0.22 } },
  { file: 'public/icons/icon-maskable-512.png', size: 512, opts: { padding: 0.24, radius: 0 } },
  { file: 'public/apple-touch-icon.png', size: 180, opts: { padding: 0.18, radius: 0 } },
  { file: 'public/icons/badge-96.png', size: 96, opts: { padding: 0.1, bg: null, mono: true } },
];

mkdirSync('public/icons', { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const t of targets) {
  await page.setViewportSize({ width: t.size, height: t.size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg({ size: t.size, ...t.opts })}</body></html>`);
  await page.locator('svg').screenshot({ path: t.file, omitBackground: true });
  console.log('✓', t.file);
}
await browser.close();
