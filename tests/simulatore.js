// Eseguito dentro l'app nel simulatore: disegna uno scontrino e lo fa leggere ad Apple Vision
const c = document.createElement('canvas'); c.width = 900; c.height = 1200;
const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 900, 1200); g.fillStyle = '#111';
const row = (y, left, right, size = 34) => { g.font = size + 'px Courier'; g.textAlign = 'left'; g.fillText(left, 60, y); g.textAlign = 'right'; if (right) g.fillText(right, 840, y); };
row(110, 'Coles', '', 80); row(180, '100 Miller St North Sydney NSW'); row(230, 'TAX INVOICE  ABN 45 004 189 708');
row(330, 'Milk 2L', '3.10'); row(380, 'Chicken breast', '14.25'); row(430, 'Olive oil', '35.00');
row(520, 'SUBTOTAL', '$52.35'); row(580, 'TOTAL', '$52.35', 48); row(640, 'GST INCLUDED IN TOTAL', '$4.76');
row(700, 'EFTPOS', '$52.35'); row(790, '05/11/2026  08:15');
finishOnboarding(); openManualEntry();
const dataUrl = c.toDataURL('image/jpeg', 0.9);
const { lines } = await Capacitor.Plugins.ReceiptScanner.recognize({ dataUrl });
applyPendingPhoto(dataUrl); fillFromScan(lines);
const v = id => document.getElementById(id).value;
const esito = JSON.stringify({ mn: v('mn'), mt: v('mt'), md: v('md'), plugins: Object.keys(Capacitor.Plugins), righe: lines.length, tab: document.body.classList.contains('native-tabs') });
// la schermata finale mostra la barra dei tab di iOS
setTimeout(() => {
  state.receipts = [35, 12, 48, 20].map((n, i) => ({ id: 'p' + i, storeName: 'Coles', category: 'groceries', totalAmount: n, date: localDateStr(new Date(Date.now() - i * 864e5)), createdAt: new Date().toISOString(), items: [] }));
  document.getElementById('toast').classList.remove('show');
  persist(); closeOverlay('oscanner'); gotoTab('r');
}, 200);
return esito;
