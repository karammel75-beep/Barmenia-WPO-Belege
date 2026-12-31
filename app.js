'use strict';
// Weltpolice Belege – alle Daten bleiben lokal in IndexedDB auf dem Gerät.

// ---------- Vorschläge ----------
// Anmerkung = welcher Arzt / welche Leistung (Arzttyp, Behandlung, Medikamente …)
const ANMERKUNG_VORSCHLAEGE = [
  'Allgemeinarzt / Hausarzt', 'Kinderarzt', 'HNO-Arzt', 'Hautarzt', 'Frauenarzt', 'Orthopäde', 'Internist',
  'Augenarzt', 'Zahnarzt', 'Kieferorthopäde / Zahnorthopäde',
  'Arztbesuch', 'Arztbesuch und Medikamente', 'Facharztbesuch', 'Kontrolluntersuchung',
  'Medikamente (Apotheke)', 'Laboruntersuchung', 'Röntgen / Ultraschall', 'MRT / CT',
  'Notaufnahme', 'Krankenhaus ambulant', 'Krankenhaus stationär',
  'Wundbehandlung und Naht', 'Verbandwechsel & Wundbehandlung', 'Fäden ziehen und Wundbehandlung',
  'Zahnreinigung (Prophylaxe)', 'Kariesbehandlung / Füllung', 'Inlay', 'Wurzelbehandlung',
  'Zahnextraktion', 'Zahnspange Kostenvoranschlag',
  'Kostenvoranschlag – Bitte um Genehmigung', 'Anzahlung (Teilbetrag) laut Kostenvoranschlag',
  'Kostenvoranschlag mit Anzahlung – Bitte um Genehmigung und Erstattung der Anzahlung', 'Restzahlung laut genehmigtem Kostenvoranschlag',
  'Augenarzt und Neuverschreibung', 'Brille / Kontaktlinsen',
  'Physiotherapie (ärztlich verordnet)', 'Impfung', 'Vorsorgeuntersuchung', 'Hilfsmittel', 'Krankentransport',
];
// Diagnose = was der Patient hat (Befund, Beschwerden), ohne Arzttyp
const DIAGNOSE_VORSCHLAEGE = [
  'Erkältung / grippaler Infekt', 'Halsschmerzen', 'Mandelentzündung', 'Fieber', 'Husten / Bronchitis',
  'Ohrenschmerzen / Mittelohrentzündung', 'Nasennebenhöhlenentzündung',
  'Magen-Darm-Infekt', 'Durchfall', 'Hautausschlag', 'Allergie', 'Insektenstich', 'Dengue-Verdacht',
  'Rückenschmerzen', 'Kopfschmerzen / Migräne', 'Unfall mit Verletzung', 'Nachbehandlung Verletzung',
  'Karies', 'Zahnschmerzen', 'Inlayverlust', 'Zahnfehlstellung (schiefe Zähne)', 'Zahnstein / Prophylaxe',
  'Sehschwäche / Kontrolle der Augen', 'Bindehautentzündung', 'Vorsorge ohne Befund', 'Impfschutz',
];
const WAEHRUNGEN = ['IDR', 'EUR'];
let usedCurrencies = []; // eigene Währungen, die schon verwendet wurden
const WAEHRUNG_NAMEN = { IDR: 'Rupiah', EUR: 'Euro', USD: 'US-Dollar', SGD: 'Sing.-Dollar', THB: 'Baht', MYR: 'Ringgit', AUD: 'Austr. Dollar', CHF: 'Franken', GBP: 'Pfund', JPY: 'Yen', PHP: 'Peso', VND: 'Dong' };
// Auswahlliste: IDR und EUR zuerst, dann weitere, plus „Andere …“ für eigene Währungscodes
function currencyOptions(cur) {
  const list = [...new Set([...WAEHRUNGEN, ...usedCurrencies, ...(cur ? [cur] : [])])];
  return list.map(c => `<option value="${c}" ${c === cur ? 'selected' : ''}>${c}${WAEHRUNG_NAMEN[c] ? ' – ' + WAEHRUNG_NAMEN[c] : ''}</option>`).join('')
    + '<option value="__other">Eigene Währung …</option>';
}
function askOtherCurrency(sel, fallback) {
  const v = (prompt('Währungscode eingeben (3 Buchstaben, z. B. HKD, CNY, KRW):') || '').trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(v)) { sel.innerHTML = currencyOptions(v); return v; }
  sel.innerHTML = currencyOptions(fallback); return fallback;
}

// ---------- IndexedDB ----------
const DB = (() => {
  let dbp;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('weltpolice-belege', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('kv');
        d.createObjectStore('entries', { keyPath: 'id' });
        d.createObjectStore('files', { keyPath: 'id' });
        d.createObjectStore('claims', { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const s = t.objectStore(store);
      const out = fn(s);
      t.oncomplete = () => res(out && 'result' in out ? out.result : out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }
  const putRaw = (store, val, key) => tx(store, 'readwrite', s => key === undefined ? s.put(val) : s.put(val, key));
  const delRaw = (store, key) => tx(store, 'readwrite', s => s.delete(key));
  // put/del merken sich Änderungen für den Cloud-Abgleich, putRaw/delRaw nicht (für Daten aus der Cloud)
  return {
    get: (store, key) => tx(store, 'readonly', s => s.get(key)),
    all: (store) => tx(store, 'readonly', s => s.getAll()),
    put: async (store, val, key) => { const r = await putRaw(store, val, key); Cloud.track(store, key === undefined ? val.id : key, 'put'); return r; },
    del: async (store, key) => { const r = await delRaw(store, key); Cloud.track(store, key, 'del'); return r; },
    putRaw, delRaw,
  };
})();

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const $ = (sel, root = document) => root.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayIso = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const { fmtAmount, fmtDateShort, KINDS, counts } = window.ClaimPdf;
// Summe je Währung; Kostenvoranschläge zählen nicht mit.
function sumBelege(belege, pred = counts) {
  const by = {};
  belege.forEach(b => { if (b.amount != null && pred(b)) by[b.currency || 'IDR'] = (by[b.currency || 'IDR'] || 0) + b.amount; });
  return by;
}
// Summen je Währung getrennt ausweisen (nie über Währungen hinweg addieren)
const fmtSums = by => Object.entries(by).map(([c, v]) => `${c} ${fmtAmount(v)}`).join(' · ');

function parseAmount(s) {
  s = String(s ?? '').replace(/[^\d.,-]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = parseFloat(s);
  return isNaN(n) ? null : n;
}

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 2200);
}

// ---------- Einstellungen ----------
const DEFAULT_SETTINGS = {
  vertragsnr: '', name: '', anschrift: '', email: '',
  personen: '', kontoInhaber: '', bank: '', kontoNr: '', bic: '', iban: '',
  sprache: 'deutsch', emailEinwilligung: true, ort: '', reisezeit: '', einsatzland: '',
  waehrung: 'IDR', empfaengerEmail: 'leistungs-service@weltpolice.com', signature: '',
};
async function getSettings() { return { ...DEFAULT_SETTINGS, ...(await DB.get('kv', 'settings') || {}) }; }
async function saveSettings(s) { await DB.put('kv', s, 'settings'); }
const personList = s => s.personen.split('\n').map(x => x.trim()).filter(Boolean);

// ---------- Bilder ----------
async function compressImage(file) {
  const maxSide = 2000;
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch {
    bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  }
  const w0 = bmp.width, h0 = bmp.height, sc = Math.min(1, maxSide / Math.max(w0, h0));
  const c = document.createElement('canvas'); c.width = Math.round(w0 * sc); c.height = Math.round(h0 * sc);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.8));
  const t = document.createElement('canvas'); const ts = 200 / Math.max(c.width, c.height);
  t.width = Math.round(c.width * ts); t.height = Math.round(c.height * ts);
  t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
  return { blob, thumb: t.toDataURL('image/jpeg', 0.7) };
}
// Fingerabdruck der Originaldatei, um doppelt erfasste Belege zu erkennen
async function fileHash(file) {
  try {
    const h = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return [...new Uint8Array(h)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}
// Name der Originaldatei merken (hilft beim Wiedererkennen), aber keine Platzhalter wie „image.jpg“
function origName(file) {
  const n = (file && file.name || '').trim();
  return !n || /^(image|bild|photo|foto|anhang)[-_ ]?\d*\.\w+$/i.test(n) ? '' : n;
}
async function storeFile(file) {
  const id = uid();
  const hash = await fileHash(file);
  const name = origName(file);
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const blob = new Blob([await file.arrayBuffer()], { type: 'application/pdf' });
    const thumb = await pdfThumb(blob).catch(() => '');
    await DB.put('files', { id, blob, type: 'application/pdf', thumb, name });
    return { photoId: id, type: 'application/pdf', hash, name };
  }
  const { blob, thumb } = await compressImage(file);
  await DB.put('files', { id, blob, type: 'image/jpeg', thumb, name });
  return { photoId: id, type: 'image/jpeg', hash, name };
}

// ---------- PDF-Vorschau (pdf.js wird erst bei Bedarf geladen) ----------
let pdfjsP;
function pdfjs() {
  if (!pdfjsP) pdfjsP = import('./vendor/pdfjs/pdf.min.mjs').then(m => {
    m.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', location.href).href;
    return m;
  }).catch(err => { pdfjsP = null; throw err; });
  return pdfjsP;
}
async function openPdf(blob) {
  const m = await pdfjs();
  return m.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
}
const closePdf = doc => { try { (doc.destroy ? doc.destroy() : doc.loadingTask.destroy()); } catch {} };
// Eine Seite in ein Canvas zeichnen, Breite in Gerätepixeln
async function renderPdfPage(doc, nr, width) {
  const page = await doc.getPage(nr);
  const v1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: width / v1.width });
  const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, canvas: c, viewport: vp }).promise;
  page.cleanup();
  return c;
}
async function pdfThumb(blob) {
  const doc = await openPdf(blob);
  try {
    const c = await renderPdfPage(doc, 1, 200);
    // Hochformat-Ausschnitt: nur die obere Hälfte, dort stehen Absender und Rechnungsnummer
    const t = document.createElement('canvas'); t.width = 200; t.height = Math.min(c.height, 200);
    t.getContext('2d').drawImage(c, 0, 0);
    return t.toDataURL('image/jpeg', 0.75);
  } finally { closePdf(doc); }
}
// Ältere PDFs ohne Vorschau: Vorschau nachträglich erzeugen und speichern
async function fillPdfThumbs() {
  for (const el of document.querySelectorAll('[data-pdfthumb]')) {
    const id = el.dataset.pdfthumb; el.removeAttribute('data-pdfthumb');
    const f = await fileRec(id); if (!f || f.type !== 'application/pdf') continue;
    if (!f.thumb) {
      try { f.thumb = await pdfThumb(f.blob); await DB.put('files', f); } catch (err) { console.warn('PDF-Vorschau', err); continue; }
    }
    if (!el.isConnected) continue;
    const img = document.createElement('img'); img.src = f.thumb; img.alt = 'Beleg';
    for (const a of el.attributes) if (a.name.startsWith('data-') || a.name === 'class') img.setAttribute(a.name, a.value);
    img.classList.remove('thumbph', 'pdf'); img.classList.add('pdfthumb');
    if (el.classList.contains('thumbph')) img.classList.add('thumbimg');
    img.onclick = el.onclick; el.replaceWith(img);
  }
}
// Vorschaubild (oder Platzhalter) für einen Beleg
function thumbHtml(f, attrs = '', phClass = 'thumbph') {
  if (f && f.thumb) return `<img src="${f.thumb}" ${attrs} class="${f.type === 'application/pdf' ? 'pdfthumb' : ''}" alt="Beleg">`;
  if (f && f.type === 'application/pdf') return `<div class="${phClass}" ${attrs} data-pdfthumb="${f.id}">PDF</div>`;
  return `<div class="${phClass}" ${attrs}>–</div>`;
}

// ---------- Beleg-Ansicht (Vollbild, auch für PDFs, funktioniert offline) ----------
async function showViewer(belege, start = 0) {
  let i = start, token = 0, url;
  const ov = document.createElement('div'); ov.className = 'viewer';
  ov.innerHTML = `<div class="vbar"><button class="vbtn" data-v="close" aria-label="Schließen">✕</button>
    <div class="vtitle"></div><button class="vbtn" data-v="prev" aria-label="Zurück">‹</button><button class="vbtn" data-v="next" aria-label="Weiter">›</button></div>
    <div class="vbody"></div>
    <div class="vfoot"><button class="vbtn wide" data-v="orig">Original öffnen / teilen</button></div>`;
  document.body.appendChild(ov); document.body.style.overflow = 'hidden';
  const body = $('.vbody', ov);
  const close = () => { token++; if (url) URL.revokeObjectURL(url); ov.remove(); document.body.style.overflow = ''; };
  async function show() {
    const my = ++token; if (url) { URL.revokeObjectURL(url); url = null; }
    const b = belege[i]; const f = await fileRec(b.photoId);
    $('.vtitle', ov).innerHTML = `Rechnung ${i + 1} von ${belege.length}${b.name || f?.name ? `<div class="small">${esc(b.name || f.name)}</div>` : ''}`;
    $('[data-v=prev]', ov).style.visibility = i > 0 ? 'visible' : 'hidden';
    $('[data-v=next]', ov).style.visibility = i < belege.length - 1 ? 'visible' : 'hidden';
    body.scrollTop = 0;
    if (!f) { body.innerHTML = '<div class="empty">Datei nicht gefunden.</div>'; return; }
    if (f.type !== 'application/pdf') { url = URL.createObjectURL(f.blob); body.innerHTML = `<img src="${url}" alt="Beleg">`; return; }
    body.innerHTML = '<div class="empty">PDF wird geladen …</div>';
    let doc;
    try {
      doc = await openPdf(f.blob);
      if (my !== token) return;
      body.innerHTML = '';
      const w = Math.min(1600, Math.round(body.clientWidth * Math.min(2, window.devicePixelRatio || 1)));
      const n = Math.min(doc.numPages, 30);
      for (let p = 1; p <= n; p++) {
        const c = await renderPdfPage(doc, p, w);
        if (my !== token) break;
        body.appendChild(c);
      }
      if (my === token && doc.numPages > n) body.insertAdjacentHTML('beforeend', `<div class="small" style="padding:10px;text-align:center">… ${doc.numPages - n} weitere Seiten, bitte „Original öffnen“.</div>`);
    } catch (err) {
      console.warn(err);
      if (my === token) body.innerHTML = '<div class="empty">Die PDF-Vorschau konnte nicht angezeigt werden.<br>Bitte „Original öffnen / teilen“ tippen.</div>';
    } finally { if (doc) closePdf(doc); }
  }
  ov.onclick = async ev => {
    const v = ev.target.closest('[data-v]')?.dataset.v; if (!v) return;
    if (v === 'close') close();
    if (v === 'prev' && i > 0) { i--; show(); }
    if (v === 'next' && i < belege.length - 1) { i++; show(); }
    if (v === 'orig') {
      const b = belege[i]; const f = await fileRec(b.photoId); if (!f) return;
      const ext = f.type === 'application/pdf' ? 'pdf' : 'jpg';
      const file = new File([f.blob], b.name || f.name || `Rechnung-${i + 1}.${ext}`, { type: f.type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
      window.open(URL.createObjectURL(file), '_blank');
    }
  };
  show();
}
// Sucht mögliche Doppel: gleiche Datei, oder gleiche Person + Datum + Betrag
async function findDuplicates(e) {
  const others = (await DB.all('entries')).filter(o => o.id !== e.id);
  const desc = o => `${o.person}, ${fmtDateShort(o.date)}, ${entryTotalText(o)} (${o.status})`;
  const msgs = [];
  const seen = new Set();
  e.belege.forEach((b, i) => {
    if (!b.hash) return;
    if (seen.has(b.hash)) msgs.push(`Rechnung ${i + 1} ist in diesem Beleg zweimal enthalten.`);
    seen.add(b.hash);
    const o = others.find(o => o.belege.some(x => x.hash === b.hash));
    if (o) msgs.push(`Rechnung ${i + 1} wurde schon einmal erfasst: ${desc(o)}.`);
  });
  const amounts = e.belege.filter(b => b.amount != null).map(b => `${b.currency}|${b.amount}`);
  others.filter(o => o.person === e.person && o.date === e.date && o.belege.some(x => x.amount != null && amounts.includes(`${x.currency}|${x.amount}`)))
    .forEach(o => { if (!msgs.some(m => m.includes(desc(o)))) msgs.push(`Gleiche Person, gleiches Datum und gleicher Betrag wie: ${desc(o)}.`); });
  return msgs;
}
async function fileRec(id) { return DB.get('files', id); }

// ---------- Navigation ----------
let currentTab = 'belege';
let belegFilter = 'offen';
document.querySelectorAll('nav button').forEach(b => b.onclick = () => go(b.dataset.tab));
let editing = false; // true, solange ein Beleg bearbeitet wird (dann nicht neu zeichnen)
function go(tab) {
  currentTab = tab; editing = false; editCtx = null;
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  window.scrollTo(0, 0);
  ({ belege: renderBelege, abrechnen: renderAbrechnen, archiv: renderArchiv, einstellungen: renderSettings })[tab]();
}
function setHeader(title, actionHtml = '') { $('#title').textContent = title; $('#headAction').innerHTML = actionHtml; }

function entryTotalText(e) {
  const paid = fmtSums(sumBelege(e.belege));
  const kva = fmtSums(sumBelege(e.belege, b => !counts(b)));
  return [paid, kva && `KVA ${kva}`].filter(Boolean).join(' · ') || '–';
}
// Dateinamen / Bezeichnungen der Rechnungen eines Belegs, gut lesbar statt nur Vorschaubild
function namesHtml(e, cls = '') {
  const names = e.belege.map(b => b.name).filter(Boolean);
  return names.length ? `<div class="fnames ${cls}">${names.map(n => `<span>📎 ${esc(n)}</span>`).join('')}</div>` : '';
}
async function entryCard(e) {
  const f = e.belege[0] ? await fileRec(e.belege[0].photoId) : null;
  const n = e.belege.length;
  const img = `<div class="thumbwrap" data-view="${e.id}">${thumbHtml(f)}${n > 1 ? `<span class="thumbcount">${n}</span>` : ''}</div>`;
  return `<div class="card entry" data-id="${e.id}">${img}
    <div class="t"><b>${esc(e.person || 'Ohne Person')}</b>
      <div class="small">${esc(fmtDateShort(e.date))} · ${esc(e.diagnose || 'keine Diagnose')}</div>
      <div class="small">${esc(e.anmerkung || '')}${e.belege.length > 1 ? ` · ${e.belege.length} Belege` : ''}</div></div>
    <div><div class="amount">${esc(entryTotalText(e))}</div><div style="text-align:right;margin-top:4px">${e.fromPartner ? '<span class="badge">Partner</span> ' : ''}${e.belege.some(b => b.kind === 'kva') ? '<span class="badge">KVA</span> ' : ''}<span class="badge ${e.status}">${e.status}</span></div></div>${namesHtml(e, 'full')}</div>`;
}

// ---------- Datum und Betrag aus dem Beleg lesen (auf dem Gerät) ----------
const ocrState = new Map(); // photoId → { status: 'laeuft' | 'fertig' | 'nichts' | 'fehler', date, amount, currency, person }
let editCtx = null;          // aktuell geöffneter Beleg im Formular: { e, s, dateAuto, rerender }
async function readBeleg(b) {
  const f = await fileRec(b.photoId);
  if (!f) throw new Error('Datei fehlt');
  const persons = editCtx ? personList(editCtx.s) : [];
  return window.BelegOCR.read(f, { openPdf, renderPdfPage, closePdf }, todayIso(), persons);
}
// Liest einen Beleg und trägt fehlende Werte ein. force: auch vorhandene Werte überschreiben (Knopf „Aus Beleg lesen“).
async function autoFill(e, b, force = false) {
  if (!window.BelegOCR || ocrState.get(b.photoId)?.status === 'laeuft') return;
  ocrState.set(b.photoId, { status: 'laeuft' });
  editCtx?.e === e && editCtx.rerender();
  let r;
  try { r = await readBeleg(b); }
  catch (err) { console.warn(err); ocrState.set(b.photoId, { status: 'fehler' }); editCtx?.e === e && editCtx.rerender(); return; }
  const st = { status: r.date || r.amount != null || r.person ? 'fertig' : 'nichts', date: r.date, amount: r.amount, currency: r.currency, person: r.person };
  ocrState.set(b.photoId, st);
  if (!e.belege.includes(b)) return;
  const ctx = editCtx?.e === e ? editCtx : null;
  // Betrag des jeweiligen Belegs
  if (r.amount != null && (force || b.amount == null)) {
    b.amount = r.amount;
    if (r.currency && (force || !ctx || b.currency === ctx.s.waehrung)) b.currency = r.currency;
    if (b.currency === 'IDR') b.amount = Math.round(b.amount);
    st.filledAmount = true;
  }
  // Behandlungsdatum: nur übernehmen, solange es nicht von Hand geändert wurde
  if (r.date && ctx && (force || ctx.dateAuto)) {
    const inp = $('#fDate');
    if (inp && (force || e.belege.indexOf(b) === 0 || !ctx.dateFromOcr)) { inp.value = r.date; e.date = r.date; ctx.dateFromOcr = true; st.filledDate = true; }
  }
  // Behandelte Person: nur wenn noch nicht von Hand gewählt
  if (r.person && ctx && (force || ctx.personAuto)) {
    const sel = $('#fPerson');
    if (sel && (force || e.belege.indexOf(b) === 0 || !ctx.personFromOcr)) { sel.value = r.person; e.person = r.person; ctx.personFromOcr = true; }
  }
  ctx && ctx.rerender();
}
function ocrHint(b) {
  const st = ocrState.get(b.photoId);
  if (!st) return '';
  if (st.status === 'laeuft') return '<div class="ocr run">🔍 Beleg wird gelesen …</div>';
  if (st.status === 'fehler') return '<div class="ocr warn">Konnte den Beleg nicht lesen. Bitte Datum und Betrag eintragen.</div>';
  if (st.status === 'nichts') return '<div class="ocr warn">Person, Datum und Betrag nicht erkannt, bitte eintragen.</div>';
  const parts = [];
  if (st.person) parts.push(st.person);
  if (st.date) parts.push(fmtDateShort(st.date));
  if (st.amount != null) parts.push(`${st.currency || b.currency} ${fmtAmount(st.amount)}`);
  return `<div class="ocr ok">✓ Aus dem Beleg gelesen: ${esc(parts.join(' · '))}. Bitte kurz prüfen.</div>`;
}

// ---------- Dateien übernehmen (Auswahl, Zwischenablage, Teilen) ----------
async function newEntryFromFiles(files) {
  files = files.filter(f => f && (/^image\//.test(f.type) || f.type === 'application/pdf' || /\.(pdf|jpe?g|png|heic)$/i.test(f.name || '')));
  if (!files.length) { toast('Keine Bilder oder PDFs gefunden'); return; }
  toast('Beleg wird geladen …');
  const s = await getSettings();
  const belege = [];
  for (const f of files) belege.push({ ...(await storeFile(f)), amount: null, currency: s.waehrung, kind: 'rechnung' });
  const dups = (await findDuplicates({ id: '', person: '', date: '', belege })).filter(m => !m.startsWith('Gleiche'));
  if (dups.length) alert('⚠️ Achtung, möglicherweise doppelt:\n\n' + dups.join('\n'));
  const e = { id: uid(), person: personList(s)[0] || '', date: todayIso(), diagnose: '', anmerkung: '', belege, status: 'offen', isNew: true };
  await editEntry(e);
  for (const b of belege) await autoFill(e, b);
}
async function filesFromClipboard() {
  const out = [];
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find(t => t === 'application/pdf') || item.types.find(t => t.startsWith('image/'));
      if (!type) continue;
      const blob = await item.getType(type);
      out.push(new File([blob], `Anhang-${Date.now()}.${type === 'application/pdf' ? 'pdf' : type.split('/')[1]}`, { type }));
    }
  } catch (e) { console.warn(e); }
  if (!out.length) alert('In der Zwischenablage ist kein Bild oder PDF. In der Mail das Bild gedrückt halten und „Kopieren“ wählen, dann hier erneut tippen. PDF-Anhänge bitte über „In Dateien sichern“ übernehmen.');
  return out;
}
// Einfügen per Tastatur (z. B. am Computer): Strg/Cmd+V auf der Belegliste
document.addEventListener('paste', ev => {
  if (currentTab !== 'belege' || !$('#mailHint')) return;
  const files = [...(ev.clipboardData?.files || [])];
  if (files.length) { ev.preventDefault(); newEntryFromFiles(files); }
});
// Über das Teilen-Menü (Android) empfangene Dateien abholen
async function takeSharedFiles() {
  if (!('caches' in window)) return;
  try {
    const cache = await caches.open('shared-inbox');
    const keys = await cache.keys();
    if (!keys.length) return;
    const files = [];
    for (const k of keys) {
      const r = await cache.match(k);
      const blob = await r.blob();
      files.push(new File([blob], decodeURIComponent(r.headers.get('X-Name') || 'Anhang'), { type: blob.type }));
      await cache.delete(k);
    }
    history.replaceState(null, '', location.pathname);
    await newEntryFromFiles(files);
  } catch (e) { console.warn(e); }
}

// ---------- Tab: Belege ----------
async function renderBelege() {
  setHeader('Belege', `<button class="iconbtn" id="addBtn" aria-label="Neuer Beleg">+</button>
    <input type="file" id="quickAdd" accept="image/*,application/pdf" multiple hidden>`);
  $('#addBtn').onclick = () => $('#quickAdd').click();
  $('#quickAdd').onchange = ev => newEntryFromFiles([...ev.target.files]);
  const all = (await DB.all('entries')).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const list = belegFilter === 'alle' ? all : all.filter(e => e.status === belegFilter);
  const counts = { offen: 0, eingereicht: 0, erstattet: 0 }; all.forEach(e => counts[e.status]++);
  const s = await getSettings();
  let html = '';
  if (!s.name || !s.vertragsnr) html += `<div class="hint">Bitte zuerst unter <a href="#" id="toSettings">Einstellungen</a> Vertragsnummer, Absender und Konto eintragen (oder eine Einrichtungsdatei laden).</div>`;
  html += `<details class="hint" id="mailHint"><summary><b>📎 Anhang aus einer E-Mail übernehmen</b></summary>
    <p><b>Weg 1 (PDF oder Bild):</b> In der Mail-App den Anhang antippen → Teilen-Symbol → <b>„In Dateien sichern“</b>. Dann hier auf <b>+</b> → <b>„Datei auswählen“</b> und den Anhang wählen.</p>
    <p><b>Weg 2 (Bild):</b> In der Mail das Bild gedrückt halten → <b>„Kopieren“</b>. Dann hier auf <b>Einfügen</b> tippen.</p>
    <p class="small">Auf Android-Handys erscheint die App zusätzlich direkt im Teilen-Menü.</p>
    <button class="btn" id="pasteBtn">Aus Zwischenablage einfügen</button></details>`;
  html += `<div class="filter">${['offen', 'eingereicht', 'erstattet', 'alle'].map(f => `<button data-f="${f}" class="${f === belegFilter ? 'on' : ''}">${f[0].toUpperCase() + f.slice(1)}${f !== 'alle' ? ` (${counts[f]})` : ''}</button>`).join('')}</div>`;
  if (!list.length) html += `<div class="empty">${belegFilter === 'offen' ? 'Noch keine offenen Belege.<br><br>Tippe oben auf <b>+</b>, um eine Rechnung zu fotografieren oder aus deinen Fotos zu wählen.' : 'Keine Belege in dieser Ansicht.'}</div>`;
  for (const e of list) html += await entryCard(e);
  $('#view').innerHTML = html;
  $('#pasteBtn').onclick = async () => { const f = await filesFromClipboard(); if (f.length) newEntryFromFiles(f); };
  const ts = $('#toSettings'); if (ts) ts.onclick = ev => { ev.preventDefault(); go('einstellungen'); };
  document.querySelectorAll('.filter button').forEach(b => b.onclick = () => { belegFilter = b.dataset.f; renderBelege(); });
  document.querySelectorAll('.entry').forEach(el => el.onclick = async () => editEntry(await DB.get('entries', el.dataset.id)));
  // Vorschaubild antippen: Rechnung direkt ansehen, ohne den Beleg zu öffnen
  document.querySelectorAll('[data-view]').forEach(el => el.onclick = async ev => {
    ev.stopPropagation();
    const e = await DB.get('entries', el.dataset.view); if (e && e.belege.length) showViewer(e.belege);
  });
  fillPdfThumbs();
}

function suggestSelect(id, options, used, prompt) {
  const extra = used.filter(u => !options.includes(u));
  const opt = arr => arr.map(o => `<option>${esc(o)}</option>`).join('');
  return `<select class="suggest" id="${id}"><option value="">▾ ${esc(prompt)}</option>
    ${extra.length ? `<optgroup label="Zuletzt verwendet">${opt(extra)}</optgroup>` : ''}
    <optgroup label="Vorschläge">${opt(options)}</optgroup></select>`;
}

async function editEntry(e) {
  editing = true;
  const s = await getSettings();
  const persons = personList(s);
  if (e.person && !persons.includes(e.person)) persons.push(e.person);
  const all = await DB.all('entries');
  usedCurrencies = [...new Set(all.flatMap(x => x.belege.map(b => b.currency)).filter(c => c && !WAEHRUNGEN.includes(c)))].sort();
  const used = k => [...new Set(all.map(x => x[k]).filter(Boolean))].sort();
  const locked = e.status !== 'offen';
  editCtx = { e, s, dateAuto: !!e.isNew, dateFromOcr: false, personAuto: !!e.isNew, personFromOcr: false, rerender: () => {} };
  setHeader(e.isNew ? 'Neuer Beleg' : 'Beleg bearbeiten', '');
  const personField = persons.length
    ? `<select id="fPerson">${persons.map(p => `<option ${p === e.person ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>`
    : `<input id="fPerson" value="${esc(e.person)}" placeholder="Name, Vorname">`;
  $('#view').innerHTML = `
    ${locked ? `<div class="hint">Dieser Beleg ist bereits <b>${e.status}</b>.</div>` : ''}
    <div class="card">
      <label>Behandelte Person</label>${personField}
      <label>Behandlungs-/Bezugsdatum</label><input type="date" id="fDate" value="${esc(e.date)}">
      <label for="fDiag">Diagnose (was hat die Person?)</label><input id="fDiag" value="${esc(e.diagnose)}" placeholder="z. B. Halsschmerzen">
      ${suggestSelect('sDiag', DIAGNOSE_VORSCHLAEGE, used('diagnose'), 'Diagnose wählen …')}
      <label for="fAnm">Anmerkung (welcher Arzt, welche Leistung?)</label><input id="fAnm" value="${esc(e.anmerkung)}" placeholder="z. B. HNO-Arzt, Arztbesuch und Medikamente">
      ${suggestSelect('sAnm', ANMERKUNG_VORSCHLAEGE, used('anmerkung'), 'Arzt / Leistung wählen …')}
    </div>
    <div class="card">
      <b>Belege / Rechnungen</b>
      <div class="small">Mehrere Rechnungen zum selben Arztbesuch (z. B. Arzt + Apotheke) hier zusammen erfassen, jeweils mit Betrag. Bei einem Kostenvoranschlag mit Anzahlung beide Belege hier erfassen: den Voranschlag als „Kostenvoranschlag“ (zählt nicht zur Summe) und die Quittung als „Anzahlung“.</div>
      <div class="photos" id="photos"></div>
      <div class="addrow">
        <label class="btn secondary">+ Weiteres Foto / PDF<input type="file" id="addFile" accept="image/*,application/pdf" multiple></label>
        <button class="btn secondary" id="pasteMore" style="flex:0 0 auto;width:auto;margin:0">Einfügen</button>
      </div>
    </div>
    <button class="btn" id="save">Speichern</button>
    <button class="btn secondary" id="cancel">Abbrechen</button>
    ${e.status !== 'offen' ? `<button class="btn secondary" id="reopen">Wieder auf „offen“ setzen</button>` : ''}
    ${e.isNew ? '' : `<button class="btn danger" id="del">Beleg löschen</button>`}`;

  const bind = (sel, inp) => $(sel).onchange = ev => { if (ev.target.value) { $(inp).value = ev.target.value; ev.target.value = ''; } };
  bind('#sDiag', '#fDiag'); bind('#sAnm', '#fAnm');

  async function renderPhotos() {
    let h = '';
    for (const [i, b] of e.belege.entries()) {
      const f = await fileRec(b.photoId);
      const vis = thumbHtml(f, `data-open="${i}"`, 'pdf');
      const nm = b.name || (f && f.name);
      h += `<div class="photo">${vis}<div class="in"><div class="small" style="margin-bottom:6px">Rechnung ${i + 1} · Bild antippen zum Ansehen</div>
        <div class="small" style="margin:0 0 2px">Dateiname / Bezeichnung</div>
        <input data-name="${i}" value="${esc(nm || '')}" placeholder="z. B. Rechnung Siloam 4711" style="margin-bottom:8px">
        <select data-kind="${i}" style="margin-bottom:8px">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${(b.kind || 'rechnung') === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
        <div class="small" style="margin:0 0 2px">Währung</div>
        <select data-cur="${i}" style="margin-bottom:8px">${currencyOptions(b.currency || s.waehrung)}</select>
        <div class="small" style="margin:0 0 2px">Betrag</div>
        <input inputmode="decimal" data-amt="${i}" placeholder="Betrag" value="${b.amount != null ? esc(fmtAmount(b.amount)) : ''}">
        ${ocrHint(b)}
        <div class="row" style="justify-content:space-between"><button class="rm" data-rm="${i}">Entfernen</button>${locked ? '' : `<button class="rm read" data-ocr="${i}">🔍 Aus Beleg lesen</button>`}</div></div></div>`;
    }
    $('#photos').innerHTML = h || '<div class="small" style="padding:10px 0">Noch kein Foto.</div>';
    document.querySelectorAll('[data-amt]').forEach(inp => inp.onchange = () => {
      const v = parseAmount(inp.value); e.belege[+inp.dataset.amt].amount = v; inp.value = v != null ? fmtAmount(v) : '';
    });
    document.querySelectorAll('[data-name]').forEach(inp => inp.onchange = () => { e.belege[+inp.dataset.name].name = inp.value.trim(); });
    document.querySelectorAll('[data-kind]').forEach(sel => sel.onchange = () => {
      e.belege[+sel.dataset.kind].kind = sel.value;
      const anm = $('#fAnm');
      if (!anm.value && sel.value === 'kva') anm.value = 'Kostenvoranschlag – Bitte um Genehmigung';
      if (!anm.value && sel.value === 'anzahlung') anm.value = 'Anzahlung (Teilbetrag) laut Kostenvoranschlag';
    });
    document.querySelectorAll('[data-cur]').forEach(sel => sel.onchange = () => {
      const b = e.belege[+sel.dataset.cur];
      b.currency = sel.value === '__other' ? askOtherCurrency(sel, b.currency || s.waehrung) : sel.value;
    });
    document.querySelectorAll('[data-rm]').forEach(btn => btn.onclick = async () => {
      if (!confirm('Dieses Foto entfernen?')) return;
      const [b] = e.belege.splice(+btn.dataset.rm, 1); if (e.isNew) await DB.del('files', b.photoId); else e._removed = [...(e._removed || []), b.photoId];
      renderPhotos();
    });
    document.querySelectorAll('#photos [data-open]').forEach(el => el.onclick = () => showViewer(e.belege, +el.dataset.open));
    document.querySelectorAll('[data-ocr]').forEach(btn => btn.onclick = () => autoFill(e, e.belege[+btn.dataset.ocr], true));
    fillPdfThumbs();
  }
  // Neu zeichnen, ohne bereits eingetippte Beträge oder Namen zu verlieren
  editCtx.rerender = () => {
    if (editCtx?.e !== e || !$('#photos')) return;
    document.querySelectorAll('[data-amt]').forEach(inp => { const b = e.belege[+inp.dataset.amt]; if (b && document.activeElement === inp && inp.value.trim()) b.amount = parseAmount(inp.value); });
    document.querySelectorAll('[data-name]').forEach(inp => { const b = e.belege[+inp.dataset.name]; if (b) b.name = inp.value.trim(); });
    renderPhotos();
  };
  $('#fDate').addEventListener('input', () => { editCtx.dateAuto = false; });
  $('#fPerson').addEventListener('change', () => { editCtx.personAuto = false; });
  renderPhotos();
  $('#pasteMore').onclick = async () => {
    const added = [];
    for (const f of await filesFromClipboard()) { const b = { ...(await storeFile(f)), amount: null, currency: s.waehrung, kind: 'rechnung' }; e.belege.push(b); added.push(b); }
    renderPhotos();
    for (const b of added) await autoFill(e, b);
  };
  $('#addFile').onchange = async ev => {
    const added = [];
    for (const f of ev.target.files) { const b = { ...(await storeFile(f)), amount: null, currency: s.waehrung, kind: 'rechnung' }; e.belege.push(b); added.push(b); }
    ev.target.value = ''; renderPhotos();
    for (const b of added) await autoFill(e, b);
  };
  $('#save').onclick = async () => {
    document.querySelectorAll('[data-amt]').forEach(inp => e.belege[+inp.dataset.amt].amount = parseAmount(inp.value));
    document.querySelectorAll('[data-name]').forEach(inp => e.belege[+inp.dataset.name].name = inp.value.trim());
    e.person = $('#fPerson').value.trim(); e.date = $('#fDate').value; e.diagnose = $('#fDiag').value.trim(); e.anmerkung = $('#fAnm').value.trim();
    if (!e.belege.length) return alert('Bitte mindestens ein Foto oder PDF der Rechnung hinzufügen.');
    if (!e.person) return alert('Bitte die behandelte Person angeben.');
    if (e.belege.some(b => b.amount == null) && !confirm('Bei mindestens einem Beleg fehlt der Betrag. Trotzdem speichern?')) return;
    const dups = await findDuplicates(e);
    if (dups.length && !confirm('⚠️ Möglicherweise doppelt:\n\n' + dups.join('\n') + '\n\nTrotzdem speichern?')) return;
    for (const id of e._removed || []) await DB.del('files', id);
    delete e._removed; delete e.isNew;
    await DB.put('entries', e); toast('Gespeichert'); go('belege');
  };
  $('#cancel').onclick = async () => { if (e.isNew) for (const b of e.belege) await DB.del('files', b.photoId); go('belege'); };
  const ro = $('#reopen'); if (ro) ro.onclick = async () => { e.status = 'offen'; delete e.claimId; await DB.put('entries', e); toast('Wieder offen'); editEntry(e); };
  const del = $('#del'); if (del) del.onclick = async () => {
    if (!confirm('Beleg mit allen Fotos endgültig löschen?')) return;
    for (const b of e.belege) await DB.del('files', b.photoId);
    await DB.del('entries', e.id); toast('Gelöscht'); go('belege');
  };
}

// ---------- Tab: Abrechnen ----------
// Größenstufen für den Versand: "klein" reicht zum Lesen der Belege und hält die Mail klein.
const QUALITY = { klein: { side: 1400, q: 0.6 }, hoch: { side: 2000, q: 0.8 } };
const pref = (k, d) => { try { return localStorage.getItem('pref_' + k) || d; } catch { return d; } };
const setPref = (k, v) => { try { localStorage.setItem('pref_' + k, v); } catch {} };

async function recompress(blob, quality, stamp) {
  const { side, q } = QUALITY[quality] || QUALITY.klein;
  const bmp = await createImageBitmap(blob);
  const sc = Math.min(1, side / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
  const ctx = c.getContext('2d'); ctx.drawImage(bmp, 0, 0, c.width, c.height);
  if (stamp) { // Beleg-Nummer als roter Stempel ins Bild (für Word)
    const fs = Math.max(28, Math.round(c.width / 18)), pad = fs * 0.35;
    ctx.font = `bold ${fs}px Arial, sans-serif`;
    const t = stamp, small = Math.round(fs * 0.36);
    const w = Math.max(ctx.measureText(t).width, fs * 2.6) + pad * 2, h = fs + small + pad * 2.2;
    const x = c.width - w - pad, y = pad;
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#d91a1a'; ctx.lineWidth = Math.max(3, fs / 10); ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = '#d91a1a'; ctx.textAlign = 'center';
    ctx.font = `bold ${small}px Arial, sans-serif`; ctx.fillText('BELEG-NR.', x + w / 2, y + pad + small);
    ctx.font = `bold ${fs}px Arial, sans-serif`; ctx.fillText(t, x + w / 2, y + pad * 1.4 + small + fs * 0.85);
  }
  const out = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
  return { blob: out, width: c.width, height: c.height };
}

// Erzeugt die gewünschten Dateien: format = pdf | docx | beides
async function makeFiles(entries, format, quality) {
  const s = await getSettings();
  const base = window.ClaimPdf.fileName(entries).replace(/\.pdf$/, '');
  const files = [];
  if (format === 'pdf' || format === 'beides') {
    const bytes = await window.ClaimPdf.build(s, entries, async id => {
      const f = await fileRec(id); if (!f) return null;
      return f.type === 'application/pdf' ? f.blob : (await recompress(f.blob, quality)).blob;
    });
    files.push(new File([bytes], base + '.pdf', { type: 'application/pdf' }));
  }
  if (format === 'docx' || format === 'beides') {
    const pdfAttach = [];
    const { blob } = await window.ClaimDocx.build(s, entries, async (id, nr) => {
      const f = await fileRec(id); if (!f) return null;
      if (f.type === 'application/pdf') { pdfAttach.push(new File([f.blob], `${base}_Beleg_${nr}.pdf`, { type: 'application/pdf' })); return null; }
      const r = await recompress(f.blob, quality, nr);
      return { bytes: new Uint8Array(await r.blob.arrayBuffer()), width: r.width, height: r.height };
    });
    files.push(new File([blob], base + '.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    // PDF-Belege kann Word nicht als Bild zeigen: sie gehen als eigene Dateien mit (nur wenn kein Gesamt-PDF dabei ist)
    if (format === 'docx') files.push(...pdfAttach);
  }
  return files;
}
async function shareFiles(files, s) {
  const text = `Sehr geehrte Damen und Herren,\n\nanbei sende ich Ihnen den Leistungsauftrag zur Barmenia-Weltpolice (Vertrags-Nr. ${s.vertragsnr}) mit den zugehörigen Belegen.\n\nMit freundlichen Grüßen\n${s.name}`;
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files, title: files[0].name, text }); return true; }
    catch (err) { if (err.name === 'AbortError') return false; }
  }
  for (const file of files) { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); }
  return true;
}
const mb = n => n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
const segmented = (name, opts, cur) => `<div class="filter seg" data-seg="${name}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${v === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;
function bindSegmented(name, cb) {
  document.querySelectorAll(`[data-seg="${name}"] button`).forEach(b => b.onclick = () => {
    document.querySelectorAll(`[data-seg="${name}"] button`).forEach(x => x.classList.toggle('on', x === b));
    setPref(name, b.dataset.v); cb && cb(b.dataset.v);
  });
}
const FORMAT_OPTS = [['pdf', 'PDF'], ['docx', 'Word (.docx)'], ['beides', 'Beides']];
const QUALITY_OPTS = [['klein', 'Klein (für E-Mail)'], ['hoch', 'Hohe Qualität']];
const btnLabel = f => ({ pdf: 'PDF erstellen', docx: 'Word-Datei erstellen', beides: 'PDF und Word erstellen' })[f];

function sortByDate(list) { return list.sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.person || '').localeCompare(b.person || '')); }

async function renderAbrechnen() {
  setHeader('Abrechnen');
  const s = await getSettings();
  const open = sortByDate((await DB.all('entries')).filter(e => e.status === 'offen'));
  const partnerCard = `<details class="hint" id="partnerBox"><summary><b>👥 Gemeinsam abrechnen (Belege vom Partner)</b></summary>
    <p><b>Handy A (schickt):</b> „Meine offenen Belege senden“ tippen und per <b>WhatsApp</b> oder <b>AirDrop</b> an Handy B schicken.</p>
    <p><b>Handy B (rechnet ab):</b> In WhatsApp die Datei antippen → Teilen-Symbol → <b>„In Dateien sichern“</b>. Dann hier <b>„Belege vom Partner übernehmen“</b> tippen und die Datei wählen. Die Belege kommen zu deinen dazu, doppelte werden übersprungen.</p>
    <button class="btn" id="sendPartner">Meine offenen Belege senden</button>
    <label class="btn secondary" style="color:var(--ink)">Belege vom Partner übernehmen<input type="file" id="impPartner" accept="application/json,.json,text/plain" hidden></label></details>`;
  const bindPartner = () => {
    $('#sendPartner').onclick = () => exportForPartner();
    $('#impPartner').onchange = async ev => { const f = ev.target.files[0]; if (f) await importPartner(f); ev.target.value = ''; };
  };
  if (!open.length) { $('#view').innerHTML = partnerCard + `<div class="empty">Keine offenen Belege.<br><br>Erfasse zuerst Belege im Tab „Belege“ oder übernimm die Belege deines Partners.</div>`; bindPartner(); return; }
  const sel = new Set(open.map(e => e.id));
  $('#view').innerHTML = partnerCard + `
    <div class="card"><b>Diese Belege in den Leistungsauftrag aufnehmen:</b>
      <div id="chkList">${open.map(e => `<label class="chk"><input type="checkbox" data-id="${e.id}" checked>
        <div style="flex:1"><b style="color:var(--ink)">${esc(e.person)}</b> · ${esc(fmtDateShort(e.date))}<div class="small">${esc(e.diagnose)}${e.anmerkung ? ' · ' + esc(e.anmerkung) : ''}${e.fromPartner ? ' · <b>vom Partner</b>' : ''}</div>${namesHtml(e)}</div>
        <div class="amount" style="color:var(--ink)">${esc(entryTotalText(e))}</div></label>`).join('')}</div>
      <div class="total" id="sum"></div><div class="total small" id="sumKva" style="font-weight:400"></div></div>
    <div class="card"><b>Format</b>${segmented('format', FORMAT_OPTS, pref('format', 'pdf'))}
      <b style="display:block;margin-top:12px">Dateigröße</b>${segmented('quality', QUALITY_OPTS, pref('quality', 'klein'))}
      <div class="small" style="margin-top:6px">„Klein“ verkleinert die Belegfotos, sie bleiben gut lesbar. PDF öffnet jede Krankenkasse problemlos, Word nur, wenn ihr das Dokument noch bearbeiten wollt.</div></div>
    <button class="btn" id="mk">${btnLabel(pref('format', 'pdf'))}</button>
    <div id="result"></div>`;
  const upd = () => {
    const bel = open.filter(e => sel.has(e.id)).flatMap(e => e.belege);
    const kva = fmtSums(sumBelege(bel, b => !counts(b)));
    const by = sumBelege(bel);
    const order = c => (c === 'IDR' ? '0' : c === 'EUR' ? '1' : '2') + c;
    $('#sum').style.display = 'block';
    $('#sum').innerHTML = `<div class="small" style="font-weight:400">${sel.size} Positionen</div>` + (Object.keys(by).sort((a, b) => order(a).localeCompare(order(b)))
      .map(c => `<div style="display:flex;justify-content:space-between"><span>Total ${c}</span><span>${c} ${fmtAmount(by[c])}</span></div>`).join('') || '<div>–</div>');
    $('#sumKva').innerHTML = kva ? `<span>Kostenvoranschläge (nicht in Summe)</span><span>${kva}</span>` : '';
    $('#mk').disabled = !sel.size;
  };
  bindPartner();
  document.querySelectorAll('#chkList input').forEach(c => c.onchange = () => { c.checked ? sel.add(c.dataset.id) : sel.delete(c.dataset.id); upd(); });
  upd();
  bindSegmented('format', f => { $('#mk').textContent = btnLabel(f); $('#result').innerHTML = ''; });
  bindSegmented('quality', () => { $('#result').innerHTML = ''; });
  $('#mk').onclick = async () => {
    const chosen = open.filter(e => sel.has(e.id));
    const format = pref('format', 'pdf'), quality = pref('quality', 'klein');
    $('#mk').disabled = true; $('#mk').textContent = 'Wird erstellt …';
    let files;
    try { files = await makeFiles(chosen, format, quality); }
    catch (err) { console.error(err); alert('Das Dokument konnte nicht erstellt werden: ' + err.message); $('#mk').disabled = false; $('#mk').textContent = btnLabel(format); return; }
    $('#mk').textContent = 'Neu erstellen'; $('#mk').disabled = false;
    const total = files.reduce((a, f) => a + f.size, 0);
    $('#result').innerHTML = `<div class="card">${files.map((f, i) => `<div class="chk"><div style="flex:1"><b style="color:var(--ink)">${esc(f.name)}</b><div class="small">${mb(f.size)}</div></div><button class="btn secondary" data-open="${i}" style="width:auto;margin:0;padding:8px 14px">Ansehen</button></div>`).join('')}
      <div class="small">${files.length > 1 ? `Zusammen ${mb(total)} · ` : ''}${chosen.length} Positionen${total > 15 * 1024 * 1024 ? ' · <b>Achtung: recht groß für eine E-Mail, ggf. „Klein“ wählen oder aufteilen.</b>' : ''}</div>
      <button class="btn" id="share">Teilen / per E-Mail senden</button>
      <div class="small" style="margin-top:10px">Empfänger: <b>${esc(s.empfaengerEmail)}</b> <a href="#" id="copyMail">kopieren</a></div>
      <button class="btn secondary" id="done">Als eingereicht markieren</button></div>`;
    document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => window.open(URL.createObjectURL(files[+b.dataset.open]), '_blank'));
    $('#share').onclick = () => shareFiles(files, s);
    $('#copyMail').onclick = async ev => { ev.preventDefault(); try { await navigator.clipboard.writeText(s.empfaengerEmail); toast('E-Mail-Adresse kopiert'); } catch { toast(s.empfaengerEmail); } };
    $('#done').onclick = async () => {
      const claim = { id: uid(), created: new Date().toISOString(), entryIds: chosen.map(e => e.id), filename: files[0].name.replace(/\.(pdf|docx)$/, ''), status: 'eingereicht', totals: {} };
      claim.totals = sumBelege(chosen.flatMap(e => e.belege));
      await DB.put('claims', claim);
      for (const e of chosen) { e.status = 'eingereicht'; e.claimId = claim.id; await DB.put('entries', e); }
      toast('Als eingereicht markiert'); go('archiv');
    };
  };
}

// ---------- Tab: Archiv ----------
async function renderArchiv() {
  setHeader('Archiv');
  const claims = (await DB.all('claims')).sort((a, b) => b.created.localeCompare(a.created));
  if (!claims.length) { $('#view').innerHTML = `<div class="empty">Noch keine eingereichten Abrechnungen.</div>`; return; }
  $('#view').innerHTML = claims.map(c => `<div class="card">
      <div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(c.filename)}</b><span class="badge ${c.status}">${c.status}</span></div>
      <div class="small">Eingereicht am ${new Date(c.created).toLocaleDateString('de-DE')} · ${c.entryIds.length} Positionen · ${fmtSums(c.totals)}</div>
      <div class="row"><button class="btn secondary" data-pdf="${c.id}">Erneut erstellen</button>
      ${c.status === 'eingereicht' ? `<button class="btn" data-paid="${c.id}">Erstattet ✓</button>` : ''}</div></div>`).join('');
  document.querySelectorAll('[data-pdf]').forEach(b => b.onclick = async () => {
    const c = claims.find(x => x.id === b.dataset.pdf);
    const entries = sortByDate((await Promise.all(c.entryIds.map(id => DB.get('entries', id)))).filter(Boolean));
    b.textContent = 'Wird erstellt …';
    const files = await makeFiles(entries, pref('format', 'pdf'), pref('quality', 'klein')); b.textContent = 'Erneut erstellen';
    await shareFiles(files, await getSettings());
  });
  document.querySelectorAll('[data-paid]').forEach(b => b.onclick = async () => {
    const c = claims.find(x => x.id === b.dataset.paid); c.status = 'erstattet'; await DB.put('claims', c);
    for (const id of c.entryIds) { const e = await DB.get('entries', id); if (e) { e.status = 'erstattet'; await DB.put('entries', e); } }
    toast('Als erstattet markiert'); renderArchiv();
  });
}

// ---------- Tab: Einstellungen ----------
async function renderSettings() {
  setHeader('Einstellungen');
  const s = await getSettings();
  const f = (k, l, o = {}) => `<label>${l}</label>${o.area ? `<textarea id="s_${k}" placeholder="${esc(o.ph || '')}">${esc(s[k])}</textarea>` : `<input id="s_${k}" value="${esc(s[k])}" placeholder="${esc(o.ph || '')}" ${o.attrs || ''}>`}`;
  $('#view').innerHTML = `
    <h2>Vertrag & Absender</h2><div class="card">
      ${f('vertragsnr', 'Weltpolice Vertrags-Nr.')}
      ${f('name', 'Absender Name')}
      ${f('anschrift', 'Anschrift (mehrzeilig)', { area: true })}
      ${f('email', 'E-Mail', { attrs: 'type="email" autocapitalize="off"' })}
      ${f('personen', 'Versicherte Personen (eine pro Zeile, „Vorname Nachname“)', { area: true })}
    </div>
    <h2>Konto für die Erstattung</h2><div class="card">
      ${f('kontoInhaber', 'Inhaber')}${f('bank', 'Bank')}${f('kontoNr', 'Kto-Nr.')}${f('bic', 'BLZ/BIC', { attrs: 'autocapitalize="characters"' })}${f('iban', 'IBAN', { attrs: 'autocapitalize="characters"' })}
    </div>
    <h2>Formular</h2><div class="card">
      <label>Kommunikation auf</label><select id="s_sprache"><option ${s.sprache === 'deutsch' ? 'selected' : ''}>deutsch</option><option ${s.sprache === 'englisch' ? 'selected' : ''}>englisch</option></select>
      <label class="chk" style="color:var(--ink);font-size:15px"><input type="checkbox" id="s_emailEinwilligung" ${s.emailEinwilligung !== false ? 'checked' : ''}> Einwilligung zur E-Mail-Nutzung ankreuzen</label>
      ${f('ort', 'Ort für „Ort, Datum, Unterschrift“', { ph: 'z. B. Jakarta' })}
      <label>Standardwährung</label><select id="s_waehrung">${currencyOptions(s.waehrung)}</select>
      ${f('reisezeit', 'Nur bei Reisen unter 90 Tagen: Reisezeit (von/bis)')}
      ${f('einsatzland', 'Nur bei Reisen unter 90 Tagen: Einsatzland')}
      ${f('empfaengerEmail', 'E-Mail-Adresse der Barmenia', { attrs: 'type="email" autocapitalize="off"' })}
    </div>
    <h2>Unterschrift des Versicherungsnehmers</h2><div class="card">
      <div class="small">Hier unterschreibt die Person, die den Leistungsauftrag unterschreiben muss (z. B. dein Mann), einmal mit dem Finger. Die Unterschrift wird dann automatisch in jedes PDF und jede Word-Datei eingesetzt. Sie kann auch auf dem anderen Handy gesetzt und über „Belege senden“ oder „Nur Einstellungen exportieren“ mitgeschickt werden.</div>
      <canvas class="sig" id="sig"></canvas>
      <div class="row"><button class="btn secondary" id="sigClear">Löschen</button></div>
    </div>
    <button class="btn" id="saveS">Einstellungen speichern</button>
    <h2>Abgleich Handy & Computer</h2><div class="card" id="cloudCard"></div>
    <h2>Sicherung & zweites Handy</h2><div class="card">
      <div class="small">Ohne Abgleich liegen alle Daten nur auf diesem Gerät. Mit einer Sicherung kannst du sie aufbewahren oder per AirDrop aufs Handy deines Partners übertragen. Einrichtungsdateien (nur Einstellungen) lädst du hier ebenfalls.</div>
      <button class="btn secondary" id="exp">Sicherung erstellen (mit Fotos)</button>
      <button class="btn secondary" id="expS">Nur Einstellungen exportieren</button>
      <label class="btn secondary" style="color:var(--ink)">Sicherung / Einrichtung laden<input type="file" id="imp" accept="application/json,.json" hidden></label>
    </div>
    <div class="small" style="text-align:center;margin:20px 0">Weltpolice Belege · Daten bleiben lokal auf dem Gerät</div>`;

  // Unterschrift
  $('#s_waehrung').onchange = ev => { if (ev.target.value === '__other') askOtherCurrency(ev.target, s.waehrung); };
  const cv = $('#sig'); const ctx = cv.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  cv.width = cv.clientWidth * dpr; cv.height = cv.clientHeight * dpr;
  ctx.scale(dpr, dpr); ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0b2a6b';
  let sigData = s.signature, drawing = false, dirty = false;
  if (sigData) { const im = new Image(); im.onload = () => ctx.drawImage(im, 0, 0, cv.clientWidth, cv.clientHeight); im.src = sigData; }
  const pos = ev => { const r = cv.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
  cv.onpointerdown = ev => { drawing = true; dirty = true; cv.setPointerCapture(ev.pointerId); ctx.beginPath(); ctx.moveTo(...pos(ev)); };
  cv.onpointermove = ev => { if (!drawing) return; ctx.lineTo(...pos(ev)); ctx.stroke(); };
  cv.onpointerup = cv.onpointercancel = () => { drawing = false; };
  $('#sigClear').onclick = () => { ctx.clearRect(0, 0, cv.width, cv.height); sigData = ''; dirty = false; };

  $('#saveS').onclick = async () => {
    const n = { ...s };
    for (const k of Object.keys(DEFAULT_SETTINGS)) { const el = $('#s_' + k); if (el) n[k] = el.type === 'checkbox' ? el.checked : el.value.trim(); }
    if (n.waehrung === '__other') n.waehrung = s.waehrung;
    n.iban = n.iban.replace(/\s+/g, '').toUpperCase();
    n.signature = dirty ? cv.toDataURL('image/png') : sigData;
    await saveSettings(n); toast('Einstellungen gespeichert');
  };
  renderCloudCard();
  $('#exp').onclick = () => exportBackup(true);
  $('#expS').onclick = () => exportBackup(false);
  $('#imp').onchange = async ev => { const f = ev.target.files[0]; if (f) await importBackup(f); ev.target.value = ''; };
}

// ---------- Abgleich (Supabase) ----------
const timeText = t => t ? new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'noch nie';
function renderCloudCard() {
  const box = $('#cloudCard'); if (!box) return;
  const c = Cloud.info(), st = c.status;
  if (c.active) {
    box.innerHTML = `<div><b>✓ Verbunden</b> als ${esc(c.email)}</div>
      <div class="small">Zuletzt abgeglichen: ${timeText(c.lastSync)}${c.pending ? ` · ${c.pending} Änderungen warten` : ''}</div>
      ${st.msg ? `<div class="cloudmsg ${st.state === 'error' || st.state === 'login' ? 'err' : ''}">${esc(st.msg)}</div>` : ''}
      <div class="small" style="margin-top:6px">Belege, die du hier oder auf deinem anderen Gerät erfasst, erscheinen automatisch auf beiden. Alles wird vor dem Hochladen mit deinem Belege-Passwort verschlüsselt.</div>
      <button class="btn secondary" id="cSync">Jetzt abgleichen</button>
      <button class="btn danger" id="cOff">Abgleich auf diesem Gerät beenden</button>`;
    $('#cSync').onclick = async () => { $('#cSync').disabled = true; await Cloud.sync(); renderCloudCard(); };
    $('#cOff').onclick = async () => {
      if (!confirm('Abgleich auf diesem Gerät beenden? Die Belege bleiben auf diesem Gerät und in der Cloud erhalten.')) return;
      await Cloud.disconnect(); renderCloudCard(); updateCloudBadge();
    };
    return;
  }
  const again = c.userId && c.url;
  box.innerHTML = `<div class="small">${again ? 'Bitte melde dich wieder an, damit der Abgleich weiterläuft.' : 'Damit deine Belege auf Handy und Computer gleich sind, verbindest du beide Geräte mit deinem eigenen, kostenlosen Supabase-Speicher. Die Anleitung bekommst du von Claude.'}</div>
    <label>Supabase-Adresse (Project URL)</label><input id="cUrl" value="${esc(c.url || '')}" placeholder="https://xxxx.supabase.co" autocapitalize="off" autocorrect="off">
    <label>Schlüssel (Publishable key / anon key)</label><input id="cKey" value="${esc(c.key || '')}" placeholder="sb_publishable_…" autocapitalize="off" autocorrect="off">
    <label>E-Mail des Supabase-Benutzers</label><input id="cMail" type="email" value="${esc(c.email || '')}" autocapitalize="off">
    <label>Konto-Passwort</label><input id="cPw" type="password" autocomplete="current-password">
    <label>Belege-Passwort (zum Verschlüsseln, auf allen Geräten gleich)</label><input id="cSec" type="password" autocomplete="off">
    <div class="small">Das Belege-Passwort verlässt das Gerät nie. Gut aufschreiben: ohne es lassen sich die Belege aus der Cloud nicht mehr öffnen.</div>
    ${st.msg && st.state !== 'off' ? `<div class="cloudmsg err">${esc(st.msg)}</div>` : ''}
    <div class="cloudmsg err" id="cErr"></div>
    <button class="btn" id="cOn">${again ? 'Wieder verbinden' : 'Verbinden'}</button>`;
  $('#cOn').onclick = async () => {
    const b = $('#cOn'); b.disabled = true; b.textContent = 'Verbinde …'; $('#cErr').textContent = '';
    try {
      await Cloud.connect({ url: $('#cUrl').value, key: $('#cKey').value, email: $('#cMail').value, password: $('#cPw').value, secret: $('#cSec').value });
      toast('Verbunden'); renderCloudCard(); updateCloudBadge();
    } catch (err) { $('#cErr').textContent = err.message; b.disabled = false; b.textContent = again ? 'Wieder verbinden' : 'Verbinden'; }
  };
}
function updateCloudBadge() {
  const el = $('#cloudState'), c = Cloud.info(), st = c.status;
  if (!c.active && st.state !== 'login') { el.hidden = true; return; }
  el.hidden = false;
  const map = { busy: ['☁︎ …', ''], ok: ['☁︎ ✓', 'ok'], idle: ['☁︎', ''], offline: ['☁︎ offline', ''], error: ['☁︎ Fehler', 'err'], login: ['☁︎ Anmelden', 'err'] };
  const [t, cls] = map[st.state] || ['☁︎', ''];
  el.textContent = t; el.className = cls; el.title = st.msg || 'Abgleich';
}
$('#cloudState').onclick = () => go('einstellungen');
Cloud.onStatus(() => { updateCloudBadge(); if (currentTab === 'einstellungen' && !editing && !document.activeElement?.closest?.('#cloudCard')) renderCloudCard(); });
// Neue Daten vom anderen Gerät: Ansicht auffrischen, aber nicht beim Bearbeiten oder Abrechnen stören
Cloud.onChange(() => { if (!editing && !$('.viewer') && (currentTab === 'belege' || currentTab === 'archiv')) go(currentTab); });

const blobToB64 = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
async function exportBackup(full) {
  const data = { app: 'weltpolice-belege', version: 1, created: new Date().toISOString(), settings: await getSettings() };
  const ci = Cloud.info(); if (ci.url) data.cloud = { url: ci.url, key: ci.key, email: ci.email }; // ohne Passwörter
  if (full) {
    data.entries = await DB.all('entries'); data.claims = await DB.all('claims');
    data.files = await Promise.all((await DB.all('files')).map(async f => ({ id: f.id, type: f.type, thumb: f.thumb, data: await blobToB64(f.blob) })));
  }
  const name = full ? `Belege-Sicherung_${todayIso()}.json` : `Belege-Einstellungen_${todayIso()}.json`;
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click();
}
// ---------- Gemeinsam abrechnen: offene Belege an den Partner schicken ----------
async function exportForPartner() {
  const open = (await DB.all('entries')).filter(e => e.status === 'offen');
  if (!open.length && !(await getSettings()).signature) return alert('Auf diesem Handy gibt es keine offenen Belege zum Senden.');
  toast('Datei wird erstellt …');
  const files = [];
  for (const e of open) for (const b of e.belege) {
    const f = await fileRec(b.photoId); if (!f) continue;
    // Fotos für den Versand verkleinern, damit die Datei per WhatsApp gut durchgeht
    const blob = f.type === 'application/pdf' ? f.blob : (await recompress(f.blob, 'klein')).blob;
    files.push({ id: f.id, type: f.type, thumb: f.thumb, data: await blobToB64(blob) });
  }
  const sigSrc = (await getSettings()).signature || '';
  const data = { app: 'weltpolice-belege', version: 1, kind: 'partner', created: new Date().toISOString(), entries: open, files, signature: sigSrc };
  const name = `Belege-fuer-Partner_${todayIso()}.json`;
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  let sent = false;
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); sent = true; } catch (e) { if (e.name === 'AbortError') return; }
  }
  if (!sent) { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); }
  if (!open.length) { toast("Unterschrift wurde zum Senden bereitgestellt"); return; }
  if (confirm(`${open.length} Belege (${mb(file.size)}) wurden zum Senden bereitgestellt.\n\nSollen sie auf diesem Handy als „eingereicht“ markiert werden, damit sie nicht doppelt abgerechnet werden?`)) {
    for (const e of open) { e.status = 'eingereicht'; e.sentToPartner = new Date().toISOString(); await DB.put('entries', e); }
    toast('Als eingereicht markiert'); go(currentTab);
  }
}
async function importPartner(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { return alert('Die Datei konnte nicht gelesen werden.'); }
  if (data.app !== 'weltpolice-belege' || !Array.isArray(data.entries)) return alert('Das ist keine Beleg-Datei dieser App.');
  const existing = await DB.all('entries');
  const ids = new Set(existing.map(e => e.id));
  const hashes = new Set(existing.flatMap(e => e.belege.map(b => b.hash).filter(Boolean)));
  const key = e => `${e.person}|${e.date}|${e.belege.map(b => `${b.currency}:${b.amount}`).sort().join(',')}`;
  const keys = new Set(existing.map(key));
  const fileById = new Map((data.files || []).map(f => [f.id, f]));
  let added = 0, skipped = 0;
  for (const e of data.entries) {
    const dupByHash = e.belege.length && e.belege.every(b => b.hash && hashes.has(b.hash));
    if (ids.has(e.id) || dupByHash || keys.has(key(e))) { skipped++; continue; }
    for (const b of e.belege) {
      const f = fileById.get(b.photoId); if (!f) continue;
      await DB.put('files', { id: f.id, type: f.type, thumb: f.thumb, blob: await (await fetch(f.data)).blob() });
    }
    const ne = { ...e, status: 'offen', fromPartner: true }; delete ne.claimId;
    await DB.put('entries', ne);
    added++;
  }
  // Unterschrift des Partners (Versicherungsnehmer) übernehmen, falls mitgeschickt
  let sigMsg = '';
  if (data.signature) {
    const cur = await getSettings();
    if (cur.signature !== data.signature && (!cur.signature || confirm('Die Datei enthält eine Unterschrift. Soll sie ab jetzt für alle Abrechnungen auf diesem Handy verwendet werden?'))) {
      await saveSettings({ ...cur, signature: data.signature }); sigMsg = '\nDie Unterschrift wurde übernommen.';
    }
  }
  alert(`${added} Belege übernommen${skipped ? `, ${skipped} doppelte übersprungen` : ''}.${sigMsg}`);
  go(currentTab);
}

async function importBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { return alert('Die Datei konnte nicht gelesen werden.'); }
  if (data.app !== 'weltpolice-belege') return alert('Das ist keine Sicherung dieser App.');
  if (data.kind === 'partner') return importPartner(file);
  const parts = [data.settings && 'Einstellungen', data.entries && `${data.entries.length} Belege`].filter(Boolean).join(' und ');
  if (!confirm(`${parts} laden? Vorhandene Einträge mit gleicher Kennung werden ersetzt, alles andere bleibt erhalten.`)) return;
  if (data.cloud) await Cloud.setConfig(data.cloud);
  if (data.settings) {
    const cur = await getSettings();
    const ns = { ...cur, ...data.settings };
    if (!data.settings.signature && cur.signature) ns.signature = cur.signature;
    await saveSettings(ns);
  }
  for (const f of data.files || []) {
    const blob = await (await fetch(f.data)).blob();
    await DB.put('files', { id: f.id, type: f.type, thumb: f.thumb, blob });
  }
  for (const e of data.entries || []) await DB.put('entries', e);
  for (const c of data.claims || []) await DB.put('claims', c);
  toast('Geladen'); go(currentTab);
}

// ---------- Start ----------
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
go('belege');
Cloud.start().then(updateCloudBadge).catch(err => console.warn('Abgleich', err));
takeSharedFiles();
