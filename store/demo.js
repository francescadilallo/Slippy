// Runs inside the app in the simulator (.github/workflows/store-images.yml): invented data, then one screen per launch.
// The workflow puts `const LANG = 'it', STEP = 1;` in front of this file.
const it = LANG === 'it', now = new Date(), list = [];
const stores = it
  ? [['Alimentari Lucia','groceries',38.4],['Bar Centrale','restaurants',4.2],['Benzina Nord','fuel',55],['Farmacia Rossi','pharmacy',14.9],['Treni Regionali','transport',39.9],['Libreria Duomo','shopping',21.5]]
  : [['Green Grocer','groceries',38.4],['Corner Cafe','restaurants',4.2],['Northside Fuel','fuel',55],['City Pharmacy','pharmacy',14.9],['Rail Tickets','transport',39.9],['Book Corner','shopping',21.5]];
const add = (days, name, category, amount, extra) => {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 12);
  list.push({ id: 'd' + list.length, storeName: name, category, totalAmount: amount, items: [], createdAt: d.toISOString(), date: localDateStr(d), ...extra });
};
const main = it ? 'EUR' : 'GBP', rate = it ? 0.6 : 0.5;
add(0, 'Harbour Kitchen Sydney', 'restaurants', Math.round(8640 * rate) / 100, { id: 'hero', note: it ? 'Pranzo con cliente' : 'Client lunch',
  foreign: { code: 'AUD', amount: 86.4, rate, base: main },
  items: [{ name: 'Barramundi', price: 38 }, { name: 'Garden salad', price: 16.4 }, { name: 'Flat white x2', price: 12 }, { name: 'Sparkling water', price: 20 }] });
for (let i = 0; i < 62; i++) { const s = stores[(i * 5 + (i % 4)) % 6]; add(1 + Math.floor(i * 2.6), s[0], s[1], Math.round(s[2] * (0.75 + (i % 5) * 0.12) * 100) / 100); }
finishOnboarding();
Object.assign(state.settings, { currency: main, budget: 600, notify: false, rates: { ['AUD-' + main]: rate } });
state.receipts = list;
changeLang(LANG); persist(); renderDashboard(); gotoTab('d');
const pause = ms => new Promise(r => setTimeout(r, ms));
await pause(800);
if (STEP === 2) document.getElementById('vd').scrollTop = 900;
if (STEP === 3) gotoTab('r');
if (STEP === 4) { gotoTab('r'); openDetail('hero'); }
if (STEP === 5) {
  openManualEntry();
  fillFromScan([{ text: 'Harbour Kitchen Sydney', x: .1, y: .05, w: .5, h: .05 }, { text: 'ABN 12 345', x: .1, y: .2, w: .3, h: .02 }, { text: 'TOTAL $86.40', x: .1, y: .5, w: .3, h: .02 }]);
  document.getElementById('mc').value = 'restaurants';
}
if (STEP === 6) { state.settings.notify = true; renderSettings(); gotoTab('s'); }
await pause(1200);
document.getElementById('toast').classList.remove('show');
document.activeElement?.blur();
return JSON.stringify({ LANG, STEP, tab: state.tab, receipts: state.receipts.length });
