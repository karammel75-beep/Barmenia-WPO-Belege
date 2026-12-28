'use strict';
// Zahlungen & Vorschüsse – alle Daten bleiben lokal auf dem Gerät (localStorage).

const KEY = 'zahlungen-v1';
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MON_KURZ = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const WAEHRUNGEN = { IDR: 'Rupiah (Rp)', EUR: 'Euro (€)', USD: 'US-Dollar ($)', SGD: 'Sing.-Dollar (S$)' };

let db = load();
const $ = s => document.querySelector(s);
const main = $('#main');

function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && d.posten) return d; } catch (e) { /* leer */ }
  return { posten: [], zahlungen: [] };
}
function save() { localStorage.setItem(KEY, JSON.stringify(db)); }
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Datum & Monat ----------
const pad = n => String(n).padStart(2, '0');
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const ymOf = d => typeof d === 'string' ? d.slice(0, 7) : `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
function addMonths(ym, n) { let [y, m] = ym.split('-').map(Number); m += n; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1; return `${y}-${pad(m)}`; }
const monthLabel = ym => { const [y, m] = ym.split('-').map(Number); return `${MONATE[m - 1]} ${y}`; };
const monthShort = ym => { const [y, m] = ym.split('-').map(Number); return `${MON_KURZ[m - 1]} ${y}`; };
function dueDate(p, ym) { const [y, m] = ym.split('-').map(Number); const last = new Date(y, m, 0).getDate(); return new Date(y, m - 1, Math.min(p.tag, last)); }
const fmtDate = d => { if (typeof d === 'string') { const [y, m, t] = d.split('-').map(Number); d = new Date(y, m - 1, t); } return d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }); };
const fmtDay = d => d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const daysBetween = (a, b) => Math.round((b - a) / 86400000);

// ---------- Beträge ----------
function money(n, cur) {
  const dec = cur === 'IDR' ? 0 : 2;
  const s = Number(n || 0).toLocaleString('de-DE', { minimumFractionDigits: Number.isInteger(n) && cur !== 'IDR' ? 0 : dec, maximumFractionDigits: dec });
  if (cur === 'IDR') return 'Rp ' + s;
  if (cur === 'EUR') return s + ' €';
  if (cur === 'USD') return '$ ' + s;
  return s + ' ' + cur;
}
function parseAmount(v) {
  v = String(v || '').replace(/[^\d.,-]/g, '');
  if (!v) return NaN;
  if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '');
  return Math.round(parseFloat(v) * 100) / 100;
}
const plainAmount = n => Number(n).toLocaleString('de-DE', { maximumFractionDigits: 2 });

// ---------- Berechnung: Zahlungen werden der Reihe nach auf die Monate verteilt ----------
function rateFor(p, ym) {
  let r = p.saetze[0].betrag;
  for (const s of p.saetze) if (s.ab <= ym) r = s.betrag;
  return r;
}
const paymentsOf = p => db.zahlungen.filter(z => z.postenId === p.id).sort((a, b) => a.datum.localeCompare(b.datum) || a.id.localeCompare(b.id));

function compute(p, extra = 0) {
  const t = today();
  const cur = ymOf(t);
  const pays = paymentsOf(p);
  const total = pays.reduce((s, z) => s + z.betrag, 0) + extra;
  let pool = total;
  const months = [];
  let ym = p.start;
  for (let i = 0; i < 600; i++) {
    const soll = rateFor(p, ym);
    if (soll <= 0) break;
    if (ym > addMonths(cur, 1) && pool <= 0.004) break;
    const paid = Math.min(pool, soll);
    pool = Math.round((pool - paid) * 100) / 100;
    months.push({ ym, soll, paid, due: dueDate(p, ym) });
    ym = addMonths(ym, 1);
  }
  const firstOpen = months.find(m => m.paid < m.soll - 0.004);
  const idx = firstOpen ? months.indexOf(firstOpen) : months.length;
  const lastFull = idx > 0 ? months[idx - 1] : null;
  const overdue = months.filter(m => m.due < t && m.paid < m.soll - 0.004);
  const overdueSum = overdue.reduce((s, m) => s + m.soll - m.paid, 0);
  const ahead = months.filter(m => m.due >= t && m.paid >= m.soll - 0.004);
  return { months, total, firstOpen, lastFull, overdue, overdueSum, ahead, cur, today: t, pays };
}

function status(p, c = compute(p)) {
  const cur = p.waehrung;
  const nxt = c.firstOpen;
  const rest = nxt ? nxt.soll - nxt.paid : 0;
  const nxtDays = nxt ? daysBetween(c.today, nxt.due) : 0;
  const partial = nxt && nxt.paid > 0 ? ` (${money(nxt.paid, cur)} davon schon bezahlt)` : '';
  if (c.overdueSum > 0) {
    const ms = c.overdue.map(m => monthShort(m.ym)).join(', ');
    return { cls: 'b-danger', badge: 'Überfällig', head: `Überfällig: ${money(c.overdueSum, cur)}`, sub: `Für ${ms}. Fällig war der ${fmtDay(c.overdue[0].due)}.` };
  }
  if (nxt && nxtDays <= (p.vorlauf ?? 2)) {
    const wann = nxtDays === 0 ? 'heute' : nxtDays === 1 ? 'morgen' : `in ${nxtDays} Tagen`;
    return { cls: 'b-warn', badge: nxtDays === 0 ? 'Heute fällig' : 'Bald fällig', head: `${money(rest, cur)} fällig ${wann}`, sub: `${monthLabel(nxt.ym)}, am ${fmtDate(nxt.due)}${partial}.` };
  }
  if (c.ahead.length) {
    const bis = c.lastFull ? monthLabel(c.lastFull.ym) : '';
    const n = c.ahead.length;
    return { cls: 'b-ahead', badge: `${n} Monat${n > 1 ? 'e' : ''} im Voraus`, head: `Vorausbezahlt bis ${bis}`, sub: `${n} Monat${n > 1 ? 'e' : ''} im Voraus bezahlt. Nächste Zahlung: ${money(rest, cur)} am ${fmtDate(nxt.due)}${partial}.` };
  }
  return { cls: 'b-ok', badge: 'Alles bezahlt', head: 'Alles bezahlt', sub: nxt ? `Nächste Zahlung: ${money(rest, cur)} am ${fmtDate(nxt.due)} (${monthLabel(nxt.ym)})${partial}.` : '' };
}

// ---------- Navigation ----------
let view = { name: 'home' };
function go(v) { view = v; render(); window.scrollTo(0, 0); }
$('#back').onclick = () => go({ name: 'home' });
window.addEventListener('focus', () => { if (!document.querySelector('.sheet-bg')) render(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !document.querySelector('.sheet-bg')) render(); });

function render() {
  const p = view.id && db.posten.find(x => x.id === view.id);
  if (view.name === 'detail' && p) return renderDetail(p);
  view = { name: 'home' };
  renderHome();
}

function renderHome() {
  $('#title').textContent = 'Gehälter und Zahlungen';
  $('#back').hidden = true;
  if (!db.posten.length) {
    main.innerHTML = `
      <div class="card"><div class="big">Willkommen 👋</div>
      <p>Diese App erinnert dich an wiederkehrende Zahlungen und notiert jede Zahlung mit Datum und Betrag. Vorschüsse werden automatisch auf die kommenden Monate angerechnet, so siehst du immer, bis wann schon bezahlt ist.</p>
      <button class="btn" id="new">Erste Zahlung einrichten</button></div>
      ${installHint()}`;
    $('#new').onclick = () => postenForm(null, { name: 'Haushälterin', tag: 9, waehrung: 'IDR' });
    return;
  }
  let html = '';
  for (const p of db.posten) {
    const c = compute(p); const s = status(p, c);
    html += `<div class="card tap" data-id="${p.id}">
      <div class="row" style="align-items:center"><b style="font-size:18px">${esc(p.name)}</b><span style="flex:0 0 auto" class="badge ${s.cls}">${esc(s.badge)}</span></div>
      <div class="small" style="margin-top:2px">${money(rateFor(p, c.cur), p.waehrung)} monatlich, fällig am ${p.tag}.</div>
      <div style="margin-top:8px"><b>${esc(s.head)}</b><div class="small">${esc(s.sub)}</div></div>
    </div>`;
  }
  html += `<button class="btn secondary" id="new">+ Weitere wiederkehrende Zahlung</button>
    <h2>Daten</h2>
    <div class="card"><div class="small">Alle Daten bleiben nur auf diesem Gerät. Eine Sicherung schützt vor Verlust, z. B. bei einem neuen Handy.</div>
    <div class="more"><button class="btn secondary" id="exp">Sicherung speichern</button><label class="btn secondary" style="position:relative">Sicherung laden<input type="file" id="imp" accept=".json,application/json" style="position:absolute;inset:0;opacity:0"></label></div></div>
    ${installHint()}`;
  main.innerHTML = html;
  main.querySelectorAll('[data-id]').forEach(el => el.onclick = () => go({ name: 'detail', id: el.dataset.id }));
  $('#new').onclick = () => postenForm(null, { tag: 9, waehrung: db.posten[0]?.waehrung || 'IDR' });
  $('#exp').onclick = exportBackup;
  $('#imp').onchange = importBackup;
}

function installHint() {
  if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone) return '';
  return `<div class="card small"><b>Als App aufs Handy:</b> iPhone: Seite in Safari öffnen → Teilen → „Zum Home-Bildschirm“. Android: Chrome-Menü ⋮ → „App installieren“.</div>`;
}

function renderDetail(p) {
  $('#title').textContent = p.name;
  $('#back').hidden = false;
  const c = compute(p); const s = status(p, c);
  const cur = p.waehrung;
  const nxt = c.firstOpen;
  let html = `<div class="banner ${s.cls}">${esc(s.head)}<div class="small">${esc(s.sub)}</div></div>
    <button class="btn" id="pay">+ Zahlung eintragen</button>
    <div class="card">
      <div class="kv"><span class="small">Bezahlt bis einschließlich</span><b>${c.lastFull ? monthLabel(c.lastFull.ym) : '–'}</b></div>
      <div class="kv"><span class="small">Nächste Fälligkeit</span><b>${nxt ? fmtDay(nxt.due) + '<br>' + money(nxt.soll - nxt.paid, cur) : '–'}</b></div>
      <div class="kv"><span class="small">Monatsbetrag</span><b>${money(rateFor(p, c.cur), cur)}</b></div>
      <div class="kv"><span class="small">Insgesamt gezahlt (seit ${monthShort(p.start)})</span><b>${money(c.total, cur)}</b></div>
    </div>
    <h2>Monate</h2><div class="card"><table class="months">`;
  const shown = c.months.slice(-Math.max(6, c.months.filter(m => m.ym >= addMonths(c.cur, -3)).length));
  for (const m of shown.slice().reverse()) {
    let b;
    if (m.paid >= m.soll - 0.004) b = m.due >= c.today ? '<span class="badge b-ahead">im Voraus</span>' : '<span class="badge b-ok">bezahlt</span>';
    else if (m.due < c.today) b = `<span class="badge b-danger">${m.paid > 0 ? 'Rest offen' : 'überfällig'}</span>`;
    else b = m.paid > 0 ? '<span class="badge b-warn">teilweise</span>' : '<span class="badge">offen</span>';
    const rest = m.soll - m.paid;
    html += `<tr class="${m.ym === c.cur ? 'now' : ''}"><td>${monthLabel(m.ym)}<div class="small">fällig ${fmtDay(m.due)}</div></td>
      <td class="r">${b}<div class="small">${rest > 0.004 && m.paid > 0 ? 'noch ' + money(rest, cur) : money(m.soll, cur)}</div></td></tr>`;
  }
  html += `</table></div><h2>Zahlungen</h2><div class="card">`;
  if (!c.pays.length) html += `<div class="empty">Noch keine Zahlung eingetragen.</div>`;
  for (const z of c.pays.slice().reverse()) {
    html += `<div class="pay" data-z="${z.id}"><div class="t"><b>${fmtDate(z.datum)}</b>${z.notiz ? `<div class="small">${esc(z.notiz)}</div>` : ''}</div><div class="a">${money(z.betrag, cur)}</div></div>`;
  }
  html += `</div>
    <h2>Erinnerung</h2>
    <div class="card"><div class="small">Die App zeigt beim Öffnen an, was fällig ist. Damit dein Handy dich auch erinnert, wenn die App zu ist, füge einmalig einen monatlichen Kalendertermin hinzu (Hinweis ${p.vorlauf ?? 2} Tag${(p.vorlauf ?? 2) === 1 ? '' : 'e'} vorher und am Fälligkeitstag morgens).</div>
    <button class="btn secondary" id="ics">📅 Monatliche Erinnerung in den Kalender</button></div>
    <div class="more"><button class="btn secondary" id="edit">Einstellungen</button><button class="btn secondary" id="share">Übersicht teilen</button></div>`;
  main.innerHTML = html;
  $('#pay').onclick = () => payForm(p);
  $('#edit').onclick = () => postenForm(p);
  $('#ics').onclick = () => calendar(p);
  $('#share').onclick = () => shareSummary(p);
  main.querySelectorAll('[data-z]').forEach(el => el.onclick = () => payForm(p, db.zahlungen.find(z => z.id === el.dataset.z)));
}

// ---------- Formulare ----------
function sheet(html) {
  const bg = document.createElement('div');
  bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet">${html}</div>`;
  bg.addEventListener('click', e => { if (e.target === bg) close(); });
  document.body.appendChild(bg);
  document.body.style.overflow = 'hidden';
  function close() { bg.remove(); document.body.style.overflow = ''; render(); }
  return { el: bg, q: s => bg.querySelector(s), close };
}

function monthPicker(name, val) {
  const [y, m] = val.split('-').map(Number);
  const yNow = new Date().getFullYear();
  let years = ''; for (let i = yNow - 3; i <= yNow + 3; i++) years += `<option ${i === y ? 'selected' : ''}>${i}</option>`;
  return `<div class="row"><select name="${name}-m">${MONATE.map((n, i) => `<option value="${i + 1}" ${i + 1 === m ? 'selected' : ''}>${n}</option>`).join('')}</select><select name="${name}-y">${years}</select></div>`;
}
const readMonth = (sh, name) => `${sh.q(`[name=${name}-y]`).value}-${pad(sh.q(`[name=${name}-m]`).value)}`;

function payForm(p, z) {
  const c = compute(p);
  const cur = p.waehrung;
  const rate = rateFor(p, c.firstOpen?.ym || c.cur);
  const rest = c.firstOpen ? c.firstOpen.soll - c.firstOpen.paid : rate;
  const sh = sheet(`
    <h3>${z ? 'Zahlung bearbeiten' : 'Zahlung eintragen'}</h3><div class="small">${esc(p.name)}</div>
    <label>Datum der Zahlung</label><input type="date" name="datum" value="${z ? z.datum : isoDate(today())}">
    <label>Betrag (${esc(cur)})</label><input name="betrag" inputmode="decimal" autocomplete="off" placeholder="z. B. ${plainAmount(rate)}" value="${z ? plainAmount(z.betrag) : ''}">
    ${z ? '' : `<div class="chips">
      ${c.overdueSum > 0 ? `<button data-v="${c.overdueSum}">Überfälliges: ${money(c.overdueSum, cur)}</button>` : ''}
      ${rest !== rate && rest > 0 ? `<button data-v="${rest}">Rest ${monthShort(c.firstOpen.ym)}: ${money(rest, cur)}</button>` : ''}
      <button data-v="${rate}">1 Monat</button><button data-v="${rate * 2}">2 Monate</button><button data-v="${rate * 3}">3 Monate</button></div>`}
    <label>Notiz (optional)</label><input name="notiz" placeholder="z. B. Vorschuss, bar, Überweisung" value="${esc(z?.notiz || '')}">
    <div class="hint" id="prev"></div>
    <button class="btn" id="ok">Speichern</button>
    ${z ? '<button class="btn danger" id="del">Zahlung löschen</button>' : ''}
    <button class="btn secondary" id="cancel">Abbrechen</button>`);
  const inp = sh.q('[name=betrag]');
  function preview() {
    const v = parseAmount(inp.value);
    const extra = (isNaN(v) ? 0 : v) - (z ? z.betrag : 0);
    const c2 = compute(p, extra);
    const n = c2.firstOpen;
    let t = c2.lastFull ? `Danach bezahlt bis einschließlich <b>${monthLabel(c2.lastFull.ym)}</b>.` : 'Danach ist noch kein Monat vollständig bezahlt.';
    if (n && n.paid > 0) t += ` Für ${monthLabel(n.ym)} sind dann ${money(n.paid, cur)} von ${money(n.soll, cur)} bezahlt.`;
    if (c2.overdueSum > 0) t += ` Noch überfällig: ${money(c2.overdueSum, cur)}.`;
    sh.q('#prev').innerHTML = t;
  }
  inp.oninput = preview;
  inp.onblur = () => { const v = parseAmount(inp.value); if (!isNaN(v)) inp.value = plainAmount(v); };
  sh.el.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { inp.value = plainAmount(Number(b.dataset.v)); preview(); });
  preview();
  sh.q('#cancel').onclick = sh.close;
  if (z) sh.q('#del').onclick = () => {
    if (!confirm(`Zahlung vom ${fmtDate(z.datum)} über ${money(z.betrag, cur)} löschen?`)) return;
    db.zahlungen = db.zahlungen.filter(x => x.id !== z.id); save(); sh.close(); toast('Zahlung gelöscht');
  };
  sh.q('#ok').onclick = () => {
    const betrag = parseAmount(inp.value);
    const datum = sh.q('[name=datum]').value;
    if (!(betrag > 0)) { inp.focus(); return toast('Bitte einen Betrag eingeben'); }
    if (!datum) return toast('Bitte ein Datum wählen');
    const notiz = sh.q('[name=notiz]').value.trim();
    if (z) Object.assign(z, { datum, betrag, notiz });
    else db.zahlungen.push({ id: uid(), postenId: p.id, datum, betrag, notiz });
    save(); sh.close();
    const c3 = compute(p);
    toast(c3.lastFull ? `Gespeichert. Bezahlt bis ${monthLabel(c3.lastFull.ym)}` : 'Gespeichert');
  };
}

function postenForm(p, defaults = {}) {
  const d = p || { name: '', tag: 9, waehrung: 'IDR', vorlauf: 2, start: ymOf(today()), ...defaults };
  const cur = ymOf(today());
  const rateNow = p ? rateFor(p, cur) : '';
  const custom = !WAEHRUNGEN[d.waehrung];
  const sh = sheet(`
    <h3>${p ? 'Einstellungen' : 'Wiederkehrende Zahlung einrichten'}</h3>
    <label>Name (an wen / wofür)</label><input name="name" value="${esc(d.name)}" placeholder="z. B. Haushälterin">
    <div class="row"><div><label>Betrag pro Monat</label><input name="betrag" inputmode="decimal" autocomplete="off" value="${rateNow === '' ? '' : plainAmount(rateNow)}" placeholder="z. B. 3.000.000"></div>
    <div><label>Währung</label><select name="waehrung">${Object.entries(WAEHRUNGEN).map(([k, v]) => `<option value="${k}" ${k === d.waehrung ? 'selected' : ''}>${v}</option>`).join('')}<option value="_" ${custom ? 'selected' : ''}>Andere…</option></select></div></div>
    <div id="cw" ${custom ? '' : 'hidden'}><label>Währungs-Kürzel</label><input name="cw" value="${custom ? esc(d.waehrung) : ''}" placeholder="z. B. CHF" maxlength="5"></div>
    ${p ? `<label>Neuer Betrag gilt ab</label>${monthPicker('ab', c0(p))}<div class="small">Nur wichtig, wenn du den Betrag änderst. Frühere Monate behalten den alten Betrag.</div>` : ''}
    <div class="row"><div><label>Fällig am Tag</label><select name="tag">${Array.from({ length: 31 }, (_, i) => `<option ${i + 1 === d.tag ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></div>
    <div><label>Erinnern … vorher</label><select name="vorlauf">${[0, 1, 2, 3, 5, 7].map(n => `<option value="${n}" ${n === (d.vorlauf ?? 2) ? 'selected' : ''}>${n === 0 ? 'am selben Tag' : n + (n === 1 ? ' Tag' : ' Tage')}</option>`).join('')}</select></div></div>
    <label>Erster Monat, der gezählt wird</label>${monthPicker('start', d.start)}
    <div class="small">Ab diesem Monat rechnet die App. Hast du schon Vorschüsse gezahlt, trage sie danach einfach als Zahlungen mit ihrem Datum ein.</div>
    ${p && p.saetze.length > 1 ? `<div class="hint">Betragsänderungen: ${p.saetze.map(s => `ab ${monthShort(s.ab)}: ${money(s.betrag, p.waehrung)}`).join(' · ')}</div>` : ''}
    <button class="btn" id="ok">Speichern</button>
    ${p ? '<button class="btn danger" id="del">Diese Zahlung samt Verlauf löschen</button>' : ''}
    <button class="btn secondary" id="cancel">Abbrechen</button>`);
  function c0(p) { const c = compute(p); return c.firstOpen ? c.firstOpen.ym : cur; }
  sh.q('[name=waehrung]').onchange = e => { sh.q('#cw').hidden = e.target.value !== '_'; };
  const bi = sh.q('[name=betrag]');
  bi.onblur = () => { const v = parseAmount(bi.value); if (!isNaN(v)) bi.value = plainAmount(v); };
  sh.q('#cancel').onclick = sh.close;
  if (p) sh.q('#del').onclick = () => {
    if (!confirm(`„${p.name}“ mit allen eingetragenen Zahlungen löschen? Das kann nicht rückgängig gemacht werden.`)) return;
    db.posten = db.posten.filter(x => x.id !== p.id);
    db.zahlungen = db.zahlungen.filter(z => z.postenId !== p.id);
    save(); view = { name: 'home' }; sh.close(); toast('Gelöscht');
  };
  sh.q('#ok').onclick = () => {
    const name = sh.q('[name=name]').value.trim();
    const betrag = parseAmount(bi.value);
    let waehrung = sh.q('[name=waehrung]').value;
    if (waehrung === '_') waehrung = sh.q('[name=cw]').value.trim().toUpperCase();
    if (!name) return toast('Bitte einen Namen eingeben');
    if (!(betrag > 0)) return toast('Bitte den Betrag pro Monat eingeben');
    if (!waehrung) return toast('Bitte eine Währung wählen');
    const start = readMonth(sh, 'start');
    const tag = Number(sh.q('[name=tag]').value);
    const vorlauf = Number(sh.q('[name=vorlauf]').value);
    if (p) {
      let ab = readMonth(sh, 'ab');
      if (ab < start) ab = start;
      Object.assign(p, { name, waehrung, tag, vorlauf, start });
      if (rateFor(p, ab) !== betrag) {
        p.saetze = p.saetze.filter(s => s.ab < ab);
        p.saetze.push({ ab, betrag });
      }
      // Startmonat verschoben: erster Satz gilt ab Start
      p.saetze.sort((a, b) => a.ab.localeCompare(b.ab));
      const before = p.saetze.filter(s => s.ab <= start);
      const keep = before.length ? before[before.length - 1].betrag : p.saetze[0].betrag;
      p.saetze = [{ ab: start, betrag: keep }, ...p.saetze.filter(s => s.ab > start)];
      save(); sh.close(); toast('Gespeichert');
    } else {
      const np = { id: uid(), name, waehrung, tag, vorlauf, start, saetze: [{ ab: start, betrag }] };
      db.posten.push(np); save();
      view = { name: 'detail', id: np.id };
      sh.close();
      toast('Eingerichtet. Jetzt Kalender-Erinnerung hinzufügen 📅');
    }
  };
}

// ---------- Kalender-Erinnerung (.ics) ----------
function icsFor(p) {
  const c = compute(p);
  const first = dueDate(p, dueDate(p, c.cur) < c.today ? addMonths(c.cur, 1) : c.cur);
  const d = isoDate(first).replace(/-/g, '');
  const next = new Date(first); next.setDate(next.getDate() + 1);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const v = p.vorlauf ?? 2;
  const rule = p.tag >= 29 ? `FREQ=MONTHLY;BYMONTHDAY=${p.tag === 31 ? -1 : p.tag}` : `FREQ=MONTHLY;BYMONTHDAY=${p.tag}`;
  const appUrl = location.href.split('#')[0].split('?')[0];
  const txt = s => s.replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const alarm = (trig, desc) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${txt(desc)}`, `TRIGGER:${trig}`, 'END:VALARM'];
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Zahlungen-App//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', `UID:zahlung-${p.id}@zahlungen-app`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${isoDate(next).replace(/-/g, '')}`, `RRULE:${rule}`,
    `SUMMARY:${txt(`💰 ${p.name} bezahlen`)}`,
    `DESCRIPTION:${txt(`Monatliche Zahlung an ${p.name} (${money(rateFor(p, c.cur), p.waehrung)}). Vor dem Bezahlen in der App „Gehälter und Zahlungen“ nachsehen, ob schon im Voraus bezahlt wurde:\n${appUrl}`)}`,
    `URL:${appUrl}`, 'TRANSP:TRANSPARENT',
    ...(v > 0 ? alarm(v === 1 ? '-PT15H' : `-P${v - 1}DT15H`, `${p.name}: Zahlung in ${v} Tag${v > 1 ? 'en' : ''} fällig`) : []),
    ...alarm('PT8H', `${p.name}: Zahlung heute fällig`),
    'END:VEVENT', 'END:VCALENDAR'];
  return lines.join('\r\n') + '\r\n';
}

async function calendar(p) {
  const ics = icsFor(p);
  const fname = `Erinnerung-${p.name.replace(/[^\wäöüÄÖÜß-]+/g, '_')}.ics`;
  const file = new File([ics], fname, { type: 'text/calendar' });
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const sh = sheet(`<h3>Monatliche Erinnerung</h3>
    <div class="small">Termin „💰 ${esc(p.name)} bezahlen“ jeden Monat am ${p.tag}., mit Hinweis ${(p.vorlauf ?? 2) ? `${p.vorlauf ?? 2} Tag${(p.vorlauf ?? 2) === 1 ? '' : 'e'} vorher um 9 Uhr und ` : ''}am Tag selbst um 8 Uhr.</div>
    <button class="btn" id="open">In den Kalender übernehmen</button>
    ${navigator.canShare && navigator.canShare({ files: [file] }) ? '<button class="btn secondary" id="sh">Kalender-Datei teilen …</button>' : ''}
    <div class="hint">${isIOS ? 'iPhone: Nach dem Tippen erscheint der Termin, dann oben rechts „Hinzufügen“ wählen. Öffnet sich stattdessen nur eine Datei, im Teilen-Menü „Kalender“ wählen.' : 'Die Datei mit deiner Kalender-App öffnen (z. B. Google Kalender) und den Termin speichern.'} Das musst du nur einmal machen, der Termin wiederholt sich jeden Monat.</div>
    <button class="btn secondary" id="cancel">Schließen</button>`);
  sh.q('#cancel').onclick = sh.close;
  sh.q('#open').onclick = () => {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url; a.download = fname; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const shb = sh.q('#sh');
  if (shb) shb.onclick = () => navigator.share({ files: [file], title: fname }).catch(() => {});
}

// ---------- Teilen & Sicherung ----------
function shareSummary(p) {
  const c = compute(p); const s = status(p, c); const cur = p.waehrung;
  let t = `${p.name}: ${money(rateFor(p, c.cur), cur)} monatlich, fällig am ${p.tag}.\n${s.head}. ${s.sub}\n\nZahlungen:\n`;
  t += c.pays.slice().reverse().slice(0, 12).map(z => `• ${fmtDay(new Date(z.datum + 'T00:00'))}: ${money(z.betrag, cur)}${z.notiz ? ' (' + z.notiz + ')' : ''}`).join('\n') || '–';
  if (navigator.share) navigator.share({ text: t }).catch(() => {});
  else navigator.clipboard?.writeText(t).then(() => toast('In die Zwischenablage kopiert'));
}

async function exportBackup() {
  const json = JSON.stringify({ app: 'zahlungen', version: 1, gespeichert: new Date().toISOString(), ...db }, null, 2);
  const file = new File([json], `Gehaelter-und-Zahlungen-Sicherung-${isoDate(today())}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a'); a.href = url; a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function importBackup(e) {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.posten) || !Array.isArray(d.zahlungen)) throw new Error();
    if (!confirm(`Sicherung laden? ${d.posten.length} Posten und ${d.zahlungen.length} Zahlungen. Die aktuellen Daten auf diesem Gerät werden ersetzt.`)) return;
    db = { posten: d.posten, zahlungen: d.zahlungen }; save(); render(); toast('Sicherung geladen');
  } catch (err) { toast('Das ist keine gültige Sicherungsdatei'); }
  e.target.value = '';
}

function toast(msg) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 3200);
}

render();
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
