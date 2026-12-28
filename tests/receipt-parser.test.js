const test = require('node:test');
const assert = require('node:assert');
const { parse } = require('../docs/receipt-parser.js');
const today = new Date(2026, 11, 28);
// "label | amount" = two separate text blocks on the same row; a leading # = large print
const receipt = s => s.trim().split('\n').flatMap((row, i) => row.trim().split('|').map((text, j) => ({
  text: text.replace('#', '').trim(), x: j ? 0.75 : 0.05, y: i * 0.03 + j * 0.002, w: 0.2, h: text.includes('#') ? 0.03 : 0.018 })));
const check = (name, s, want) => test(name, () => assert.deepStrictEqual(parse(receipt(s), today), want));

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

test('nessun testo', () => assert.deepStrictEqual(parse([], today), { store: null, date: null, total: null, currency: null }));
