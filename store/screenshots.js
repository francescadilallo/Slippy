// Regenerates store/screenshots (6.9" iPhone, demo data): NODE_PATH=$(npm root -g) node store/screenshots.js
const { chromium } = require('playwright');
const fs = require('fs'), http = require('http'), path = require('path');
const docs = path.join(__dirname, '../docs'), out = path.join(__dirname, 'screenshots');
const seed = lang => {
  window.Capacitor = { isNativePlatform: () => true, Plugins: { ReceiptScanner: {} } };
  if (localStorage.getItem('slippy_receipts')) return;
  const it = lang === 'it', now = new Date(), two = n => String(n).padStart(2, '0'), list = [];
  const stores = it
    ? [['Esselunga','groceries',38.4],['Bar Centrale','restaurants',4.2],['Eni','fuel',55],['Farmacia Rossi','pharmacy',14.9],['Trenitalia','transport',39.9],['Libreria Duomo','shopping',21.5]]
    : [['Tesco','groceries',38.4],['Corner Cafe','restaurants',4.2],['Shell','fuel',55],['City Pharmacy','pharmacy',14.9],['National Rail','transport',39.9],['Book Corner','shopping',21.5]];
  const add = (days, name, category, amount, extra) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 12);
    list.push({ id: 'd' + list.length, storeName: name, category, totalAmount: amount, items: [], createdAt: d.toISOString(),
      date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, ...extra });
  };
  const main = it ? 'EUR' : 'GBP', rate = it ? 0.6 : 0.5;
  add(0, 'Harbour Kitchen Sydney', 'restaurants', Math.round(8640 * rate) / 100, { id: 'hero', note: it ? 'Pranzo con cliente' : 'Client lunch',
    foreign: { code: 'AUD', amount: 86.4, rate, base: main },
    items: [{ name: 'Barramundi', price: 38 }, { name: 'Garden salad', price: 16.4 }, { name: 'Flat white x2', price: 12 }, { name: 'Sparkling water', price: 20 }] });
  for (let i = 0; i < 62; i++) { const s = stores[(i * 5 + (i % 4)) % 6]; add(1 + Math.floor(i * 2.6), s[0], s[1], Math.round(s[2] * (0.75 + (i % 5) * 0.12) * 100) / 100); }
  localStorage.setItem('slippy_receipts', JSON.stringify(list));
  localStorage.setItem('slippy_settings', JSON.stringify({ currency: main, budget: 600, lang, onboarded: true, rates: { ['AUD-' + main]: rate } }));
};
(async () => {
  const server = http.createServer((q, r) => {
    let f = path.join(docs, q.url.split('?')[0]); if (f.endsWith('/')) f += 'index.html';
    if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript' }[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(r);
  }).listen(0);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium' });
  await Promise.all(['it', 'en'].map(async lang => {
    const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: lang === 'it' ? 'it-IT' : 'en-GB' });
    const p = await ctx.newPage();
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34 } });
    await p.addInitScript(seed, lang);
    await p.goto(`http://localhost:${server.address().port}/`);
    const shot = async (name, fn) => { if (fn) await p.evaluate(fn); await p.waitForTimeout(1300); await p.screenshot({ path: `${out}/${lang}-${name}.png` }); };
    await shot('1-dashboard');
    await shot('2-insights', () => { vd.scrollTop = 900; });
    await shot('3-receipts', () => gotoTab('r'));
    await shot('4-detail', () => openDetail('hero'));
    await p.evaluate(() => closeOverlay('odetail')); await p.waitForTimeout(400);
    await shot('5-add', () => { openManualEntry(); fillFromScan([{ text: 'Harbour Kitchen Sydney', x: .1, y: .05, w: .5, h: .05 }, { text: 'ABN 12 345', x: .1, y: .2, w: .3, h: .02 }, { text: 'TOTAL $86.40', x: .1, y: .5, w: .3, h: .02 }]); document.getElementById('mc').value = 'restaurants'; document.getElementById('toast').classList.remove('show'); });
    await p.evaluate(() => closeOverlay('oscanner')); await p.waitForTimeout(400);
    await shot('6-settings', () => gotoTab('s'));
  }));
  await browser.close(); server.close();
})();
