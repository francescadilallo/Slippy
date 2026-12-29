const test = require('node:test');
const assert = require('node:assert');
const { parse } = require('../docs/receipt-parser.js');
const today = new Date(2026, 11, 28);
// "label | amount" = two separate text blocks on the same row; a leading # = large print
const receipt = s => s.trim().split('\n').flatMap((row, i) => row.trim().split('|').map((text, j) => ({
  text: text.replace('#', '').trim(), x: j ? 0.75 : 0.05, y: i * 0.03 + j * 0.002, w: 0.2, h: text.includes('#') ? 0.03 : 0.018 })));
const check = (name, s, want) => test(name, () => {
  const found = parse(receipt(s), today);
  assert.deepStrictEqual(Object.fromEntries(Object.keys(want).map(k => [k, found[k]])), want);
});

check('supermercato italiano', `
  #ESSELUNGA S.P.A.
  VIA GIAMBOLOGNA 1 20096 PIOLTELLO
  P.IVA 04916380159
  DOCUMENTO COMMERCIALE
  di vendita o prestazione
  DESCRIZIONE | IVA | PREZZO(€)
  PASTA BARILLA | 4,00% | 1,89
  OLIO EVO | 4,00% | 8,90
  SUBTOTALE | 10,79
  SCONTO | -0,79
  TOTALE COMPLESSIVO | 10,00
  di cui IVA | 0,38
  Pagamento contante | 20,00
  Resto | 10,00
  27-12-2026 18:42`, { store: 'Esselunga', date: '2026-12-27', total: 10, currency: 'EUR' });

check('supermercato australiano', `
  #Woolworths
  1234 GEORGE ST SYDNEY NSW 2000
  TAX INVOICE ABN 88 000 014 675
  Milk 2L | 3.10
  Bread | 4.50
  3 SUBTOTAL | $7.60
  TOTAL | $7.60
  GST INCLUDED IN TOTAL | $0.41
  EFTPOS | $7.60
  CHANGE | $0.00
  05/11/2026 08:15`, { store: 'Woolworths', date: '2026-11-05', total: 7.6, currency: 'AUD' });

check('bar australiano, total inc GST e mese scritto', `
  THE GROUNDS OF ALEXANDRIA PTY LTD
  Shop 7A, 2 Huntley Street
  14 Oct 2026 09:12
  Flat White | 5.50
  Avo Toast | 1,019.00
  Total (inc GST) | $1,024.50
  GST | $93.14
  VISA | $1,024.50`, { store: 'The Grounds Of Alexandria', date: '2026-10-14', total: 1024.5, currency: null });

check('importo sulla riga dopo, data con anno a due cifre', `
  Trattoria da Mario
  Tel 02 1234567
  2 Coperti | 4,00
  TOTALE EURO
  1.234,50
  Scade il 31/12/2027
  12/10/26 21:30`, { store: 'Trattoria da Mario', date: '2026-10-12', total: 1234.5, currency: 'EUR' });

check('senza etichetta il totale resta vuoto', `
  Bar Sport
  Caffe | 1,20
  Brioche | 1,50`, { store: 'Bar Sport', date: null, total: null, currency: null });

check('nome del titolare sotto il negozio, "Total for 3 items"', `
  BAR CENTRALE
  #di Rossi Mario & C. S.N.C.
  P.I. 01234567890
  Total for 3 items: | 20,35
  27/12/2026 08:11`, { store: 'Bar Centrale', date: '2026-12-27', total: 20.35, currency: 'EUR' });

test('foto storta: ogni etichetta resta con il suo importo', () => {
  const rows = [['Trattoria Da Gino'], ['CARBONARA', '13,00'], ['TIRAMISU', '6,50'], ['TOTALE EURO', '42,00'], ['Carta di credito', '42,00'], ['24/12/26']];
  for (const slope of [-0.12, -0.05, 0.05, 0.12]) {
    const lines = rows.flatMap((row, i) => row.map((text, j) => {
      const x = j ? 0.75 : 0.1, w = j ? 0.1 : 0.3;
      return { text, x, w, h: 0.02, y: 0.2 + i * 0.03 + slope * (x + w / 2), slope, page: 0 };
    }));
    const { total, store } = parse(lines, today);
    assert.deepStrictEqual({ total, store }, { total: 42, store: 'Trattoria Da Gino' }, `pendenza ${slope}`);
  }
});

check('Balance, nome su due righe, prodotti con quantità', `
  BLUE STEAKHOUSE
  MIDTOWN
  A.B.N. = 11 222 333 444
  DATE: 29/07/2026 | TIME: 10:21 PM
  Sweet Potato Fries 2 | 26.00
  Scotch Fillet 300G 1 | 59.00
  Subtotal: | $85.00
  Balance: | $85.00
  Total Includes: GST of | $7.73`, { store: 'Blue Steakhouse Midtown', date: '2026-07-29', total: 85, currency: 'AUD',
  items: [{ name: '2 × Sweet Potato Fries', price: 26 }, { name: 'Scotch Fillet 300G', price: 59 }] });

check('$ letto come 8, supplemento', `
  Pizzeria Sole
  ABN: 11 222 333 444
  1 Margherita (Serve) | $35.90
  3 Coke No Sugar (glass) | $15.00
  Sub Total: $50.90
  Surcharge (15.0%) $ 7.64
  Total (inc GST): 858.54
  26-07-2026`, { store: 'Pizzeria Sole', total: 58.54, items: [{ name: 'Margherita (Serve)', price: 35.9 }, { name: '3 × Coke No Sugar (glass)', price: 15 }] });

check('un vero totale che inizia per 8 non si tocca', `
  Hotel Mare
  Camera | €700.00
  Cena | €136.00
  TOTALE | €836.00`, { total: 836 });

check('lo sconto conta nella somma', `
  Conad
  PASTA 4% | 1,89
  OLIO EVO 4% | 8,90
  SCONTO | -0,79
  TOTALE COMPLESSIVO | 10,00`, { total: 10, items: [{ name: 'PASTA', price: 1.89 }, { name: 'OLIO EVO', price: 8.9 }] });

check('se la somma non torna i prodotti restano vuoti', `
  Bar Sport
  Caffe | 1,20
  Brioche | 1,50
  TOTALE | 9,90`, { total: 9.9, items: [] });

test('conto e ricevuta della carta nella stessa foto', () => {
  const side = (s, x0) => receipt(s).map(l => ({ ...l, x: x0 + l.x * 0.4, w: l.w * 0.4 }));
  const card = side(`
    PAYMENT SOLUTIONS
    CEDAR BAR
    Cardholder Receipt
    22.07.2026 | 22:38
    AID: | A0000000041010
    Auth. Code: | 252739
    EFT AUD: | 92.50
    Surcharge AUD: | 1.30
    TOTAL EFT AUD: | 93.80
    TOTAL EFT EUR: | 59.62`, 0.02);
  const bill = side(`
    Cedar Melbourne
    A.B.N. = 11 222 333 444
    DATE: 22/07/2026
    Rose Btl | 72.00
    Beverage Total | $72.00
    Banquet | 483.00
    Food Total | $483.00
    Subtotal: | $555.00
    Balance: | $555.00`, 0.55);
  const { store, total, paid, currency } = parse([...card, ...bill], today);
  assert.deepStrictEqual({ store, total, paid, currency }, { store: 'Cedar Melbourne', total: 555, paid: 93.8, currency: 'AUD' });
});

test('nessun testo', () => assert.deepStrictEqual(parse([], today), { store: null, date: null, total: null, currency: null, items: [], paid: null }));

// A long Tezenis receipt: curved paper leaves the total just above its label
const tezenis = tilt => [
  ['TEZENIS', .3, .01, .4, .02], ['8058846761489 SLIP MICRO TAGLIO VIVO', .07, .10, .55, .008], ['2 X 5,99', .08, .115, .13, .008], ['11,98 A', .83, .115, .1, .008],
  ['8058846761555 CALZE LUNGHE', .07, .13, .5, .008], ['1 X 14,38', .08, .145, .13, .008], ['14,38 A', .83, .145, .1, .008],
  ['DEDUZIONE', .08, .16, .15, .008], ['-2,40', .85, .16, .09, .008], ['Sacchetto piccolo', .07, .175, .26, .008], ['0,20 A', .84, .175, .11, .008],
  ['TOTALE COMPLESSIVO', .07, .195, .36, .014], ['24,16', .84, .195 - tilt, .11, .014], ['DI CUI IVA', .07, .215, .2, .008], ['4,36', .86, .215, .09, .008],
  ['PAGAMENTO ELETTRONICO', .07, .23, .42, .008], ['24,16', .84, .23, .11, .008], ['IMPORTO PAGATO', .07, .245, .28, .008], ['24,16', .84, .245, .11, .008], ['29-12-2026 17:20', .07, .27, .3, .008],
].map(([text, x, y, w, h]) => ({ text, x, y, w, h, slope: 0 }));
test('the VAT under the total is never the total', () => {
  for (const tilt of [0, .008, .01, .012, .015]) assert.equal(parse(tezenis(tilt), new Date(2026, 11, 30)).total, 24.16, 'tilt ' + tilt);
});
test('products with quantity and price on the row below the name', () => {
  assert.deepEqual(parse(tezenis(0), new Date(2026, 11, 30)).items, [
    { name: '2 × SLIP MICRO TAGLIO VIVO', price: 11.98 }, { name: 'CALZE LUNGHE', price: 14.38 }, { name: 'Sacchetto piccolo', price: .2 }]);
});
