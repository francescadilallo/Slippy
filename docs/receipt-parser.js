// Turns recognised text lines ({text, x, y, w, h, slope?, page?}, origin top-left) into store, date, total, currency and items.
const ReceiptParser = (() => {
  const AMOUNT = /(?<![\d.,/:-])(\d{1,3}(?:[.,' ]\d{3})+|\d+) ?[.,] ?(\d{2})(?![\d%]|[.,/:-]\d| ?%)/g;
  const TOTAL_RULES = [
    [100, /\btotale co[mnr]+plessi[vu][o0]\b/],
    [95, /\b(grand total|amount due|balance due|total due|total payable|total to pay|importo pagato|totale pagato|da pagare|totale (euro|eur|documento|scontrino)|total aud)\b|\btotale? ?[€$]/],
    [85, /\b(balance|amount owing|total sale)\b/],
    [80, /\b(totale?|tot)\b/],
    [60, /\b(eftpos|purchase|bancomat|visa|mastercard|amex|carta|pagamento elettronico|importo|amount)\b/],
  ];
  const NOT_TOTAL = /\b(sub ?-?totale?|parziale|sconto|sconti|deduzion[ei]|discount|saved|savings?|risparmi\w*|resto|change|contant\w*|cash|articoli|pezzi|items|punti|points|rounding|arrotondamento)\b/;
  const TOTAL_FOR_ITEMS = /\btotale? (for|di|per|su)? ?\d+ (items?|articol[io]|pezz[io])\b/;
  const TAX = /\b(iva|gst|vat|tax|imposta)\b/;
  const TOTAL_INCL_TAX = /^\W*totale? *\(?(inc|incl|including|iva inclusa)\b/;
  const COMPANY = /[\s,-]*\b(s\.? ?r\.? ?l|s\.? ?p\.? ?a|s\.? ?n\.? ?c|s\.? ?a\.? ?s|pty\.? ?ltd|ltd|limited)\b\.?.*$/i;
  const CARD_SLIP = /\b(aid|mid|tid|trm-?id|auth\.? code|cardholder|card no|pan seq|approved|contactless|transaction)\b/i;
  const MONTHS = { jan:1, gen:1, feb:2, mar:3, apr:4, may:5, mag:5, jun:6, giu:6, jul:7, lug:7, aug:8, ago:8, sep:9, set:9, oct:10, ott:10, nov:11, dec:12, dic:12 };
  const NOT_STORE = /\b(via|viale|piazza|corso|largo|strada|street|road|avenue|rd|ave|hwy|highway|level|shop|nsw|vic|qld|act|tas|p\.? ?iva|partita iva|c\.? ?f\.?|abn|acn|tel|telefono|phone|ph|fax|www|http|documento|commerciale|vendita|prestazione|tax invoice|invoice|receipt|scontrino|ricevuta|welcome|benvenut\w*|thank|grazie|cassa|operatore|served|customer|copy|table|tavolo|order|ordine|date|data|time|euro?)\b|@|\.(it|com|au)\b|^\W*(di|dott\S*|titolare)\s/;

  // A photo tilted by 2 degrees is enough to pair a label with the amount of another row
  function straighten(lines, extra = 0) {
    const slopes = {};
    lines.forEach(l => {
      const page = slopes[l.page || 0] ||= [];
      if (l.w > 0.15 && Number.isFinite(l.slope)) page.push(l);
    });
    const median = Object.fromEntries(Object.entries(slopes).map(([page, all]) => {
      // Vision often reports exactly 0 for lines it did not measure
      const width = list => list.reduce((s, l) => s + l.w, 0);
      const measured = all.filter(l => Math.abs(l.slope) > 0.002);
      const wide = width(measured) > width(all) * 0.4 ? measured : all;
      const total = wide.reduce((s, l) => s + l.w, 0);
      let seen = 0;
      const mid = [...wide].sort((a, b) => a.slope - b.slope).find(l => (seen += l.w) >= total / 2);
      return [page, mid ? mid.slope : 0];
    }));
    return lines.map(l => ({ ...l, y: l.y - (median[l.page || 0] + extra) * (l.x + l.w / 2) }));
  }

  function toRows(lines, extra) {
    const rows = [];
    straighten(lines, extra).sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2)).forEach(l => {
      const mid = l.y + l.h / 2;
      const row = rows[rows.length - 1];
      if (row && Math.abs(mid - row.mid) < Math.min(l.h, row.h) * 0.6) row.parts.push(l);
      else rows.push({ mid, h: l.h, parts: [l] });
    });
    return rows.map(r => ({
      mid: r.mid,
      h: Math.max(...r.parts.map(p => p.h)),
      text: r.parts.sort((a, b) => a.x - b.x).map(p => p.text.trim()).join('  '),
    }));
  }

  function amounts(text) {
    return [...text.matchAll(AMOUNT)].map(m => Number(m[1].replace(/\D/g, '') + '.' + m[2])).filter(n => n > 0);
  }

  function findTotal(rows) {
    let best = null;
    rows.forEach((row, i) => {
      const low = row.text.toLowerCase();
      if (NOT_TOTAL.test(low.replace(TOTAL_FOR_ITEMS, 'total'))) return;
      if (TAX.test(low) && !TOTAL_INCL_TAX.test(low)) return;
      const rule = TOTAL_RULES.find(([, re]) => re.test(low));
      if (!rule) return;
      let found = amounts(row.text);
      if (!found.length) {
        // curved paper: the amount can sit just above or below its label, alone on its row
        const near = [rows[i - 1], rows[i + 1]].filter(r => r && !/[a-z]{2,}/i.test(r.text.replace(/\b(eur|euro|aud|usd|gbp)\b/gi, '')) && amounts(r.text).length)
          .sort((a, b) => Math.abs(a.mid - row.mid) - Math.abs(b.mid - row.mid));
        found = near.length ? amounts(near[0].text) : [];
      }
      if (!found.length) return;
      const amount = found[found.length - 1];
      if (!best || rule[0] > best.score || (rule[0] === best.score && amount > best.amount)) best = { score: rule[0], amount };
    });
    if (!best) return null;
    // a wrong pairing picks the tax or an item: the amount paid is larger and printed again next to the payment
    const count = {};
    const label = rows.findIndex(r => TOTAL_RULES[0][1].test(r.text.toLowerCase()) || /\btotale?\b/i.test(r.text));
    rows.slice(Math.max(0, label - 1)).flatMap(r => amounts(r.text)).forEach(n => { count[n] = (count[n] || 0) + 1; });
    const repeated = Object.keys(count).map(Number).filter(n => count[n] > 1 && n > best.amount * 2).sort((a, b) => count[b] - count[a] || b - a)[0];
    if (label >= 0 && repeated && (count[best.amount] || 0) < 2) return repeated;
    // "$158.36" read as "8158.36": no symbol, starts with 8, far above every other amount
    const others = rows.flatMap(r => amounts(r.text)).filter(n => n !== best.amount);
    const highest = Math.max(0, ...others), fixed = Number(String(best.amount).slice(1));
    const printed = rows.some(r => new RegExp(`[$€£] ?${String(best.amount).slice(0, 4)}`).test(r.text));
    if (/^8\d{2,}/.test(String(best.amount)) && !printed && highest && best.amount > highest * 5 && fixed >= highest) return fixed;
    return best.amount;
  }

  function findDate(rows, today) {
    const limit = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    const oldest = new Date(today.getFullYear() - 5, 0, 1);
    let best = null;
    const add = (y, m, d) => {
      if (y < 100) y += 2000;
      if (m > 12 && d <= 12) [m, d] = [d, m];
      const date = new Date(y, m - 1, d);
      if (date.getMonth() !== m - 1 || date > limit || date < oldest) return;
      if (!best || date > best) best = date;
    };
    rows.forEach(({ text }) => {
      for (const m of text.matchAll(/(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g)) add(+m[1], +m[2], +m[3]);
      for (const m of text.matchAll(/(?<![\d/.-])(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/g)) add(+m[4], +m[3], +m[1]);
      for (const m of text.matchAll(/(?<!\d)(\d{1,2})[ -]?([a-z]{3})[a-z]*\.?[ ,-]*(\d{4}|\d{2})(?![\d:])/gi)) {
        const month = MONTHS[m[2].toLowerCase()];
        if (month) add(+m[3], month, +m[1]);
      }
    });
    if (!best) return null;
    return `${best.getFullYear()}-${String(best.getMonth() + 1).padStart(2, '0')}-${String(best.getDate()).padStart(2, '0')}`;
  }

  function findStore(rows) {
    // the date is sometimes printed on the same row, to the right of the name
    const noDate = text => text.replace(/\s+\d{1,2}[ /.-]([a-z]{3,}|\d{1,2})[ /.-]+\d{2,4}.*$/i, '');
    const candidates = rows.slice(0, 8).map((row, i) => ({ ...row, text: noDate(row.text), i })).filter(({ text }) => {
      const letters = (text.match(/\p{L}/gu) || []).length;
      const digits = (text.match(/\d/g) || []).length;
      return letters >= 3 && letters > digits * 2 && !NOT_STORE.test(text.toLowerCase()) && !amounts(text).length;
    }).slice(0, 4);
    if (!candidates.length) return null;
    const tallest = candidates.reduce((a, b) => (b.h > a.h ? b : a));
    let row = tallest.h > candidates[0].h * 1.25 ? tallest : candidates[0];
    const word = text => (text.toLowerCase().match(/\p{L}{4,}/u) || [''])[0];
    // a logo is often misread ("FFRANK"): trust the same name printed in plain text below it
    const logo = word(row.text);
    const printed = candidates.find(c => c.i > row.i && word(c.text) && word(c.text) !== logo && logo.includes(word(c.text)));
    let text = printed ? printed.text : row.text;
    if (!printed) {
      // a name in capitals split over two lines: FARMER'S / DAUGHTERS
      const caps = t => t === t.toUpperCase() && !COMPANY.test(t);
      const near = d => candidates.find(c => c.i === row.i + d);
      const joins = (a, b, single) => a && b && caps(a.text) && caps(b.text) && !/\s/.test(single.text.trim())
        && Math.min(a.h, b.h) / Math.max(a.h, b.h) > 0.55 && word(a.text) !== word(b.text);
      if (joins(row, near(1), near(1) || row)) text = row.text + ' ' + near(1).text;
      else if (joins(near(-1), row, near(-1) || row)) text = near(-1).text + ' ' + row.text;
    }
    const name = text.replace(/\s+/g, ' ')
      .replace(COMPANY, '')
      .replace(/^[^\p{L}\d]+|[^\p{L}\d)!]+$/gu, '');
    if (name.length < 2) return null;
    return name === name.toUpperCase() && name.length > 4
      ? name.toLowerCase().replace(/(^|[\s&.-])\p{L}/gu, c => c.toUpperCase()) : name;
  }

  // Products are returned only when their prices add up to the total or subtotal
  function findItems(rows, lines, total) {
    if (!total) return [];
    const end = rows.findIndex(r => /\b(sub ?-?totale?|totale?|tot|balance|amount due)\b/i.test(r.text)
      && !/\biva\b.*\b(prezzo|importo)\b/i.test(r.text));
    const body = rows.slice(0, end < 0 ? rows.length : end);
    const targets = [total];
    rows.forEach((r, i) => {
      if (!/\b(sub ?-?totale?|parziale)\b/i.test(r.text)) return;
      const found = amounts(r.text);
      targets.push(...(found.length ? found : amounts(rows[i + 1]?.text || '')));
    });
    const matches = sum => targets.some(x => Math.abs(sum - x) < 0.015);
    const clean = text => {
      let name = text.replace(/\s+/g, ' ').replace(/ ?@.*$/, '').replace(/[ $€£]*\d+[.,]\d{2}.*$/, '').replace(/ \d+([.,]\d+)? ?%.*$/, '').trim();
      name = name.replace(/^\d{6,} ?/, ''); // barcode
      let qty = 1, m;
      if ((m = name.match(/^(\d{1,2}) ?[x×]? (?=\p{L}|\()/iu)) || (m = name.match(/ [x×]? ?(\d{1,2})$/i))) { qty = +m[1]; name = name.replace(m[0], ''); }
      name = name.replace(/^[^\p{L}\d(]+|[^\p{L}\d)]+$/gu, '');
      return qty > 1 ? `${qty} × ${name}` : name;
    };
    const named = text => /\p{L}{3,}/u.test(text) && !/\b(each|cad)\b/i.test(text);
    const sumOf = list => list.reduce((s, x) => s + x.price, 0);

    const byRow = [];
    let discount = 0, above = '';
    body.forEach(({ text }) => {
      const found = amounts(text.replace(/-(?=\s?\d+[.,]\d)/g, ' ')), last = found[found.length - 1], title = above;
      above = !last && named(text) ? text : '';
      if (!last) return;
      if (/-\s?[$€£]?\s?\d/.test(text) && NOT_TOTAL.test(text.toLowerCase())) { discount += last; return; }
      if (named(text) && !TOTAL_RULES.some(([, re]) => re.test(text.toLowerCase()))) byRow.push({ name: clean(text), price: last });
      // name on one row, "2 X 5,99  11,98" on the next
      else if (title && /^\W*\d{1,3} ?[x×*]/i.test(text)) byRow.push({ name: (parseInt(text.replace(/^\D+/, ''), 10) > 1 ? parseInt(text.replace(/^\D+/, ''), 10) + ' × ' : '') + clean(title), price: last });
      else if (/=/.test(text) && byRow.length) byRow[byRow.length - 1].price = last; // "4 x $55.00 = $220.00"
    });
    if (byRow.length && matches(sumOf(byRow) - discount)) return byRow.filter(x => x.name);

    // curved paper: rows do not line up, but names and prices keep the same order
    const sorted = [...lines].sort((a, b) => a.y - b.y);
    const stop = sorted.find(l => /\b(sub ?-?totale?|totale?|balance|amount due)\b/i.test(l.text));
    const prices = sorted.filter(l => (!stop || l.y < stop.y - stop.h / 2) && /^[$€£]?\s?\d[\d.,' ]*[.,]\d{2}$/.test(l.text.trim()) && l.x > 0.4 && amounts(l.text).length);
    for (let start = 0; start < Math.min(3, prices.length); start++) {
      let sum = 0;
      for (let i = start; i < prices.length; i++) {
        sum += amounts(prices[i].text)[0];
        if (!matches(sum)) continue;
        const run = prices.slice(start, i + 1), pitch = run.length > 1 ? (run[run.length - 1].y - run[0].y) / (run.length - 1) : run[0].h * 1.5;
        const names = sorted.filter(l => l.x + l.w / 2 < run[0].x && named(l.text) && !/^\W*[+(]/.test(l.text)
          && !TOTAL_RULES.some(([, re]) => re.test(l.text.toLowerCase())) && !NOT_TOTAL.test(l.text.toLowerCase()) && !/\d{1,2}[/.-]\d{1,2}[/.-]\d{2}/.test(l.text)
          && l.y > run[0].y - pitch * 1.5 && l.y < run[run.length - 1].y + pitch * 1.5);
        if (run.length > 1 && names.length === run.length) return names.map((l, k) => ({ name: clean(l.text), price: amounts(run[k].text)[0] })).filter(x => x.name);
      }
    }
    return [];
  }

  // "$" alone is ambiguous, so it needs an explicit code or an Australian marker
  function findCurrency(rows) {
    const all = rows.map(r => r.text).join('\n').toLowerCase();
    if (/\baud\b|a\$|\ba\.?b\.?n\b|\beftpos\b/.test(all)) return 'AUD';
    const code = all.match(/\b(eur|usd|gbp|chf|cad|jpy|dkk|sek|nok)\b/);
    if (code) return code[1].toUpperCase();
    if (/€|\beuro\b|p\.? ?iva|partita iva|\bp\.? ?i\.? ?:? ?\d{11}\b|documento commerciale/.test(all)) return 'EUR';
    return all.includes('£') ? 'GBP' : null;
  }

  function parseOne(lines, today) {
    const rows = toRows(lines);
    const total = findTotal(rows);
    let items = findItems(rows, lines, total);
    // creased paper: retry with other tilts, the sum tells which one is right
    for (const extra of [-0.015, 0.015, -0.03, 0.03, -0.05, 0.05, -0.07, 0.07]) {
      if (items.length) break;
      const retry = findItems(toRows(lines, extra), lines, total);
      if (retry.length > 1) items = retry;
    }
    return { store: findStore(rows), date: findDate(rows, today), total, currency: findCurrency(rows), items };
  }

  // Bill and card slip side by side in one photo: each side must have its own date and total
  function splitReceipts(lines, today) {
    const complete = part => {
      if (part.length < 10) return false;
      const rows = toRows(part);
      return findDate(rows, today) && findTotal(rows) && rows.some(r => /\b(totale?|balance)\b/i.test(r.text));
    };
    let best = null;
    for (let x = 0.25; x <= 0.75; x += 0.01) {
      const crossing = lines.filter(l => l.x < x - 0.01 && l.x + l.w > x + 0.01).length;
      if (crossing > 1 || (best && crossing >= best.crossing)) continue;
      const left = lines.filter(l => l.x + l.w / 2 < x), right = lines.filter(l => l.x + l.w / 2 >= x);
      if (complete(left) && complete(right)) best = { crossing, parts: [left, right] };
    }
    return best && best.parts;
  }

  // "paid" is set when the photo also shows a card slip for a different amount (a shared bill)
  function parse(lines, today = new Date()) {
    lines = lines || [];
    const parts = splitReceipts(lines, today);
    if (!parts) return { ...parseOne(lines, today), paid: null };
    const slip = part => part.filter(l => CARD_SLIP.test(l.text)).length;
    const [bill, card] = [...parts].sort((a, b) => slip(a) - slip(b)).map(part => parseOne(part, today));
    const paid = slip(parts[0]) !== slip(parts[1]) && card.total !== bill.total ? card.total : null;
    return { ...bill, currency: bill.currency || card.currency, paid };
  }
  return { parse };
})();
if (typeof module !== 'undefined') module.exports = ReceiptParser;
