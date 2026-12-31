'use strict';
// Abgleich zwischen den eigenen Geräten (z. B. Handy und Mac) über ein eigenes Supabase-Projekt.
// Alles wird vor dem Hochladen auf dem Gerät mit dem Belege-Passwort verschlüsselt (AES-GCM).
// Supabase speichert nur verschlüsselte Daten und kann die Belege nicht lesen.
// Die App funktioniert weiter offline; Änderungen werden gemerkt und später abgeglichen.
const Cloud = (() => {
  const KINDS = ['entries', 'claims', 'files'];
  const BUCKET = 'belege';
  const PAGE = 200;
  let cfg = null;        // { url, key, email, userId, session, device, lastPull, lastSync }
  let cryptoKey = null;  // AES-Schlüssel, aus dem Belege-Passwort abgeleitet
  let pending = new Map(); // "art|id" -> "put:7" / "del:8"
  let seq = 0, timer = null, running = false, again = false, saveQ = Promise.resolve(), refreshP = null;
  let status = { state: 'off', msg: '' };
  const listeners = { change: new Set(), status: new Set() };

  // ---------- Hilfsfunktionen ----------
  const enc8 = s => new TextEncoder().encode(s);
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const base = () => cfg.url.replace(/\/+$/, '');
  const active = () => !!(cfg && cfg.session && cryptoKey);
  const saveCfg = () => DB.putRaw('kv', cfg, 'cloud');
  const savePending = () => (saveQ = saveQ.then(() => DB.putRaw('kv', Object.fromEntries(pending), 'cloudOutbox')).catch(() => {}));
  function setStatus(state, msg = '') { status = { state, msg }; listeners.status.forEach(f => f(status)); }

  // ---------- Verschlüsselung ----------
  async function deriveKey(pw, salt) {
    const k = await crypto.subtle.importKey('raw', enc8(pw), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encrypt(bytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, bytes));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return out;
  }
  async function decrypt(u8) {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8.subarray(0, 12) }, cryptoKey, u8.subarray(12)));
  }
  const encJson = async o => b64(await encrypt(enc8(JSON.stringify(o))));
  const decJson = async s => JSON.parse(new TextDecoder().decode(await decrypt(unb64(s))));

  // ---------- Supabase-Zugriff ----------
  function errText(status, body) {
    let m = ''; try { const j = JSON.parse(body); m = j.error_description || j.msg || j.message || j.error || ''; } catch { m = body; }
    if (/invalid login credentials/i.test(m)) return 'E-Mail oder Konto-Passwort stimmt nicht.';
    if (/email not confirmed/i.test(m)) return 'Die E-Mail-Adresse ist bei Supabase noch nicht bestätigt.';
    if (/relation .*sync_items.* does not exist|could not find the table/i.test(m)) return 'Die Tabelle fehlt. Bitte den SQL-Text aus der Anleitung in Supabase ausführen.';
    if (/bucket not found/i.test(m)) return 'Der Speicher „belege“ fehlt. Bitte den SQL-Text aus der Anleitung in Supabase ausführen.';
    if (/invalid api key|no api key/i.test(m)) return 'Der Schlüssel (Publishable/anon key) stimmt nicht.';
    return `Fehler ${status}${m ? ': ' + String(m).slice(0, 160) : ''}`;
  }
  async function raw(path, opt = {}, auth = true) {
    const headers = { apikey: cfg.key, ...(opt.headers || {}) };
    if (auth) { await ensureToken(); headers.Authorization = 'Bearer ' + cfg.session.access; }
    let r;
    try { r = await fetch(base() + path, { ...opt, headers }); }
    catch { const e = new Error('Keine Verbindung zu Supabase. Internet prüfen (oder ist das Projekt pausiert?).'); e.net = true; throw e; }
    if (!r.ok) { const e = new Error(errText(r.status, await r.text().catch(() => ''))); e.status = r.status; throw e; }
    return r;
  }
  function setSession(j) {
    cfg.session = { access: j.access_token, refresh: j.refresh_token, exp: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600) };
    if (j.user && j.user.id) cfg.userId = j.user.id;
    return saveCfg();
  }
  async function ensureToken() {
    if (cfg.session.exp - 120 > Date.now() / 1000) return;
    if (!refreshP) refreshP = (async () => {
      const r = await fetch(base() + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST', headers: { apikey: cfg.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: cfg.session.refresh }),
      }).catch(() => { const e = new Error('Keine Verbindung zu Supabase.'); e.net = true; throw e; });
      if (!r.ok) {
        if (r.status === 400 || r.status === 401 || r.status === 403) { cfg.session = null; await saveCfg(); const e = new Error('Bitte neu anmelden.'); e.status = 401; throw e; }
        throw new Error(errText(r.status, await r.text().catch(() => '')));
      }
      await setSession(await r.json());
    })().finally(() => { refreshP = null; });
    return refreshP;
  }
  const filePath = id => `${BUCKET}/${cfg.userId}/${encodeURIComponent(id)}`;
  async function upsert(rows) {
    if (!rows.length) return;
    await raw('/rest/v1/sync_items?on_conflict=user_id,kind,id', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows),
    });
  }
  const row = (kind, id, data, deleted = false) => ({ user_id: cfg.userId, kind, id, data, deleted, device: cfg.device });

  // ---------- Änderungen merken ----------
  function kindOf(store, key) {
    if (KINDS.includes(store)) return store;
    if (store === 'kv' && key === 'settings') return 'settings';
    return null;
  }
  function track(store, key, op) {
    const kind = kindOf(store, key);
    if (!kind || !active() || key == null) return;
    pending.set(`${kind}|${key}`, `${op}:${++seq}`);
    savePending(); schedule(1500);
  }
  async function queueAll(withSettings = true) {
    for (const kind of KINDS) for (const r of await DB.all(kind)) pending.set(`${kind}|${r.id}`, `put:${++seq}`);
    if (withSettings && await DB.get('kv', 'settings')) pending.set('settings|settings', `put:${++seq}`);
    await savePending();
  }

  // ---------- Hochladen ----------
  async function push() {
    const batch = [];
    const done = [];
    const flush = async () => {
      await upsert(batch.splice(0));
      for (const [k, v] of done.splice(0)) if (pending.get(k) === v) pending.delete(k);
      await savePending();
    };
    for (const [k, v] of [...pending]) {
      const i = k.indexOf('|'), kind = k.slice(0, i), id = k.slice(i + 1), op = v.split(':')[0];
      if (op === 'del') {
        if (kind === 'files') await raw('/storage/v1/object/' + filePath(id), { method: 'DELETE' }).catch(e => { if (e.net) throw e; });
        batch.push(row(kind, id, null, true));
      } else {
        const rec = kind === 'settings' ? await DB.get('kv', 'settings') : await DB.get(kind, id);
        if (!rec) { pending.delete(k); continue; }
        if (kind === 'files') {
          const { blob, ...meta } = rec;
          await raw('/storage/v1/object/' + filePath(id), {
            method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'x-upsert': 'true' },
            body: await encrypt(new Uint8Array(await blob.arrayBuffer())),
          });
          batch.push(row(kind, id, await encJson(meta)));
          done.push([k, v]); await flush(); continue; // Dateien einzeln bestätigen
        }
        batch.push(row(kind, id, await encJson(rec)));
      }
      done.push([k, v]);
      if (batch.length >= 50) await flush();
    }
    await flush();
  }

  // ---------- Herunterladen ----------
  async function applyRow(r) {
    if (r.deleted) { if (KINDS.includes(r.kind)) await DB.delRaw(r.kind, r.id); return; }
    const obj = await decJson(r.data);
    if (r.kind === 'files') {
      const res = await raw('/storage/v1/object/authenticated/' + filePath(r.id));
      obj.blob = new Blob([await decrypt(new Uint8Array(await res.arrayBuffer()))], { type: obj.type });
      await DB.putRaw('files', obj);
    } else if (r.kind === 'settings') await DB.putRaw('kv', obj, 'settings');
    else if (KINDS.includes(r.kind)) await DB.putRaw(r.kind, obj);
  }
  async function pull() {
    let since = cfg.lastPull || '1970-01-01T00:00:00Z', changed = false;
    for (;;) {
      const rows = await (await raw(`/rest/v1/sync_items?select=kind,id,data,deleted,device,updated_at&kind=neq.meta&updated_at=gt.${encodeURIComponent(since)}&order=updated_at.asc&limit=${PAGE}`)).json();
      for (const r of rows) {
        // Eigene Uploads überspringen; noch nicht hochgeladene lokale Änderungen haben Vorrang
        if (r.device !== cfg.device && !pending.has(`${r.kind}|${r.id}`)) {
          try { await applyRow(r); changed = true; }
          catch (e) { if (e.net || e.status === 401 || e.name === 'OperationError') throw e; console.warn('Eintrag übersprungen', r.kind, r.id, e); }
        }
        since = r.updated_at;
        cfg.lastPull = since;
      }
      await saveCfg();
      if (rows.length < PAGE) break;
    }
    return changed;
  }

  // ---------- Ablauf ----------
  async function sync() {
    if (!active()) return;
    if (running) { again = true; return; }
    if (navigator.onLine === false) { setStatus('offline', 'Offline, wird später abgeglichen'); return; }
    running = true; setStatus('busy', 'Abgleich läuft …');
    let changed = false;
    try {
      await push();
      changed = await pull();
      cfg.lastSync = Date.now(); await saveCfg();
      setStatus('ok', pending.size ? `${pending.size} Änderungen warten` : '');
    } catch (e) {
      console.warn('Abgleich', e);
      setStatus(e.status === 401 ? 'login' : e.net ? 'offline' : 'error', e.message);
    } finally {
      running = false;
      if (changed) listeners.change.forEach(f => f());
      if (again) { again = false; schedule(500); }
    }
  }
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(sync, ms); }

  async function start() {
    cfg = await DB.get('kv', 'cloud') || null;
    cryptoKey = await DB.get('kv', 'cloudKey') || null;
    pending = new Map(Object.entries(await DB.get('kv', 'cloudOutbox') || {}));
    seq = Math.max(0, ...[...pending.values()].map(v => +v.split(':')[1] || 0));
    if (!cfg || !cfg.url) return setStatus('off');
    if (!cfg.session || !cryptoKey) return setStatus(cfg.userId ? 'login' : 'off', cfg.userId ? 'Bitte neu anmelden.' : '');
    setStatus('idle'); schedule(300);
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(300); });
  window.addEventListener('online', () => schedule(300));
  setInterval(() => { if (document.visibilityState === 'visible') schedule(0); }, 60000);

  // Verbinden: anmelden, Belege-Passwort prüfen (oder beim ersten Gerät festlegen), alles abgleichen
  async function connect({ url, key, email, password, secret }) {
    url = String(url || '').trim(); key = String(key || '').trim(); email = String(email || '').trim();
    if (/^[a-z0-9]{20}$/.test(url)) url = `https://${url}.supabase.co`;
    if (!/^https:\/\/|^http:\/\/localhost/.test(url)) throw new Error('Bitte die Supabase-Adresse eingeben (beginnt mit https://).');
    if (!key) throw new Error('Bitte den Schlüssel (Publishable key) eingeben.');
    if (!email || !password) throw new Error('Bitte E-Mail und Konto-Passwort eingeben.');
    if (!secret || secret.length < 8) throw new Error('Das Belege-Passwort muss mindestens 8 Zeichen haben.');
    const prev = cfg;
    cfg = { ...(prev && prev.url === url ? prev : {}), url, key, email };
    try {
      const r = await raw('/auth/v1/token?grant_type=password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }, false);
      await setSession(await r.json());
      if (prev && prev.userId && prev.userId !== cfg.userId) { cfg.lastPull = ''; }
      const meta = (await (await raw('/rest/v1/sync_items?select=data&kind=eq.meta&id=eq.key')).json())[0];
      if (meta) {
        const m = JSON.parse(meta.data);
        cryptoKey = await deriveKey(secret, unb64(m.salt));
        let ok = false; try { ok = (await decJson(m.check)) === 'belege-ok'; } catch {}
        if (!ok) { cryptoKey = null; throw new Error('Das Belege-Passwort stimmt nicht mit dem auf dem anderen Gerät überein.'); }
      } else {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        cryptoKey = await deriveKey(secret, salt);
        await upsert([{ user_id: cfg.userId, kind: 'meta', id: 'key', data: JSON.stringify({ salt: b64(salt), check: await encJson('belege-ok') }) }]);
      }
      if (!cfg.device) cfg.device = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      await saveCfg();
      try { await DB.putRaw('kv', cryptoKey, 'cloudKey'); } catch (e) { console.warn('Schlüssel nicht gespeichert', e); }
      // Zweites Gerät: eigene Belege hochladen und mit den vorhandenen zusammenführen,
      // aber die Einstellungen aus der Cloud übernehmen statt sie zu überschreiben.
      await queueAll(!meta);
      setStatus('idle');
      await sync();
      return status;
    } catch (e) {
      if (!cryptoKey) { cfg.session = null; await saveCfg().catch(() => {}); }
      throw e;
    }
  }
  async function disconnect() {
    cfg = cfg ? { url: cfg.url, key: cfg.key, email: cfg.email } : null;
    cryptoKey = null; pending = new Map();
    await DB.putRaw('kv', cfg, 'cloud'); await DB.delRaw('kv', 'cloudKey'); await DB.delRaw('kv', 'cloudOutbox');
    setStatus('off');
  }
  // Adresse und Schlüssel aus einer Einrichtungsdatei übernehmen (ohne Passwörter)
  async function setConfig(c) {
    if (!c || !c.url || active()) return;
    cfg = { ...(cfg || {}), url: c.url, key: c.key, email: c.email || (cfg && cfg.email) || '' };
    await saveCfg();
  }

  return {
    start, track, connect, disconnect, setConfig, sync: () => sync(),
    info: () => ({ ...(cfg || {}), session: undefined, active: active(), pending: pending.size, status }),
    onChange: f => listeners.change.add(f),
    onStatus: f => listeners.status.add(f),
  };
})();
