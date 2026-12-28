// Turns recognised text lines ({text, x, y, w, h}, origin top-left) into store, date, total and currency.
const ReceiptParser = (() => {
  const AMOUNT = /(?<![\d.,/:-])(\d{1,3}(?:[.,' ]\d{3})+|\d+) ?[.,] ?(\d{2})(?![\d%]|[.,/:-]\d| ?%)/g;
  const TOTAL_RULES = [
    [100, /\btotale complessivo\b/],
    [95, /\b(grand total|amount due|balance due|total due|total payable|total to pay|importo pagato|totale pagato|da pagare|totale (euro|eur|documento|scontrino)|total aud)\b|\btotale? ?[€$]/],
    [80, /\b(totale?|tot)\b/],
    [60, /\b(eftpos|purchase|bancomat|visa|mastercard|amex|carta|pagamento elettronico|importo|amount)\b/],
  ];
  const NOT_TOTAL = /\b(sub ?-?totale?|parziale|sconto|sconti|discount|saved|savings?|risparmi\w*|resto|change|contant\w*|cash|articoli|pezzi|items|punti|points|rounding|arrotondamento)\b/;
  const TAX = /\b(iva|gst|vat|tax|imposta)\b/;
  const TOTAL_INCL_TAX = /^\W*totale? *\(?(inc|incl|including|iva inclusa)\b/;
  const MONTHS = { jan:1, gen:1, feb:2, mar:3, apr:4, may:5, mag:5, jun:6, giu:6, jul:7, lug:7, aug:8, ago:8, sep:9, set:9, oct:10, ott:10, nov:11, dec:12, dic:12 };
  const NOT_STORE = /\b(via|viale|piazza|corso|largo|strada|street|road|avenue|rd|ave|hwy|highway|level|shop|nsw|vic|qld|act|tas|p\.? ?iva|partita iva|c\.? ?f\.?|abn|acn|tel|telefono|phone|ph|fax|www|http|documento|commerciale|vendita|prestazione|tax invoice|invoice|receipt|scontrino|ricevuta|welcome|benvenut\w*|thank|grazie|cassa|operatore|served|customer|copy|table|tavolo|order|ordine|date|data|time|euro?)\b|@|\.(it|com|au)\b/;

  function toRows(lines) {
    const rows = [];
    [...lines].sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2)).forEach(l => {
      const mid = l.y + l.h / 2;
      const row = rows[rows.length - 1];
      if (row && Math.abs(mid - row.mid) < Math.min(l.h, row.h) * 0.6) row.parts.push(l);
      else rows.push({ mid, h: l.h, parts: [l] });
    });
    return rows.map(r => ({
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
      if (NOT_TOTAL.test(low)) return;
      if (TAX.test(low) && !TOTAL_INCL_TAX.test(low)) return;
      const rule = TOTAL_RULES.find(([, re]) => re.test(low));
      if (!rule) return;
      let found = amounts(row.text);
      const next = rows[i + 1]?.text || '';
      if (!found.length && !/[a-z]{4,}/i.test(next)) found = amounts(next);
      if (!found.length) return;
      const amount = found[found.length - 1];
      if (!best || rule[0] > best.score || (rule[0] === best.score && amount > best.amount)) best = { score: rule[0], amount };
    });
    return best ? best.amount : null;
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
    const candidates = rows.slice(0, 8).filter(({ text }) => {
      const letters = (text.match(/\p{L}/gu) || []).length;
      const digits = (text.match(/\d/g) || []).length;
      return letters >= 3 && letters > digits * 2 && !NOT_STORE.test(text.toLowerCase()) && !amounts(text).length;
    }).slice(0, 4);
    if (!candidates.length) return null;
    const tallest = candidates.reduce((a, b) => (b.h > a.h ? b : a));
    const row = tallest.h > candidates[0].h * 1.25 ? tallest : candidates[0];
    const name = row.text.replace(/\s+/g, ' ')
      .replace(/[\s,-]*\b(s\.? ?r\.? ?l|s\.? ?p\.? ?a|s\.? ?n\.? ?c|s\.? ?a\.? ?s|pty\.? ?ltd|ltd|limited)\b\.?.*$/i, '')
      .replace(/^[^\p{L}\d]+|[^\p{L}\d)!]+$/gu, '');
    if (name.length < 2) return null;
    return name === name.toUpperCase() && name.length > 4
      ? name.toLowerCase().replace(/(^|[\s&.-])\p{L}/gu, c => c.toUpperCase()) : name;
  }

  // "$" alone is ambiguous, so it needs an explicit code or an Australian marker
  function findCurrency(rows) {
    const all = rows.map(r => r.text).join('\n').toLowerCase();
    if (/\baud\b|a\$|\babn\b|\beftpos\b/.test(all)) return 'AUD';
    const code = all.match(/\b(eur|usd|gbp|chf|cad|jpy|dkk|sek|nok)\b/);
    if (code) return code[1].toUpperCase();
    if (/€|\beuro\b|p\.? ?iva|partita iva/.test(all)) return 'EUR';
    return all.includes('£') ? 'GBP' : null;
  }

  function parse(lines, today = new Date()) {
    const rows = toRows(lines || []);
    return { store: findStore(rows), date: findDate(rows, today), total: findTotal(rows), currency: findCurrency(rows) };
  }
  return { parse };
})();
if (typeof module !== 'undefined') module.exports = ReceiptParser;
