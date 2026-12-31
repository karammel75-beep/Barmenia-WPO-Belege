'use strict';
// Liest Datum und Gesamtbetrag aus Foto oder PDF eines Belegs.
// Alles läuft auf dem Gerät: Texterkennung mit Tesseract.js (vendor/tesseract, Apache-2.0),
// bei PDFs mit Textebene direkt über pdf.js. Es wird nichts an einen fremden Dienst geschickt.
(function (root) {
  // ---------- Text → Datum / Betrag ----------
  const MONATE = {
    jan: 1, januari: 1, january: 1, januar: 1, jän: 1,
    feb: 2, februari: 2, february: 2, februar: 2, peb: 2,
    mar: 3, mär: 3, maret: 3, march: 3, märz: 3, maerz: 3,
    apr: 4, april: 4,
    mei: 5, may: 5, mai: 5,
    jun: 6, juni: 6, june: 6,
    jul: 7, juli: 7, july: 7,
    agu: 8, agt: 8, ags: 8, agus: 8, agustus: 8, aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    okt: 10, oct: 10, oktober: 10, october: 10,
    nov: 11, nop: 11, november: 11, nopember: 11,
    des: 12, dec: 12, dez: 12, desember: 12, december: 12, dezember: 12,
  };
  const monat = w => MONATE[w.toLowerCase().replace(/\.$/, '')] || MONATE[w.toLowerCase().slice(0, 3)] || 0;
  const MON_RE = '(januari|january|januar|jan|februari|february|februar|feb|peb|maret|march|märz|maerz|mar|mär|april|apr|mei|may|mai|juni|june|jun|juli|july|jul|agustus|august|agus|agu|agt|ags|aug|september|sept|sep|oktober|october|okt|oct|nopember|november|nov|nop|desember|december|dezember|des|dec|dez)\\.?';

  const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  function validDate(y, m, d) {
    if (y < 100) y += 2000;
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1) return null;
    return iso(y, m, d);
  }

  // Alle Datumsangaben einer Zeile mit Position
  function datesInLine(line) {
    const out = [];
    const push = (m, v) => { if (v) out.push({ iso: v, start: m.index, end: m.index + m[0].length }); };
    let m;
    const reIso = /\b(20\d{2})[./-](\d{1,2})[./-](\d{1,2})\b/g;
    while ((m = reIso.exec(line))) push(m, validDate(+m[1], +m[2], +m[3]));
    const reNum = /\b(\d{1,2})\s?[./-]\s?(\d{1,2})\s?[./-]\s?(\d{4}|\d{2})(?!\d)/g;
    while ((m = reNum.exec(line))) {
      if (out.some(o => m.index >= o.start && m.index < o.end)) continue;
      const a = +m[1], b = +m[2], y = +m[3];
      // Tag zuerst (Indonesien, Europa); nur wenn das nicht geht, Monat zuerst (USA)
      push(m, validDate(y, b, a) || (a <= 12 ? validDate(y, a, b) : null));
    }
    const reTxt = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s./-]*${MON_RE}[\\s./,-]*(\\d{4}|\\d{2})(?!\\d)`, 'gi');
    while ((m = reTxt.exec(line))) push(m, validDate(+m[3], monat(m[2]), +m[1]));
    const reUs = new RegExp(`\\b${MON_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'gi');
    while ((m = reUs.exec(line))) push(m, validDate(+m[3], monat(m[1]), +m[2]));
    return out;
  }

  const DATE_GOOD = /(tanggal|tgl|date|datum|tanggal\s*transaksi|tgl\.?\s*trans|invoice|faktur|kwitansi|nota|receipt|visit|kunjungan|periksa|pelayanan|behandlung|rechnung)/i;
  const DATE_BAD = /(lahir|birth|dob|geb\.?|geboren|exp|kadaluarsa|kedaluwarsa|valid|berlaku|jatuh\s*tempo|due|fällig|cetak|print|dicetak|umur|usia|age)/i;

  function findDate(lines, today) {
    const t = today ? new Date(today + 'T12:00:00Z') : new Date();
    const max = new Date(t.getTime() + 2 * 864e5).toISOString().slice(0, 10);
    const min = new Date(t.getTime() - 3 * 365 * 864e5).toISOString().slice(0, 10);
    let best = null;
    lines.forEach((line, i) => {
      for (const d of datesInLine(line)) {
        if (d.iso > max || d.iso < min) continue;
        let score = 0;
        const prev = i > 0 ? lines[i - 1] : '';
        if (DATE_GOOD.test(line) || (!DATE_GOOD.test(line) && DATE_GOOD.test(prev) && datesInLine(prev).length === 0)) score += 5;
        if (DATE_BAD.test(line)) score -= 10;
        score -= i * 0.05; // weiter oben ist wahrscheinlicher das Rechnungsdatum
        if (!best || score > best.score) best = { iso: d.iso, score };
      }
    });
    return best && best.score > -5 ? best.iso : null;
  }

  // "1.250.000" "1,250,000.00" "350.000,-" "12,50" → Zahl
  function parseNumber(s) {
    s = s.replace(/[,.]\s*-+$/, '').replace(/\s/g, '');
    const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
    if (lastDot >= 0 && lastComma >= 0) {
      const dec = lastDot > lastComma ? '.' : ',';
      const thou = dec === '.' ? ',' : '.';
      s = s.split(thou).join('').replace(dec, '.');
    } else if (lastDot >= 0 || lastComma >= 0) {
      const sep = lastDot >= 0 ? '.' : ',';
      const parts = s.split(sep);
      if (parts.length > 2 || (parts[parts.length - 1].length === 3 && parts[0].length <= 3)) s = parts.join('');
      else if (parts[parts.length - 1].length <= 2) s = parts.slice(0, -1).join('') + '.' + parts[parts.length - 1];
      else s = parts.join('');
    }
    const n = parseFloat(s);
    return isNaN(n) ? null : n;
  }

  const CUR_RE = /(rp\.?|idr|eur|€|usd|us\$|sgd|s\$|\$)/i;
  const curCode = c => {
    c = (c || '').toLowerCase().replace(/\.$/, '');
    if (c === 'rp' || c === 'idr') return 'IDR';
    if (c === 'eur' || c === '€') return 'EUR';
    if (c === 'sgd' || c === 's$') return 'SGD';
    if (c === 'usd' || c === 'us$' || c === '$') return 'USD';
    return null;
  };

  function amountsInLine(line) {
    // Datumsangaben und Uhrzeiten entfernen, damit sie nicht als Betrag gelten
    let clean = line;
    for (const d of datesInLine(line).sort((a, b) => b.start - a.start)) clean = clean.slice(0, d.start) + ' '.repeat(d.end - d.start) + clean.slice(d.end);
    clean = clean.replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, ' ');
    const out = [];
    const re = /(?:(rp\.?|idr|eur|€|usd|us\$|sgd|s\$|\$)\s*)?(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(\s*[,.]\s*-+)?(\s*(?:€|eur|idr))?/gi;
    let m;
    while ((m = re.exec(clean))) {
      const raw = m[2];
      const before = clean[m.index - 1] || '';
      if (/[\w/]/.test(before) && !m[1]) continue; // Teil eines Wortes oder einer Nummer (z. B. INV/2024/0012)
      const digits = raw.replace(/\D/g, '');
      const hasSep = /[.,]\d{3}/.test(raw);
      const cur = curCode(m[1]) || curCode((m[4] || '').trim());
      if (!hasSep && !cur && digits.length > 7) continue; // Telefon-, Rechnungs- oder Kartennummer
      const v = parseNumber(raw + (m[3] || ''));
      if (v == null || v <= 0) continue;
      out.push({ value: v, cur, hasSep });
    }
    return out;
  }

  const TOTAL_KEYS = [
    [12, /(grand\s*total|total\s*(bayar|tagihan|pembayaran|biaya|harga|akhir|keseluruhan|semua|amount|due|payable|to\s*pay)|jumlah\s*(tagihan|bayar|pembayaran|yang\s*(harus\s*)?dibayar|total)|(uang\s*)?sejumlah|(yang\s*)?harus\s*dibayar|amount\s*(due|payable|paid)|balance\s*due|net\s*total|gesamtbetrag|rechnungsbetrag|endbetrag|zu\s*zahlen|zahlbetrag)/i],
    [9, /(^|[^a-z])(total|jumlah|summe|gesamt|netto|tagihan|totaal|amount|bayar)([^a-z]|$)/i],
    [4, /(sub\s*-?\s*total|zwischensumme)/i],
  ];
  const AMOUNT_BAD = /(kembali|kembalian|change|tunai|cash|diskon|discount|potongan|rabatt|ppn|pajak|tax|mwst|ust|vat|service\s*charge|admin|qty|jml\s*item|items?\b|total\s*item|deposit|dp\b|uang\s*muka|terbilang|poin|point|saldo|kartu|card|debit|kredit|credit|edc|bca|mandiri|bni|bri|ovo|gopay|dana\b|qris)/i;

  function findAmount(lines) {
    let best = null;
    lines.forEach((line, i) => {
      let prio = 0;
      for (const [p, re] of TOTAL_KEYS) if (re.test(line)) { prio = Math.max(prio, p); }
      if (/sub\s*-?\s*total/i.test(line)) prio = Math.min(prio, 4);
      if (!prio || AMOUNT_BAD.test(line)) return;
      let am = amountsInLine(line);
      if (!am.length && lines[i + 1] && !AMOUNT_BAD.test(lines[i + 1])) am = amountsInLine(lines[i + 1]);
      am = am.filter(a => a.hasSep || a.cur || a.value >= 1);
      if (!am.length) return;
      const top = am.reduce((a, b) => (b.value > a.value ? b : a));
      const score = prio * 1e3 + i; // gleiche Stufe: weiter unten gewinnt (Endsumme steht unten)
      if (!best || score > best.score || (Math.floor(score / 1e3) === Math.floor(best.score / 1e3) && top.value > best.value && i === best.line)) best = { ...top, score, line: i };
    });
    if (best) return best;
    // Kein Stichwort gefunden: größter Betrag mit Währungszeichen
    let fb = null;
    lines.forEach(line => {
      if (AMOUNT_BAD.test(line)) return;
      for (const a of amountsInLine(line)) if (a.cur && (!fb || a.value > fb.value)) fb = a;
    });
    return fb;
  }

  function detectCurrency(text) {
    const n = { IDR: 0, EUR: 0, USD: 0, SGD: 0 };
    const re = /(\brp\.?|\bidr\b|\beur\b|€|\busd\b|us\$|\bsgd\b|s\$)/gi;
    let m; while ((m = re.exec(text))) { const c = curCode(m[1]); if (c) n[c]++; }
    const top = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
    return top[1] ? top[0] : null;
  }

  // ---------- Person ----------
  const norm = w => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');
  function dist(a, b) { // Levenshtein
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  const NAME_LINE = /(nama|name|pasien|patient|patientin|atas\s*nama|a\.?\s*n\.?|tn\.|ny\.|nn\.|an\.|mr|mrs|ms|miss|herr|frau|kepada|customer|pelanggan)/i;
  // Welche der versicherten Personen steht auf dem Beleg? Nur Namensteile zählen, die nicht alle gemeinsam haben (z. B. den Vornamen).
  function findPerson(lines, persons) {
    if (!persons || persons.length < 1) return null;
    const toks = persons.map(p => [...new Set(p.split(/[\s,\-]+/).map(norm).filter(t => t.length >= 3))]);
    const count = {}; toks.flat().forEach(t => { count[t] = (count[t] || 0) + 1; });
    // OCR verwechselt in Namen oft 0/o, 1/l, 5/s
    const fixed = lines.map(l => l.replace(/[A-Za-z0-9]+/g, w => (/[A-Za-z]{2}/.test(w) ? w.replace(/[015]/g, c => ({ 0: 'o', 1: 'l', 5: 's' })[c]) : w)));
    const lineWords = fixed.map(l => l.split(/[^A-Za-zÀ-ÿ]+/).map(norm).filter(w => w.length >= 3));
    const scores = persons.map((p, i) => {
      let sc = 0;
      for (const t of toks[i]) {
        if (persons.length > 1 && count[t] === persons.length) continue; // gemeinsamer Familienname
        const ok = w => w === t || (t.length >= 5 && w.length >= 4 && dist(w, t) <= 1);
        lineWords.forEach((ws, li) => {
          const k = ws.findIndex(ok);
          if (k < 0) return;
          // Auf der Patientenzeile zählt der zuerst genannte Name am meisten (nicht z. B. der Versicherungsnehmer dahinter)
          sc = Math.max(sc, NAME_LINE.test(lines[li]) ? 3 + 1 / (k + 1) : 2);
        });
      }
      return sc;
    });
    const max = Math.max(...scores);
    if (!max || scores.filter(x => x === max).length > 1) return null;
    return persons[scores.indexOf(max)];
  }

  function parse(text, today, persons) {
    const lines = String(text || '').split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const date = findDate(lines, today);
    const am = findAmount(lines);
    const currency = (am && am.cur) || detectCurrency(text);
    let amount = am ? am.value : null;
    if (amount != null && currency === 'IDR') amount = Math.round(amount);
    return { date, amount, currency, person: findPerson(lines, persons) };
  }

  // ---------- Texterkennung ----------
  let workerP = null, idle = null;
  function base() { return new URL('vendor/tesseract/', document.baseURI).href; }
  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  async function worker() {
    clearTimeout(idle);
    if (!workerP) workerP = (async () => {
      if (!root.Tesseract) await loadScript(base() + 'tesseract.min.js');
      return root.Tesseract.createWorker(['ind', 'eng'], 1, {
        workerPath: base() + 'worker.min.js', corePath: base() + 'core', langPath: base() + 'lang',
        gzip: true, workerBlobURL: false,
      });
    })().catch(err => { workerP = null; throw err; });
    return workerP;
  }
  // Nach einer Minute ohne Arbeit den Speicher wieder freigeben (wichtig auf dem iPhone)
  function release() {
    clearTimeout(idle);
    idle = setTimeout(async () => { const p = workerP; workerP = null; if (p) (await p.catch(() => null))?.terminate(); }, 60e3);
  }

  // Bild für die Erkennung vorbereiten: Graustufen, sinnvolle Größe
  async function prepare(src) {
    let bmp = src;
    if (src instanceof Blob) {
      try { bmp = await createImageBitmap(src); }
      catch { bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(src); }); }
    }
    const w0 = bmp.width, h0 = bmp.height;
    const sc = Math.min(2400 / Math.max(w0, h0), Math.max(1, 1400 / Math.max(w0, h0)));
    const c = document.createElement('canvas'); c.width = Math.round(w0 * sc); c.height = Math.round(h0 * sc);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.filter = 'grayscale(1) contrast(1.3)';
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return c;
  }

  async function ocrImage(src) {
    const w = await worker();
    try {
      const { data } = await w.recognize(await prepare(src));
      return data.text || '';
    } finally { release(); }
  }

  // PDF: zuerst die eingebettete Textebene, nur bei gescannten PDFs die Erkennung
  async function pdfText(doc) {
    let text = '';
    for (let p = 1; p <= Math.min(doc.numPages, 3); p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const rows = [];
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        const y = it.transform[5], x = it.transform[4];
        let r = rows.find(r => Math.abs(r.y - y) < Math.max(3, (it.height || 10) * 0.5));
        if (!r) rows.push(r = { y, items: [] });
        r.items.push({ x, s: it.str });
      }
      rows.sort((a, b) => b.y - a.y);
      text += rows.map(r => r.items.sort((a, b) => a.x - b.x).map(i => i.s).join(' ')).join('\n') + '\n';
    }
    return text;
  }

  // file: { blob, type }, helpers: { openPdf, renderPdfPage, closePdf }
  async function read(file, helpers, today, persons) {
    let text = '';
    if (file.type === 'application/pdf') {
      const doc = await helpers.openPdf(file.blob);
      try {
        text = await pdfText(doc).catch(() => '');
        if (text.replace(/\s/g, '').length < 30) text = await ocrImage(await helpers.renderPdfPage(doc, 1, 2000));
      } finally { helpers.closePdf && helpers.closePdf(doc); }
    } else {
      text = await ocrImage(file.blob);
    }
    return { ...parse(text, today, persons), text };
  }

  root.BelegOCR = { read, parse, parseNumber };
  if (typeof module !== 'undefined') module.exports = root.BelegOCR;
})(typeof window !== 'undefined' ? window : globalThis);
