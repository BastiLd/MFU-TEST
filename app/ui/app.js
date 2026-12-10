'use strict';
/* ============================================================
   WebHafen — UI (SPA, kein Framework)
   ============================================================ */

const $ = sel => document.querySelector(sel);
const app = $('#app');
let SITES = [];
let OVERVIEW = null;
let liveTimer = null;

/* ---------------------------- Helfer ---------------------------- */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtNum(n) {
  n = +n || 0;
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.', ',') + ' M';
  if (n >= 1e4) return (n / 1e3).toFixed(1).replace('.', ',') + ' k';
  return n.toLocaleString('de-AT');
}
function fmtBytes(b) {
  b = +b || 0;
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0; while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return (i ? b.toFixed(1).replace('.', ',') : b) + ' ' + u[i];
}
function fmtMs(sec) { return Math.round((+sec || 0) * 1000) + ' ms'; }
function fmtDateShort(d) { const [, m, day] = d.split('-'); return day + '.' + m + '.'; }
function toast(msg, kind) {
  const el = document.createElement('div');
  el.className = 'toast ' + (kind || '');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .4s'; setTimeout(() => el.remove(), 400); }, 4200);
}
async function api(path, opts) {
  opts = opts || {};
  opts.headers = Object.assign({ 'X-WH': '1' }, opts.headers || {});
  if (opts.json !== undefined) {
    opts.body = JSON.stringify(opts.json);
    opts.headers['Content-Type'] = 'application/json';
    delete opts.json;
  }
  const r = await fetch(path, opts);
  let data = {};
  try { data = await r.json(); } catch (_) {}
  if (r.status === 401 && path !== '/api/me') { renderLogin(); throw new Error('Nicht angemeldet'); }
  if (!r.ok || data.ok === false) throw new Error(data.error || ('Fehler ' + r.status));
  if (data.caddyError) toast('⚠️ Caddy: ' + data.caddyError, 'err');
  return data;
}
function siteURL(site) {
  // Eigene Adresse schlaegt die automatische aus Host und Port
  return (site && site.publicUrl) ? site.publicUrl : 'http://' + location.hostname + ':' + site.port;
}
function stopTimers() {
  if (liveTimer) { clearInterval(liveTimer); liveTimer = null; }
  stopPanelTsTimer();
  if (window.WebHafenGitHub) window.WebHafenGitHub.stop();
}

/* ---------------------------- Tailscale ---------------------------- */
function tailscaleConnectionText(ts) {
  if (!ts.available) return 'Tailscale ist in diesem Image nicht verfügbar. Bitte das neue WebHafen-Image installieren.';
  if (ts.error) return ts.error;
  if (ts.source === 'environment') return 'Auth-Key ist über die Container-Einstellungen hinterlegt.';
  return ts.configured ? 'Auth-Key ist gespeichert.' : 'Noch kein Tailscale Auth-Key hinterlegt.';
}
function tailscaleHostname(name) {
  return String(name || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63).replace(/-+$/g, '');
}
function tailscaleEditor(prefix, ts, value) {
  value = value || {};
  return '<div style="display:grid;gap:12px">' +
    '<p class="muted" style="font-size:.84rem;line-height:1.6">' + esc(tailscaleConnectionText(ts)) +
    (!ts.configured ? ' <a href="#/system" target="_blank" rel="noopener">Unter System → Tailscale einrichten</a>, danach hier auf Create drücken.' : '') + '</p>' +
    '<label class="fld">Name der Tailscale-Adresse<input id="' + prefix + 'Hostname" value="' + esc(value.hostname || '') +
    '" placeholder="bot-studio" maxlength="63" pattern="[a-z0-9]([a-z0-9-]*[a-z0-9])?"' + (value.hostname ? ' readonly' : '') + '>' +
    '<span class="muted" style="font-size:.82rem;font-weight:400">Nur den Namen eingeben, z. B. bot-studio. Deine Endung .&lt;tailnet&gt;.ts.net und HTTPS kommen automatisch hinzu.' +
    (value.hostname ? ' Für einen anderen Namen die bestehende Adresse zuerst entfernen.' : '') + '</span></label>' +
    '<label class="fld">Zugriff<select id="' + prefix + 'Mode">' +
    '<option value="private"' + (value.mode !== 'public' ? ' selected' : '') + '>Privat — Tailscale Serve</option>' +
    '<option value="public"' + (value.mode === 'public' ? ' selected' : '') + '>Öffentlich im Internet — Tailscale Funnel</option></select></label>' +
    '<p id="' + prefix + 'AccessHint" class="muted" style="font-size:.84rem;line-height:1.6"></p>' +
    '<p class="muted" style="font-size:.82rem;line-height:1.6">Jede Website erhält ein eigenes Tailscale-Gerät. Die Freigabe deiner Zima an Freunde wird nicht übernommen. ' +
    'Teile das neue Gerät unter <a href="https://login.tailscale.com/admin/machines" target="_blank" rel="noopener noreferrer">Tailscale → Machines → Share</a> mit deinen Freunden.</p>' +
    '<p id="' + prefix + 'Error" role="status" style="font-size:.84rem;color:var(--err)"></p></div>';
}
function bindTailscaleEditor(prefix) {
  const sel = $('#' + prefix + 'Mode');
  const update = () => {
    const hint = $('#' + prefix + 'AccessHint');
    hint.textContent = sel.value === 'public'
      ? 'Öffentlich: Jeder mit dieser Adresse kann die Website ohne Tailscale aufrufen. Die Website benötigt bei privaten Inhalten einen eigenen Login.'
      : 'Privat: Zugriff nur über Tailscale gemäß deinen Zugriffsregeln und Gerätefreigaben. Freunde benötigen Tailscale und eine Freigabe für dieses neue Gerät.';
    hint.style.color = sel.value === 'public' ? 'var(--warn)' : 'var(--muted)';
  };
  sel.addEventListener('change', update); update();
}
function tailscaleValues(prefix) {
  const input = $('#' + prefix + 'Hostname');
  const hostname = input.value.trim().toLowerCase();
  if (!hostname || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(hostname)) {
    input.focus(); throw new Error('Bitte einen Namen mit 1–63 kleinen Buchstaben, Ziffern oder Bindestrichen eingeben. Kein Bindestrich am Anfang oder Ende.');
  }
  return { hostname, mode: $('#' + prefix + 'Mode').value };
}
function tailscaleSiteStatus(site) {
  const ts = site.tailscale;
  if (!ts) return '';
  const label = ts.status === 'ready' ? 'Adresse eingerichtet' : ts.status === 'starting' ? 'Adresse wird eingerichtet …' : ts.status === 'paused' ? 'Website und Tailscale-Adresse pausiert' : 'Einrichtung fehlgeschlagen';
  return '<div style="display:grid;gap:8px;font-size:.84rem;line-height:1.6">' +
    '<p role="status"><b>' + esc(label) + '</b> · ' + (ts.mode === 'public' ? 'Öffentlich (Funnel)' : 'Privat (Serve)') + '</p>' +
    (ts.url && ts.status === 'ready' ? '<a href="' + esc(ts.url) + '" target="_blank" rel="noopener noreferrer" style="overflow-wrap:anywhere">' + esc(ts.url) + '</a>' : '') +
    (ts.error ? '<p style="color:var(--err)">' + esc(ts.error) + '</p>' : '') +
    '<p class="muted">Freunde brauchen eine eigene Freigabe für dieses Website-Gerät: ' +
    '<a href="https://login.tailscale.com/admin/machines" target="_blank" rel="noopener noreferrer">Machines → Share</a>.</p>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
    '<button class="btn ghost sm" id="tsEditDomain"' + (ts.status === 'starting' ? ' disabled' : '') + '>' + (ts.status === 'error' ? 'Erneut versuchen' : 'Zugriff ändern') + '</button>' +
    '<button class="btn ghost sm" id="tsRefreshDomain">Status prüfen</button>' +
    '<button class="btn ghost sm" id="tsRemoveDomain">Tailscale-Adresse entfernen</button></div></div>';
}
async function openTailscaleModal(site) {
  try {
    const ts = await api('/api/tailscale');
    modal('<h3>Create Domain using Tailscale</h3>', tailscaleEditor('dTs', ts, site.tailscale || { hostname: '' }),
      '<button class="btn ghost" data-close>Abbrechen</button><button class="btn" id="dTsCreate"' + (!ts.available ? ' disabled' : '') + '>Create</button>');
    if (!site.tailscale) $('#dTsHostname').value = tailscaleHostname(site.name);
    bindTailscaleEditor('dTs');
    $('#dTsCreate').addEventListener('click', async () => {
      const btn = $('#dTsCreate');
      try {
        const values = tailscaleValues('dTs'); btn.disabled = true; btn.textContent = 'Wird gestartet …';
        const d = await api('/api/sites/' + site.slug + '/tailscale', { method: 'POST', json: values });
        closeModal(); toast('Tailscale-Adresse wird eingerichtet …'); await renderSiteSettings(d.site);
      } catch (e) {
        if ($('#dTsError')) $('#dTsError').textContent = e.message;
        if (btn.isConnected) { btn.disabled = false; btn.textContent = 'Create'; }
      }
    });
  } catch (e) { toast(e.message, 'err'); }
}
function watchTailscaleSite(slug) {
  const started = Date.now(); let busy = false;
  liveTimer = setInterval(async () => {
    if (busy || !$('#tsDomainStatus') || location.hash !== '#/site/' + slug + '/settings') return;
    if (Date.now() - started > 180000) {
      stopTimers(); toast('Die Einrichtung läuft noch. Mit „Status prüfen“ kannst du den aktuellen Stand abrufen.'); return;
    }
    busy = true;
    try {
      const d = await api('/api/sites/' + slug + '/tailscale');
      if (location.hash !== '#/site/' + slug + '/settings') return;
      if (!d.site.tailscale || d.site.tailscale.status !== 'starting') {
        stopTimers();
        if (d.site.tailscale && d.site.tailscale.status === 'ready') toast('Tailscale-Adresse eingerichtet ✓', 'ok');
        await renderSiteSettings(d.site);
      }
    } catch (e) { stopTimers(); toast(e.message, 'err'); }
    finally { busy = false; }
  }, 2500);
}

/* ------------------- WebHafen selbst über Tailscale ------------------- */
function panelTsLabel(panel) {
  const ts = panel && panel.tailscale;
  if (!ts) return '🔗 Über Tailscale erreichbar machen';
  if (ts.status === 'ready') return '🔗 Tailscale-Adresse';
  if (ts.status === 'starting') return '⏳ Tailscale wird eingerichtet …';
  return '⚠️ Tailscale-Adresse prüfen';
}
function panelTsFab(panel) {
  const ts = panel && panel.tailscale;
  const cls = !ts ? '' : ts.status === 'ready' ? ' ok' : ts.status === 'starting' ? ' busy' : ' err';
  return '<button class="ts-fab' + cls + '" id="panelTsBtn" title="WebHafen von unterwegs über Tailscale öffnen">' + esc(panelTsLabel(panel)) + '</button>';
}
let panelTsTimer = null;
function stopPanelTsTimer() { if (panelTsTimer) { clearInterval(panelTsTimer); panelTsTimer = null; } }
function updatePanelFab(panel) {
  const b = $('#panelTsBtn'); if (!b) return;
  b.outerHTML = panelTsFab(panel);
  $('#panelTsBtn').addEventListener('click', openPanelTsModal);
}
async function openPanelTsModal() {
  stopPanelTsTimer();
  let d;
  try { d = await api('/api/panel/tailscale'); } catch (e) { return toast(e.message, 'err'); }
  const panel = d.panel, ts = panel.tailscale;
  updatePanelFab(panel);
  let body, foot = '<button class="btn ghost" data-close>Schließen</button>';
  const help = '<p class="muted" style="font-size:.82rem;line-height:1.6">Die Adresse funktioniert auf allen Geräten, auf denen Tailscale mit deinem Konto läuft — auch unterwegs. ' +
    'Sie ist <b>privat</b> (nicht öffentlich im Internet). Angemeldet wird wie gewohnt mit dem WebHafen-Passwort.</p>';
  if (ts && ts.status === 'ready') {
    body = '<div style="display:grid;gap:14px">' +
      '<p style="font-size:.9rem">WebHafen ist über Tailscale erreichbar unter:</p>' +
      '<div class="ts-url"><a href="' + esc(ts.url) + '" target="_blank" rel="noopener noreferrer">' + esc(ts.url) + '</a></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" id="pTsCopy">📋 Kopieren</button>' +
      '<a class="btn ghost sm" href="' + esc(ts.url) + '" target="_blank" rel="noopener noreferrer">↗ Öffnen</a></div>' + help + '</div>';
    foot = '<button class="btn ghost" id="pTsRemove">Adresse entfernen</button>' + foot;
  } else if (ts && ts.status === 'starting') {
    body = '<div style="display:grid;gap:12px"><p role="status"><b>Adresse „' + esc(ts.hostname) + '“ wird eingerichtet …</b></p>' +
      '<p class="muted" style="font-size:.84rem">Das dauert meist 10–30 Sekunden. Dieses Fenster aktualisiert sich von selbst.</p>' + help + '</div>';
  } else if (ts) {
    body = '<div style="display:grid;gap:12px"><p><b>Einrichtung fehlgeschlagen</b></p>' +
      '<p style="color:var(--err);font-size:.86rem;line-height:1.6">' + esc(ts.error || 'Unbekannter Fehler') + '</p>' + help + '</div>';
    foot = '<button class="btn ghost" id="pTsRemove">Adresse entfernen</button><button class="btn" id="pTsRetry">Erneut versuchen</button>' + foot;
  } else {
    body = '<div style="display:grid;gap:12px">' +
      '<p class="muted" style="font-size:.84rem;line-height:1.6">' + esc(tailscaleConnectionText(d)) +
      (!d.configured ? ' <a href="#/system" data-close>Unter System → Tailscale den Auth-Key hinterlegen</a>, danach hier auf Erstellen drücken.' : '') + '</p>' +
      '<label class="fld">Name der Adresse<input id="pTsHostname" value="webhafen" maxlength="63">' +
      '<span class="muted" style="font-size:.82rem;font-weight:400">Daraus wird <b>https://<span id="pTsPreview">webhafen</span>.&lt;dein-tailnet&gt;.ts.net</b></span></label>' +
      help + '<p id="pTsError" role="status" style="font-size:.84rem;color:var(--err)"></p></div>';
    foot = foot + '<button class="btn" id="pTsCreate"' + (!d.available || !d.configured ? ' disabled' : '') + '>Adresse erstellen</button>';
  }
  modal('<h3>⚓ WebHafen über Tailscale</h3>', body, foot);
  $('#modal').querySelectorAll('a[data-close]').forEach(a => a.addEventListener('click', closeModal));
  const create = async hostname => {
    await api('/api/panel/tailscale', { method: 'POST', json: { hostname } });
    toast('Tailscale-Adresse wird eingerichtet …'); openPanelTsModal();
  };
  if ($('#pTsHostname')) $('#pTsHostname').addEventListener('input', e => { $('#pTsPreview').textContent = tailscaleHostname(e.target.value) || '…'; });
  if ($('#pTsCreate')) $('#pTsCreate').addEventListener('click', async () => {
    const btn = $('#pTsCreate'), host = tailscaleHostname($('#pTsHostname').value);
    if (!host) { $('#pTsError').textContent = 'Bitte einen Namen eingeben.'; return; }
    btn.disabled = true; btn.textContent = 'Wird gestartet …';
    try { await create(host); } catch (e) { $('#pTsError').textContent = e.message; btn.disabled = false; btn.textContent = 'Adresse erstellen'; }
  });
  if ($('#pTsRetry')) $('#pTsRetry').addEventListener('click', async () => {
    try { await create(ts.hostname); } catch (e) { toast(e.message, 'err'); }
  });
  if ($('#pTsRemove')) $('#pTsRemove').addEventListener('click', async () => {
    if (!confirm('Tailscale-Adresse von WebHafen wirklich entfernen?')) return;
    try { const r = await api('/api/panel/tailscale', { method: 'DELETE' }); closeModal(); updatePanelFab(r.panel); toast('Adresse entfernt', 'ok'); }
    catch (e) { toast(e.message, 'err'); }
  });
  if ($('#pTsCopy')) $('#pTsCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(ts.url); toast('Adresse kopiert ✓', 'ok'); }
    catch (_) { prompt('Adresse kopieren:', ts.url); }
  });
  if (ts && ts.status === 'starting') {
    const started = Date.now();
    panelTsTimer = setInterval(async () => {
      if (!$('#modal') || Date.now() - started > 180000) return stopPanelTsTimer();
      try {
        const r = await api('/api/panel/tailscale');
        if (!r.panel.tailscale || r.panel.tailscale.status !== 'starting') {
          stopPanelTsTimer();
          if (r.panel.tailscale && r.panel.tailscale.status === 'ready') toast('WebHafen ist jetzt über Tailscale erreichbar ✓', 'ok');
          openPanelTsModal();
        }
      } catch (_) { stopPanelTsTimer(); }
    }, 2500);
  }
}

/* ------------------- Server-Festplatten für Websites ------------------- */
function mountRows(mounts, site) {
  if (!mounts.length) return '<p class="muted" style="font-size:.86rem">Noch keine Ordner freigegeben.</p>';
  return mounts.map((m, i) =>
    '<div class="mount-row" data-i="' + i + '">' +
    '<label class="fld">Adresse<div style="display:flex;align-items:center;gap:4px"><span class="muted">/</span>' +
    '<input data-k="path" value="' + esc(m.path) + '" placeholder="filme" maxlength="40" style="flex:1"><span class="muted">/</span></div></label>' +
    '<label class="fld">Ordner auf dem Server<div style="display:flex;gap:6px"><input value="' + esc(m.source || '') + '" readonly placeholder="(noch kein Ordner gewählt)" style="flex:1">' +
    '<button class="btn ghost sm" type="button" data-act="pick">📂 Wählen</button></div></label>' +
    '<label class="fld" style="grid-template-columns:1fr auto;display:grid;align-items:center">Ordnerliste abrufbar' +
    '<span class="switch"><input type="checkbox" data-k="browse"' + (m.browse ? ' checked' : '') + '><span></span></span></label>' +
    '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
    (m.path ? '<a class="muted" style="font-size:.82rem" href="' + esc(siteURL(site)) + '/' + esc(m.path) + '/" target="_blank" rel="noopener">' + esc(siteURL(site)) + '/' + esc(m.path) + '/</a>' : '') +
    '<button class="btn ghost sm" type="button" data-act="del" style="margin-left:auto">✕ Entfernen</button></div></div>').join('');
}
function openDiskPicker(startDir, onPick) {
  const load = async dir => {
    let d;
    try { d = await api('/api/disks?dir=' + encodeURIComponent(dir || '')); }
    catch (e) { toast(e.message, 'err'); return; }
    if (!d.available) {
      modal('<h3>📂 Server-Ordner wählen</h3>', '<p style="line-height:1.6">In WebHafen sind noch keine Server-Festplatten eingehängt. ' +
        'Füge in der Container-Konfiguration ein Volume hinzu, z. B. <code>/media</code> → <code>' + esc(d.root) + '/media</code> (nur lesen). ' +
        'Danach erscheinen die Festplatten hier.</p>', '<button class="btn" data-close>OK</button>');
      return;
    }
    const parts = d.dir ? d.dir.split('/') : [];
    const crumbs = ['<a href="#" data-dir="">Festplatten</a>'].concat(parts.map((p, i) =>
      '<a href="#" data-dir="' + esc(parts.slice(0, i + 1).join('/')) + '">' + esc(p) + '</a>')).join(' / ');
    const list = d.entries.length ? d.entries.map(e =>
      '<a href="#" class="disk-dir" data-dir="' + esc((d.dir ? d.dir + '/' : '') + e.name) + '">📁 ' + esc(e.name) + '</a>').join('')
      : '<p class="muted" style="font-size:.86rem">Keine Unterordner.</p>';
    modal('<h3>📂 Server-Ordner wählen</h3>',
      '<div style="display:grid;gap:12px"><div class="crumbs" style="font-size:.88rem">' + crumbs + '</div>' +
      '<div class="disk-list">' + list + '</div>' +
      '<p class="muted" style="font-size:.82rem">' + d.files + ' Datei(en) direkt in diesem Ordner. Websites können freigegebene Ordner nur lesen, nie ändern.</p></div>',
      '<button class="btn ghost" data-close>Abbrechen</button><button class="btn" id="pickHere"' + (d.dir ? '' : ' disabled') + '>Diesen Ordner freigeben</button>', true);
    $('#modal').querySelectorAll('[data-dir]').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); load(a.dataset.dir); }));
    $('#pickHere').addEventListener('click', () => { closeModal(); onPick(d.dir); });
  };
  load(startDir);
}

/* Animierte Zahlen */
function animateCounters(root) {
  (root || document).querySelectorAll('[data-count]').forEach(el => {
    const target = +el.dataset.count || 0;
    const suffix = el.dataset.suffix || '';
    const t0 = performance.now(), dur = 900;
    const step = t => {
      const p = Math.min(1, (t - t0) / dur);
      const v = Math.round(target * (1 - Math.pow(1 - p, 3)));
      el.textContent = fmtNum(v) + suffix;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
/* 3D-Tilt für Karten */
function attachTilt(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  (root || document).querySelectorAll('[data-tilt]').forEach(card => {
    const max = 6;
    card.addEventListener('mousemove', e => {
      const r = card.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      card.style.transform = 'perspective(900px) rotateX(' + (-y * max) + 'deg) rotateY(' + (x * max) + 'deg) translateY(-2px)';
    });
    card.addEventListener('mouseleave', () => { card.style.transform = ''; });
  });
}

/* ---------------------------- Charts (SVG) ---------------------------- */
function smoothPath(pts) {
  if (pts.length < 2) return '';
  let d = 'M' + pts[0][0] + ',' + pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += 'C' + c1x.toFixed(1) + ',' + c1y.toFixed(1) + ' ' + c2x.toFixed(1) + ',' + c2y.toFixed(1) + ' ' + p2[0] + ',' + p2[1];
  }
  return d;
}
function areaChart(days) {
  const W = 820, H = 250, P = 34;
  const max = Math.max(5, ...days.map(d => d.pv));
  const X = i => P + i * ((W - P * 2) / Math.max(1, days.length - 1));
  const Y = v => H - P - (v / max) * (H - P * 2);
  const pv = days.map((d, i) => [X(i), Y(d.pv)]);
  const vi = days.map((d, i) => [X(i), Y(d.visitors)]);
  const gridLines = [0, .25, .5, .75, 1].map(f => {
    const y = Y(max * f);
    return '<line x1="' + P + '" y1="' + y + '" x2="' + (W - P) + '" y2="' + y + '" stroke="rgba(255,255,255,.06)"/>' +
      '<text x="' + (P - 8) + '" y="' + (y + 4) + '" text-anchor="end" font-size="10" fill="#96a0b8">' + fmtNum(Math.round(max * f)) + '</text>';
  }).join('');
  const labels = days.map((d, i) => {
    if (days.length > 14 && i % Math.ceil(days.length / 10) !== 0) return '';
    return '<text x="' + X(i) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="10" fill="#96a0b8">' + fmtDateShort(d.date) + '</text>';
  }).join('');
  const dots = days.map((d, i) =>
    '<circle cx="' + X(i) + '" cy="' + Y(d.pv) + '" r="8" fill="transparent"><title>' + fmtDateShort(d.date) + ' — ' +
    d.pv + ' Aufrufe, ' + d.visitors + ' Besucher</title></circle>').join('');
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="draw">' +
    '<defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="#818cf8" stop-opacity=".35"/><stop offset="1" stop-color="#818cf8" stop-opacity="0"/></linearGradient>' +
    '<linearGradient id="gl" x1="0" y1="0" x2="1" y2="0">' +
    '<stop offset="0" stop-color="#22d3ee"/><stop offset="1" stop-color="#c084fc"/></linearGradient></defs>' +
    gridLines +
    '<path d="' + smoothPath(pv) + ' L' + (W - P) + ',' + (H - P) + ' L' + P + ',' + (H - P) + ' Z" fill="url(#ga)" stroke="none"/>' +
    '<path class="line" d="' + smoothPath(pv) + '" fill="none" stroke="url(#gl)" stroke-width="3" stroke-linecap="round"/>' +
    '<path d="' + smoothPath(vi) + '" fill="none" stroke="#34d399" stroke-width="2" stroke-dasharray="5 5" opacity=".8"/>' +
    labels + dots + '</svg>';
}
function hourBars(hours) {
  const W = 820, H = 150, P = 26;
  const max = Math.max(3, ...hours);
  const bw = (W - P * 2) / 24;
  const bars = hours.map((v, h) => {
    const bh = (v / max) * (H - P * 2);
    return '<rect x="' + (P + h * bw + 2).toFixed(1) + '" y="' + (H - P - bh).toFixed(1) + '" width="' + (bw - 4).toFixed(1) +
      '" height="' + Math.max(1.5, bh).toFixed(1) + '" rx="4" fill="url(#gb)" opacity="' + (v ? '1' : '.25') + '">' +
      '<title>' + h + ' Uhr — ' + v + ' Aufrufe</title></rect>' +
      (h % 3 === 0 ? '<text x="' + (P + h * bw + bw / 2) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="9" fill="#96a0b8">' + h + '</text>' : '');
  }).join('');
  return '<svg viewBox="0 0 ' + W + ' ' + H + '">' +
    '<defs><linearGradient id="gb" x1="0" y1="1" x2="0" y2="0">' +
    '<stop offset="0" stop-color="#22d3ee" stop-opacity=".5"/><stop offset="1" stop-color="#818cf8"/></linearGradient></defs>' +
    bars + '</svg>';
}
function donut(entries) {
  const total = entries.reduce((a, e) => a + e.value, 0) || 1;
  const R = 54, C = 2 * Math.PI * R;
  let off = 0;
  const segs = entries.filter(e => e.value > 0).map(e => {
    const frac = e.value / total;
    const seg = '<circle cx="80" cy="80" r="' + R + '" fill="none" stroke="' + e.color + '" stroke-width="20" ' +
      'stroke-dasharray="' + (frac * C - 2).toFixed(1) + ' ' + (C - frac * C + 2).toFixed(1) + '" ' +
      'stroke-dashoffset="' + (-off * C + C / 4).toFixed(1) + '"><title>' + esc(e.label) + ': ' + fmtNum(e.value) + '</title></circle>';
    off += frac;
    return seg;
  }).join('');
  const legend = entries.map(e =>
    '<div><i style="background:' + e.color + ';display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px"></i>' +
    esc(e.label) + ' <b style="font-family:Sora">' + fmtNum(e.value) + '</b></div>').join('');
  return '<div style="display:flex;gap:22px;align-items:center;flex-wrap:wrap">' +
    '<svg viewBox="0 0 160 160" style="width:150px;flex-shrink:0">' + segs +
    '<text x="80" y="86" text-anchor="middle" font-size="20" font-weight="800" fill="#eef1f8" font-family="Sora">' + fmtNum(total) + '</text></svg>' +
    '<div style="display:grid;gap:8px;font-size:.86rem;color:#96a0b8">' + legend + '</div></div>';
}
function listBars(pairs, unit) {
  if (!pairs.length) return '<p class="muted" style="padding:14px 0">Noch keine Daten.</p>';
  const max = pairs[0][1] || 1;
  return pairs.map(([k, v]) =>
    '<div class="hbar"><div class="track"><div class="fill" style="width:' + Math.max(3, v / max * 100) + '%"></div>' +
    '<span class="txt" title="' + esc(k) + '">' + esc(k) + '</span></div><b>' + fmtNum(v) + (unit || '') + '</b></div>').join('');
}

/* ---------------------------- Hintergrund ---------------------------- */
function initBG() {
  const cv = $('#bg'), ctx = cv.getContext('2d');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let pts = [];
  const resize = () => {
    cv.width = innerWidth; cv.height = innerHeight;
    const n = Math.min(70, Math.floor(innerWidth / 26));
    pts = Array.from({ length: n }, () => ({
      x: Math.random() * cv.width, y: Math.random() * cv.height,
      vx: (Math.random() - .5) * .35, vy: (Math.random() - .5) * .35,
    }));
  };
  resize(); addEventListener('resize', resize);
  (function tick() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const p of pts) {
      p.x += p.vx; p.y += p.vy;
      if (p.x < 0 || p.x > cv.width) p.vx *= -1;
      if (p.y < 0 || p.y > cv.height) p.vy *= -1;
      ctx.beginPath(); ctx.arc(p.x, p.y, 1.3, 0, 7);
      ctx.fillStyle = 'rgba(140,160,255,.5)'; ctx.fill();
    }
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const dx = pts[i].x - pts[j].x, dy = pts[i].y - pts[j].y, d = dx * dx + dy * dy;
      if (d < 130 * 130) {
        ctx.beginPath(); ctx.moveTo(pts[i].x, pts[i].y); ctx.lineTo(pts[j].x, pts[j].y);
        ctx.strokeStyle = 'rgba(120,140,255,' + (0.14 * (1 - d / (130 * 130))).toFixed(3) + ')'; ctx.stroke();
      }
    }
    requestAnimationFrame(tick);
  })();
}

/* ---------------------------- Login ---------------------------- */
function renderLogin(err) {
  stopTimers();
  app.innerHTML =
    '<div class="login-wrap"><form class="login" id="loginForm">' +
    '<span class="logo">⚓</span>' +
    '<h1>Web<b style="background:var(--grad);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent">Hafen</b></h1>' +
    '<p>Dein Hafen für eigene Websites</p>' +
    '<input type="password" id="pw" placeholder="Passwort" autofocus autocomplete="current-password">' +
    '<button class="btn" type="submit">Anlegen ⚓</button>' +
    '<div class="err">' + esc(err || '') + '</div>' +
    '</form></div>';
  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await api('/api/login', { method: 'POST', json: { password: $('#pw').value } });
      location.hash = '#/'; boot();
    } catch (ex) { renderLogin(ex.message); }
  });
}

/* ---------------------------- Layout ---------------------------- */
function shell(active, inner) {
  const nav = [['#/', 'Übersicht'], ['#/system', 'System']];
  return '<div class="topbar">' +
    '<div class="brand"><span class="a">⚓</span>Web<b>Hafen</b></div>' +
    '<nav class="topnav">' + nav.map(([h, l]) =>
      '<a href="' + h + '" class="' + (active === h ? 'on' : '') + '">' + l + '</a>').join('') + '</nav>' +
    '<button class="btn sm" id="newSiteBtn">＋ Neue Website</button>' +
    '<button class="btn ghost sm" id="logoutBtn">Abmelden</button>' +
    '</div>' + inner;
}
function bindShell() {
  const nb = $('#newSiteBtn'); if (nb) nb.addEventListener('click', openNewSiteModal);
  const lb = $('#logoutBtn'); if (lb) lb.addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST' }).catch(() => {});
    renderLogin();
  });
}

/* ---------------------------- Übersicht ---------------------------- */
async function renderOverview() {
  stopTimers();
  OVERVIEW = await api('/api/overview');
  SITES = OVERVIEW.sites;
  const s = OVERVIEW.system;
  const totPV = SITES.reduce((a, x) => a + x.today.pv, 0);
  const totVis = SITES.reduce((a, x) => a + x.today.visitors, 0);
  const totLive = SITES.reduce((a, x) => a + x.today.live, 0);

  const cards = SITES.length ? SITES.map((x, i) =>
    '<div class="site-card rise d' + (i % 3 + 1) + (x.enabled ? '' : ' off') + '" data-tilt>' +
    '<div class="glowbar"></div>' +
    '<h3>' + typeIcon(x.type) + ' ' + esc(x.name) + '</h3>' +
    '<div class="meta">' +
    '<span class="tag ' + (x.enabled ? 'ok' : 'off') + '">' + (x.enabled ? '● online' : '⏸ pausiert') + '</span>' +
    '<span class="tag ' + x.type + '">' + typeLabel(x.type) + '</span>' +
    '<span class="tag">Port ' + x.port + '</span>' +
    (x.apiTarget ? '<span class="tag">→ ' + esc(x.apiTarget) + '</span>' : '') +
    (x.pathAlias ? '<span class="tag">/s/' + esc(x.slug) + '/</span>' : '') +
    '<span data-github-badge="' + esc(x.slug) + '">' + (window.WebHafenGitHub ? window.WebHafenGitHub.badge(x) : '') + '</span>' +
    '</div>' +
    '<div class="stats">' +
    '<span>Heute <b>' + fmtNum(x.today.pv) + '</b> Aufrufe</span>' +
    '<span><b>' + fmtNum(x.today.visitors) + '</b> Besucher</span>' +
    '<span style="color:var(--ok)"><b>' + x.today.live + '</b> live</span>' +
    '</div>' +
    '<div class="acts">' +
    '<a class="btn sm" href="#/site/' + x.slug + '">📊 Dashboard</a>' +
    '<a class="btn ghost sm" href="' + siteURL(x) + '" target="_blank">↗ Öffnen</a>' +
    '<a class="btn ghost sm" href="#/site/' + x.slug + '/files">🗂 Dateien</a>' +
    '<a class="btn ghost sm" href="#/site/' + x.slug + '/settings">⚙</a>' +
    '</div></div>').join('')
    : '<div class="empty panel"><span class="big">⚓</span><h3>Noch keine Website an Bord</h3>' +
      '<p class="mt">Leg mit „＋ Neue Website" los oder lade eine ZIP hoch.</p></div>';

  app.innerHTML = shell('#/',
    '<div class="page-head rise"><div><span class="eyebrow">Flotte</span>' +
    '<h1>Deine Websites</h1><div class="sub">Alles auf einen Blick — Hosting, Analytics und Verwaltung.</div></div></div>' +
    '<div class="kpis rise d1">' +
    '<div class="kpi"><span class="ic">🌐</span><div class="n" data-count="' + SITES.length + '">0</div><div class="l">Websites</div></div>' +
    '<div class="kpi"><span class="ic">👁</span><div class="n" data-count="' + totPV + '">0</div><div class="l">Aufrufe heute</div></div>' +
    '<div class="kpi"><span class="ic">👥</span><div class="n" data-count="' + totVis + '">0</div><div class="l">Besucher heute</div></div>' +
    '<div class="kpi live"><span class="ic"><span class="pulse"></span></span><div class="n" data-count="' + totLive + '">0</div><div class="l">Gerade online</div></div>' +
    '<div class="kpi"><span class="ic">💾</span><div class="n">' + (s.disk ? fmtBytes(s.disk.free) : '–') + '</div><div class="l">Speicher frei</div></div>' +
    '</div>' +
    '<div class="sites">' + cards + '</div>' + panelTsFab(OVERVIEW.panel));
  bindShell(); animateCounters(); attachTilt();
  $('#panelTsBtn').addEventListener('click', openPanelTsModal);
  let checkingGitHubBadges = false;
  liveTimer = setInterval(async () => {
    if (checkingGitHubBadges || !window.WebHafenGitHub || !['', '#/'].includes(location.hash)) return;
    checkingGitHubBadges = true;
    try {
      const data = await api('/api/sites');
      if (!['', '#/'].includes(location.hash)) return;
      for (const site of data.sites) {
        const badge = document.querySelector('[data-github-badge="' + site.slug + '"]');
        if (badge) badge.innerHTML = window.WebHafenGitHub.badge(site);
      }
    } catch (_) {} finally { checkingGitHubBadges = false; }
  }, 60000);
}

/* ---------------------------- System ---------------------------- */
async function renderSystem() {
  stopTimers();
  OVERVIEW = await api('/api/overview');
  const s = OVERVIEW.system;
  const cf = await api('/api/caddyfile');
  const ts = await api('/api/tailscale');
  const up = Math.floor(s.uptime);
  const uptime = Math.floor(up / 3600) + ' h ' + Math.floor(up % 3600 / 60) + ' min';
  app.innerHTML = shell('#/system',
    '<div class="page-head rise"><div><span class="eyebrow">Maschinenraum</span><h1>System</h1>' +
    '<div class="sub">Ports, Webserver-Konfiguration und Status.</div></div>' +
    '<button class="btn ghost sm" id="reloadCaddy">🔄 Webserver neu laden</button></div>' +
    '<div class="grid2">' +
    '<div class="panel rise d1"><h3>🧭 Ports</h3>' +
    '<p class="muted mt" style="font-size:.88rem">Verwaltung läuft auf Port <b style="color:var(--a1)">' + s.ports.ui + '</b>. ' +
    'Website-Bereich: ' + s.ports.start + '–' + s.ports.end + ' <span class="muted">(änderbar in der .env-Datei)</span></p>' +
    '<div class="ports">' +
    s.ports.used.map(u => '<span class="port used" title="' + esc(u.slug) + '">' + u.port + ' · ' + esc(u.slug) + '</span>').join('') +
    s.ports.free.map(p => '<span class="port free">' + p + '</span>').join('') +
    '</div></div>' +
    '<div class="panel rise d2"><h3>💡 Status</h3><div class="mt" style="display:grid;gap:10px;font-size:.9rem">' +
    '<div>⏱ Manager-Laufzeit: <b>' + uptime + '</b></div>' +
    '<div>💾 Speicher: <b>' + (s.disk ? fmtBytes(s.disk.free) + ' frei von ' + fmtBytes(s.disk.total) : '–') + '</b></div>' +
    '<div>🟢 Node: <b>' + esc(s.node) + '</b></div>' +
    '<div>🗄 Daten-Ordner: ' + (s.dataPersistent === false ? '<b style="color:var(--err)">nicht dauerhaft eingehängt — bei einem Update gehen Daten verloren!</b>'
      : s.dataPersistent ? '<b style="color:var(--ok)">dauerhaft gespeichert ✓</b>' : '<b>unbekannt</b>') + '</div>' +
    '<div>💽 Server-Festplatten: ' + (s.disks && s.disks.available ? '<b style="color:var(--ok)">eingehängt unter ' + esc(s.disks.root) + ' ✓</b>'
      : '<b>nicht eingehängt</b> <span class="muted">(Volume nach ' + esc(s.disks ? s.disks.root : '/hostdisks') + ' fehlt)</span>') + '</div>' +
    '</div></div></div>' +
    '<div class="panel rise d2 mt"><h3>🔗 Tailscale</h3>' +
    '<p class="muted mt" style="font-size:.88rem;line-height:1.6">' +
    esc(tailscaleConnectionText(ts)) + ' Pro Website kannst du einen eigenen Namen wie <b>bot-studio.dein-tailnet.ts.net</b> erstellen. ' +
    'Die Verbindung wird beim Erstellen einer Adresse geprüft.</p>' +
    '<p class="muted mt" style="font-size:.84rem;line-height:1.6">Erstelle in der ' +
    '<a href="https://login.tailscale.com/admin/settings/keys" target="_blank" rel="noopener noreferrer">Tailscale-Verwaltung einen Auth-Key</a>: ' +
    '<b>Reusable</b> aktivieren, <b>Ephemeral</b> deaktivieren und bei Gerätefreigabe <b>Pre-approved</b> wählen. ' +
    'Unter <a href="https://login.tailscale.com/admin/dns" target="_blank" rel="noopener noreferrer">DNS</a> müssen MagicDNS und HTTPS aktiv sein. ' +
    'Für öffentliche Adressen muss zusätzlich Funnel erlaubt sein.</p>' +
    '<div class="mt" style="display:grid;gap:12px;max-width:660px">' +
    '<label class="fld">Tailscale Auth-Key<input type="password" id="tsKey" autocomplete="new-password" placeholder="tskey-auth-…"' + (ts.source === 'environment' ? ' disabled' : '') + '></label>' +
    '<p class="muted" style="font-size:.82rem">Der Schlüssel wird verschlüsselt gespeichert und hier nie wieder angezeigt. Bestehende Adressen bleiben beim Entfernen des Schlüssels erhalten.</p>' +
    '<div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn sm" id="tsSaveKey"' + (ts.source === 'environment' || !ts.available ? ' disabled' : '') + '>Auth-Key speichern</button>' +
    (ts.source === 'saved' ? '<button class="btn ghost sm" id="tsRemoveKey">Gespeicherten Auth-Key entfernen</button>' : '') +
    '</div><p id="tsKeyStatus" class="muted" role="status" style="font-size:.84rem"></p></div></div>' +
    '<div class="panel rise d3 mt"><h3>📜 Caddy-Konfiguration <span class="muted" style="font-size:.8rem">(automatisch erzeugt)</span></h3>' +
    '<pre class="cfg mt">' + esc(cf.content) + '</pre></div>');
  bindShell();
  $('#tsSaveKey').addEventListener('click', async () => {
    const btn = $('#tsSaveKey'), status = $('#tsKeyStatus');
    btn.disabled = true; status.textContent = 'Auth-Key wird gespeichert …';
    try {
      await api('/api/tailscale', { method: 'PUT', json: { authKey: $('#tsKey').value.trim() } });
      $('#tsKey').value = ''; toast('Tailscale Auth-Key gespeichert ✓', 'ok'); await renderSystem();
    } catch (e) { status.textContent = e.message; btn.disabled = false; }
  });
  if ($('#tsRemoveKey')) $('#tsRemoveKey').addEventListener('click', async () => {
    const btn = $('#tsRemoveKey'); btn.disabled = true;
    try { await api('/api/tailscale', { method: 'DELETE' }); toast('Auth-Key entfernt', 'ok'); await renderSystem(); }
    catch (e) { $('#tsKeyStatus').textContent = e.message; btn.disabled = false; }
  });
  $('#reloadCaddy').addEventListener('click', async () => {
    try { await api('/api/caddy/reload', { method: 'POST' }); toast('Webserver neu geladen ✓', 'ok'); }
    catch (e) { toast(e.message, 'err'); }
  });
}

/* ---------------------------- Site-Detail ---------------------------- */
function typeIcon(t) { return t === 'php' ? '🐘' : t === 'proxy' ? '🔀' : '📄'; }
function typeLabel(t) { return t === 'php' ? 'PHP' : t === 'proxy' ? 'Weiterleitung' : 'Statisch'; }
function typeTitle(t) { return t === 'php' ? 'PHP-Website' : t === 'proxy' ? 'Weiterleitung' : 'Statische Website'; }

function siteShellHead(site, tab) {
  const tabs = [['dash', '📊 Dashboard'], ['files', '🗂 Dateien'], ['settings', '⚙ Einstellungen']];
  return '<div class="page-head rise"><div><span class="eyebrow">' + typeTitle(site.type) + '</span>' +
    '<h1>' + esc(site.name) + '</h1>' +
    '<div class="sub">' + siteURL(site) + (site.pathAlias ? ' · /s/' + esc(site.slug) + '/' : '') + '</div></div>' +
    '<div style="display:flex;gap:8px"><a class="btn sm" href="' + siteURL(site) + '" target="_blank">↗ Website öffnen</a>' +
    '<a class="btn ghost sm" href="#/">← Zur Flotte</a></div></div>' +
    '<div class="tabs rise">' + tabs.map(([k, l]) =>
      '<button class="' + (tab === k ? 'on' : '') + '" data-tab="' + k + '">' + l + '</button>').join('') + '</div>';
}
function bindSiteTabs(site) {
  document.querySelectorAll('.tabs [data-tab]').forEach(b => b.addEventListener('click', () => {
    location.hash = '#/site/' + site.slug + (b.dataset.tab === 'dash' ? '' : '/' + b.dataset.tab);
  }));
}

/* ----- Dashboard ----- */
async function renderSiteDash(site, days) {
  stopTimers();
  days = days || 30;
  const st = await api('/api/sites/' + site.slug + '/stats?days=' + days);
  const today = st.days[st.days.length - 1] || { pv: 0, visitors: 0, durAvg: 0 };
  const sumPV = st.days.reduce((a, d) => a + d.pv, 0);
  const sumBytes = st.days.reduce((a, d) => a + d.bytes, 0);
  const sumErr = st.days.reduce((a, d) => a + d.err, 0);
  const statusColors = { '2xx': '#34d399', '3xx': '#22d3ee', '4xx': '#fbbf24', '5xx': '#f87171' };
  const devColors = { desktop: '#818cf8', mobile: '#22d3ee', tablet: '#c084fc', bot: '#64748b' };
  const devNames = { desktop: 'Desktop', mobile: 'Handy', tablet: 'Tablet', bot: 'Bots' };

  app.innerHTML = shell(null, siteShellHead(site, 'dash') +
    '<div class="kpis rise d1">' +
    '<div class="kpi live"><span class="ic"><span class="pulse"></span></span><div class="n" id="liveN" data-count="' + st.liveCount + '">0</div><div class="l">Gerade online (5 min)</div></div>' +
    '<div class="kpi"><span class="ic">👁</span><div class="n" data-count="' + today.pv + '">0</div><div class="l">Aufrufe heute</div></div>' +
    '<div class="kpi"><span class="ic">👥</span><div class="n" data-count="' + today.visitors + '">0</div><div class="l">Besucher heute</div></div>' +
    '<div class="kpi"><span class="ic">📈</span><div class="n" data-count="' + sumPV + '">0</div><div class="l">Aufrufe (' + days + ' Tage)</div></div>' +
    '<div class="kpi"><span class="ic">⚡</span><div class="n">' + fmtMs(today.durAvg) + '</div><div class="l">Ø Antwortzeit heute</div></div>' +
    '<div class="kpi"><span class="ic">📦</span><div class="n">' + fmtBytes(sumBytes) + '</div><div class="l">Traffic (' + days + ' Tage)</div></div>' +
    '</div>' +
    '<div class="panel rise d1"><div class="chart-title"><h3>Besucherverlauf</h3>' +
    '<div style="display:flex;gap:12px;align-items:center"><div class="legend">' +
    '<span><i style="background:linear-gradient(90deg,#22d3ee,#c084fc)"></i>Aufrufe</span>' +
    '<span><i style="background:#34d399"></i>Besucher</span></div>' +
    '<select id="rangeSel"><option value="7"' + (days === 7 ? ' selected' : '') + '>7 Tage</option>' +
    '<option value="30"' + (days === 30 ? ' selected' : '') + '>30 Tage</option>' +
    '<option value="90"' + (days === 90 ? ' selected' : '') + '>90 Tage</option></select></div></div>' +
    '<div class="chart-wrap">' + areaChart(st.days) + '</div></div>' +
    '<div class="grid3 mt">' +
    '<div class="panel rise d2"><div class="chart-title"><h3>Uhrzeiten (' + days + ' Tage)</h3></div>' +
    '<div class="chart-wrap">' + hourBars(st.hours) + '</div></div>' +
    '<div class="panel rise d2"><div class="chart-title"><h3>Status-Codes</h3></div>' +
    donut(Object.keys(statusColors).map(k => ({ label: k, value: st.status[k] || 0, color: statusColors[k] }))) +
    (sumErr ? '<p class="muted mt" style="font-size:.83rem">⚠️ ' + fmtNum(sumErr) + ' Fehler-Antworten im Zeitraum</p>' : '') +
    '</div></div>' +
    '<div class="grid2 mt">' +
    '<div class="panel rise d2"><div class="chart-title"><h3>Meistbesuchte Seiten</h3></div>' + listBars(st.topPages) + '</div>' +
    '<div class="panel rise d3"><div class="chart-title"><h3>Woher die Besucher kommen</h3></div>' +
    (st.topRefs.length ? listBars(st.topRefs) : '<p class="muted" style="padding:14px 0">Bisher nur Direktaufrufe (kein Referrer).</p>') +
    '</div></div>' +
    '<div class="grid2 mt">' +
    '<div class="panel rise d3"><div class="chart-title"><h3>Geräte</h3></div>' +
    donut(Object.keys(devColors).map(k => ({ label: devNames[k], value: st.devices[k] || 0, color: devColors[k] }))) + '</div>' +
    '<div class="panel rise d3"><div class="chart-title"><h3><span class="pulse"></span>Live-Aktivität</h3></div>' +
    '<div class="feed" id="liveFeed"><p class="muted" style="padding:12px 0">Lade …</p></div></div>' +
    '</div>');
  bindShell(); bindSiteTabs(site); animateCounters();
  $('#rangeSel').addEventListener('change', e => renderSiteDash(site, +e.target.value));

  const feed = async () => {
    try {
      const lv = await api('/api/sites/' + site.slug + '/live');
      const ln = $('#liveN'); if (ln) ln.textContent = fmtNum(lv.liveCount);
      const el = $('#liveFeed'); if (!el) return;
      el.innerHTML = lv.events.length ? lv.events.slice(0, 40).map(e => {
        const cls = e.status >= 500 ? 'err' : e.status >= 400 ? 'warn' : 'ok';
        const t = new Date(e.t).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        return '<div class="row"><span class="t">' + t + '</span>' +
          '<span class="u" title="' + esc(e.uri) + '">' + (e.page ? '📄 ' : '· ') + esc(e.uri) + '</span>' +
          (e.ref ? '<span class="muted" style="font-size:.76rem">von ' + esc(e.ref) + '</span>' : '') +
          '<span class="s ' + cls + '">' + e.status + '</span></div>';
      }).join('') : '<p class="muted" style="padding:12px 0">Noch keine Aktivität — öffne die Website einmal! 😉</p>';
    } catch (_) {}
  };
  feed();
  liveTimer = setInterval(feed, 5000);
}

/* ----- Dateimanager ----- */
async function renderSiteFiles(site, dir) {
  stopTimers();
  dir = dir || '';
  let data;
  try { data = await api('/api/sites/' + site.slug + '/files?dir=' + encodeURIComponent(dir)); }
  catch (e) { toast(e.message, 'err'); data = { entries: [] }; }
  const parts = dir.split('/').filter(Boolean);
  const crumbs = ['<a href="javascript:void 0" data-dir="">🏠 ' + esc(site.slug) + '</a>'].concat(
    parts.map((p, i) => '<span class="muted">/</span><a href="javascript:void 0" data-dir="' +
      esc(parts.slice(0, i + 1).join('/')) + '">' + esc(p) + '</a>')).join('');

  const rows = data.entries.map(e => {
    const p = (dir ? dir + '/' : '') + e.name;
    return '<tr>' +
      '<td style="width:34px"><input type="checkbox" class="fsel" data-path="' + esc(p) + '" aria-label="' + esc(e.name) + ' auswählen"></td>' +
      '<td><span class="fname" data-open="' + esc(p) + '" data-dir-flag="' + (e.dir ? 1 : 0) + '">' +
      (e.dir ? '📁' : fileIcon(e.name)) + ' ' + esc(e.name) + '</span></td>' +
      '<td class="muted">' + (e.dir ? '–' : fmtBytes(e.size)) + '</td>' +
      '<td class="muted">' + (e.mtime ? new Date(e.mtime).toLocaleString('de-AT', { dateStyle: 'short', timeStyle: 'short' }) : '') + '</td>' +
      '<td><div class="facts">' +
      (!e.dir ? '<button class="ibtn" title="Bearbeiten" data-edit="' + esc(p) + '">✏️</button>' +
        '<a class="ibtn" title="Herunterladen" href="/api/sites/' + site.slug + '/file?path=' + encodeURIComponent(p) + '&download=1">⬇️</a>' : '') +
      '<button class="ibtn" title="Umbenennen" data-ren="' + esc(p) + '">🔤</button>' +
      '<button class="ibtn" title="Löschen" data-del="' + esc(p) + '">🗑️</button>' +
      '</div></td></tr>';
  }).join('');

  app.innerHTML = shell(null, siteShellHead(site, 'files') +
    '<div class="panel rise d1">' +
    '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px">' +
    '<div class="crumbs" id="crumbs" style="margin:0">' + crumbs + '</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
    '<button class="btn sm" id="upBtn">⬆️ Dateien hochladen</button>' +
    '<button class="btn ghost sm" id="zipBtn">📦 ZIP hochladen</button>' +
    '<button class="btn ghost sm" id="newFileBtn">＋ Datei</button>' +
    '<button class="btn ghost sm" id="newDirBtn">＋ Ordner</button>' +
    '<a class="btn ghost sm" href="/api/sites/' + site.slug + '/export">💾 Als ZIP sichern</a>' +
    (dir ? '<button class="btn ghost sm" id="unpackBtn" title="Alles aus diesem Ordner eine Ebene nach oben holen">📤 Alles herausnehmen</button>' : '') +
    '</div></div>' +
    '<div class="selbar" id="selBar" hidden><b id="selCount">0 ausgewählt</b>' +
    '<button class="btn ghost sm" id="selMove">📂 Verschieben nach …</button>' +
    (dir ? '<button class="btn ghost sm" id="selUp">⬆️ Eine Ebene nach oben</button>' : '') +
    '<button class="btn danger sm" id="selDel">🗑 Ausgewählte löschen</button>' +
    '<button class="btn ghost sm" id="selNone">Auswahl aufheben</button></div>' +
    '<table class="ftable"><thead><tr><th style="width:34px"><input type="checkbox" id="selAll" aria-label="Alle auswählen"></th><th>Name</th><th>Größe</th><th>Geändert</th><th style="text-align:right">Aktionen</th></tr></thead>' +
    '<tbody>' + (rows || '<tr><td colspan="5" class="muted" style="padding:22px">Leerer Ordner</td></tr>') + '</tbody></table>' +
    '<div class="dropzone" id="drop">📥 Dateien einfach hierher ziehen — ZIPs werden auf Wunsch automatisch entpackt</div>' +
    '<input type="file" id="fileInput" multiple hidden><input type="file" id="zipInput" accept=".zip" hidden>' +
    '</div>');
  bindShell(); bindSiteTabs(site);

  const reload = () => renderSiteFiles(site, dir);
  const parentDir = dir.split('/').slice(0, -1).join('/');
  const fileop = json => api('/api/sites/' + site.slug + '/fileop', { method: 'POST', json });
  const selected = () => [...document.querySelectorAll('.fsel:checked')].map(c => c.dataset.path);
  const updateSel = () => {
    const n = selected().length, all = document.querySelectorAll('.fsel').length;
    $('#selBar').hidden = !n; $('#selCount').textContent = n + ' ausgewählt';
    $('#selAll').checked = !!all && n === all; $('#selAll').indeterminate = n > 0 && n < all;
  };
  document.querySelectorAll('.fsel').forEach(c => c.addEventListener('change', updateSel));
  $('#selAll').addEventListener('change', e => { document.querySelectorAll('.fsel').forEach(c => { c.checked = e.target.checked; }); updateSel(); });
  $('#selNone').addEventListener('click', () => { document.querySelectorAll('.fsel').forEach(c => { c.checked = false; }); updateSel(); });
  const moveReport = (d, where) => {
    if (d.moved.length) toast(d.moved.length + ' Element(e) nach ' + where + ' verschoben ✓', 'ok');
    if (d.skipped.length) toast('Nicht verschoben: ' + d.skipped.map(x => x.name + ' (' + x.reason + ')').join(', '), 'err');
  };
  const moveTo = async (paths, to) => {
    const d = await fileop({ op: 'move', paths, to });
    moveReport(d, to ? '„' + to + '“' : 'den Hauptordner');
    return d;
  };
  $('#selDel').addEventListener('click', async () => {
    const paths = selected();
    if (!confirm(paths.length + ' Element(e) endgültig löschen?\n\n' + paths.slice(0, 15).join('\n') + (paths.length > 15 ? '\n…' : ''))) return;
    try { await fileop({ op: 'deleteMany', paths }); toast('Gelöscht ✓', 'ok'); reload(); } catch (e) { toast(e.message, 'err'); }
  });
  if ($('#selUp')) $('#selUp').addEventListener('click', async () => {
    try { await moveTo(selected(), parentDir); reload(); } catch (e) { toast(e.message, 'err'); }
  });
  $('#selMove').addEventListener('click', () => {
    const paths = selected();
    openSiteFolderPicker(site, dir, async to => {
      try { await moveTo(paths, to); reload(); } catch (e) { toast(e.message, 'err'); }
    });
  });
  /* Alles aus einem Ordner eine Ebene nach oben holen, danach optional den
     (dann leeren) Ordner löschen. Wird vom Knopf und vom Rechtsklick benutzt. */
  const unpackFolder = async (folderPath, deleteAfter) => {
    const folder = folderPath.split('/').pop();
    const target = folderPath.split('/').slice(0, -1).join('/');
    let entries;
    try { entries = (await api('/api/sites/' + site.slug + '/files?dir=' + encodeURIComponent(folderPath))).entries; }
    catch (e) { return toast(e.message, 'err'); }
    const paths = entries.map(e => folderPath + '/' + e.name);
    const where = target ? '„' + target + '“' : 'den Hauptordner';
    if (!paths.length) {
      if (confirm('Der Ordner „' + folder + '“ ist leer. Jetzt löschen?')) {
        try { await fileop({ op: 'delete', path: folderPath }); toast('Ordner gelöscht ✓', 'ok'); } catch (e) { toast(e.message, 'err'); }
      }
      return true;
    }
    if (!confirm('Alle ' + paths.length + ' Element(e) aus „' + folder + '“ nach ' + where + ' holen' +
      (deleteAfter ? ' und den Ordner danach löschen' : '') + '?')) return false;
    try {
      const d = await moveTo(paths, target);
      if (d.skipped.length) {
        alert('Diese Elemente gibt es in ' + where + ' schon, sie wurden NICHT verschoben:\n\n' +
          d.skipped.map(x => x.name).join('\n') + '\n\nDer Ordner „' + folder + '“ bleibt deshalb bestehen.');
      } else if (deleteAfter || confirm('Fertig. Der Ordner „' + folder + '“ ist jetzt leer. Soll er gelöscht werden?')) {
        await fileop({ op: 'delete', path: folderPath }); toast('Ordner „' + folder + '“ gelöscht ✓', 'ok');
      }
    } catch (e) { toast(e.message, 'err'); }
    return true;
  };
  if ($('#unpackBtn')) $('#unpackBtn').addEventListener('click', async () => {
    if (await unpackFolder(dir, false)) renderSiteFiles(site, parentDir);
  });

  /* ---- Eigenes Rechtsklick-Menü ---- */
  const del = async paths => {
    if (!confirm(paths.length === 1 ? '„' + paths[0].split('/').pop() + '“ wirklich löschen?' :
      paths.length + ' Element(e) endgültig löschen?\n\n' + paths.slice(0, 15).join('\n') + (paths.length > 15 ? '\n…' : ''))) return;
    try { await fileop({ op: 'deleteMany', paths }); toast('Gelöscht ✓', 'ok'); reload(); } catch (e) { toast(e.message, 'err'); }
  };
  const rename = async p => {
    const nn = prompt('Neuer Name:', p.split('/').pop());
    if (!nn || nn === p.split('/').pop()) return;
    try { await fileop({ op: 'rename', path: p, to: (dir ? dir + '/' : '') + nn }); reload(); } catch (e) { toast(e.message, 'err'); }
  };
  const moveDialog = paths => openSiteFolderPicker(site, dir, async to => {
    try { await moveTo(paths, to); reload(); } catch (e) { toast(e.message, 'err'); }
  });
  const panelEl = $('#drop').parentElement;
  panelEl.addEventListener('contextmenu', ev => {
    if (ev.target.closest('input,textarea')) return;
    ev.preventDefault();
    const row = ev.target.closest('tr');
    const box = row && row.querySelector('.fsel');
    let items;
    if (box) {
      const p = box.dataset.path, isDir = row.querySelector('[data-dir-flag]').dataset.dirFlag === '1';
      const sel = selected();
      if (sel.length > 1 && sel.includes(p)) {
        items = [
          { label: sel.length + ' ausgewählt', head: true },
          { icon: '📂', label: 'Verschieben nach …', run: () => moveDialog(sel) },
          ...(dir ? [{ icon: '⬆️', label: 'Eine Ebene nach oben', run: async () => { try { await moveTo(sel, parentDir); reload(); } catch (e) { toast(e.message, 'err'); } } }] : []),
          { sep: true },
          { icon: '🗑', label: 'Ausgewählte löschen', danger: true, run: () => del(sel) },
        ];
      } else {
        const name = p.split('/').pop();
        items = [{ label: name, head: true }].concat(isDir ? [
          { icon: '📁', label: 'Öffnen', run: () => renderSiteFiles(site, p) },
          { icon: '📤', label: 'Alles herausholen', run: async () => { await unpackFolder(p, false); reload(); } },
          { icon: '🧹', label: 'Alles herausholen & Ordner löschen', run: async () => { await unpackFolder(p, true); reload(); } },
        ] : [
          { icon: '✏️', label: 'Öffnen / Bearbeiten', run: () => openEditor(site, p, reload) },
          { icon: '⬇️', label: 'Herunterladen', run: () => { location.href = '/api/sites/' + site.slug + '/file?path=' + encodeURIComponent(p) + '&download=1'; } },
          { icon: '↗', label: 'Auf der Website öffnen', run: () => window.open(siteURL(site) + '/' + p.split('/').map(encodeURIComponent).join('/'), '_blank', 'noopener') },
        ]).concat([
          { sep: true },
          { icon: '🔤', label: 'Umbenennen', run: () => rename(p) },
          { icon: '📂', label: 'Verschieben nach …', run: () => moveDialog([p]) },
          ...(dir ? [{ icon: '⬆️', label: 'Eine Ebene nach oben', run: async () => { try { await moveTo([p], parentDir); reload(); } catch (e) { toast(e.message, 'err'); } } }] : []),
          { icon: '☑️', label: box.checked ? 'Auswahl aufheben' : 'Auswählen', run: () => { box.checked = !box.checked; updateSel(); } },
          { sep: true },
          { icon: '🗑', label: isDir ? 'Ordner mit Inhalt löschen' : 'Löschen', danger: true, run: () => del([p]) },
        ]);
      }
    } else {
      items = [
        { icon: '⬆️', label: 'Dateien hochladen', run: () => $('#fileInput').click() },
        { icon: '＋', label: 'Neuer Ordner', run: () => $('#newDirBtn').click() },
        { icon: '＋', label: 'Neue Datei', run: () => $('#newFileBtn').click() },
        { sep: true },
        { icon: '☑️', label: 'Alle auswählen', run: () => { document.querySelectorAll('.fsel').forEach(c => { c.checked = true; }); updateSel(); } },
        ...(dir ? [
          { icon: '📤', label: 'Alles aus diesem Ordner herausholen', run: async () => { if (await unpackFolder(dir, false)) renderSiteFiles(site, parentDir); } },
          { icon: '⤴', label: 'Zum übergeordneten Ordner', run: () => renderSiteFiles(site, parentDir) },
        ] : []),
        { icon: '🔄', label: 'Neu laden', run: reload },
      ];
    }
    openContextMenu(ev.clientX, ev.clientY, items);
  });
  $('#crumbs').querySelectorAll('[data-dir]').forEach(a =>
    a.addEventListener('click', () => renderSiteFiles(site, a.dataset.dir)));

  document.querySelectorAll('[data-open]').forEach(el => el.addEventListener('click', () => {
    if (el.dataset.dirFlag === '1') renderSiteFiles(site, el.dataset.open);
    else openEditor(site, el.dataset.open, reload);
  }));
  document.querySelectorAll('[data-edit]').forEach(el =>
    el.addEventListener('click', () => openEditor(site, el.dataset.edit, reload)));
  document.querySelectorAll('[data-del]').forEach(el => el.addEventListener('click', async () => {
    if (!confirm('„' + el.dataset.del + '" wirklich löschen?')) return;
    try { await api('/api/sites/' + site.slug + '/fileop', { method: 'POST', json: { op: 'delete', path: el.dataset.del } }); toast('Gelöscht ✓', 'ok'); reload(); }
    catch (e) { toast(e.message, 'err'); }
  }));
  document.querySelectorAll('[data-ren]').forEach(el => el.addEventListener('click', async () => {
    const old = el.dataset.ren;
    const nn = prompt('Neuer Name:', old.split('/').pop());
    if (!nn || nn === old.split('/').pop()) return;
    const to = (dir ? dir + '/' : '') + nn;
    try { await api('/api/sites/' + site.slug + '/fileop', { method: 'POST', json: { op: 'rename', path: old, to } }); reload(); }
    catch (e) { toast(e.message, 'err'); }
  }));
  $('#newDirBtn').addEventListener('click', async () => {
    const n = prompt('Name des neuen Ordners:'); if (!n) return;
    try { await api('/api/sites/' + site.slug + '/fileop', { method: 'POST', json: { op: 'mkdir', path: (dir ? dir + '/' : '') + n } }); reload(); }
    catch (e) { toast(e.message, 'err'); }
  });
  $('#newFileBtn').addEventListener('click', async () => {
    const n = prompt('Name der neuen Datei (z. B. seite.html):'); if (!n) return;
    try {
      await api('/api/sites/' + site.slug + '/fileop', { method: 'POST', json: { op: 'newfile', path: (dir ? dir + '/' : '') + n } });
      openEditor(site, (dir ? dir + '/' : '') + n, reload);
    } catch (e) { toast(e.message, 'err'); }
  });

  const uploadFiles = async files => {
    for (const f of files) {
      if (/\.zip$/i.test(f.name) && confirm('„' + f.name + '" ist eine ZIP.\n\nOK = entpacken (Inhalt landet in diesem Ordner)\nAbbrechen = als Datei speichern')) {
        const clean = confirm('Ordner vorher leeren? (OK = ja, alte Dateien werden gelöscht)');
        toast('Entpacke ' + f.name + ' …');
        try {
          await fetch('/api/sites/' + site.slug + '/upload?extract=1&clean=' + (clean ? 1 : 0) + '&dir=' + encodeURIComponent(dir) + '&name=' + encodeURIComponent(f.name),
            { method: 'PUT', headers: { 'X-WH': '1' }, body: f }).then(r => r.json()).then(d => { if (d.ok === false) throw new Error(d.error); });
          toast(f.name + ' entpackt ✓', 'ok');
        } catch (e) { toast(e.message, 'err'); }
      } else {
        toast('Lade ' + f.name + ' hoch …');
        try {
          await fetch('/api/sites/' + site.slug + '/upload?dir=' + encodeURIComponent(dir) + '&name=' + encodeURIComponent(f.name),
            { method: 'PUT', headers: { 'X-WH': '1' }, body: f }).then(r => r.json()).then(d => { if (d.ok === false) throw new Error(d.error); });
          toast(f.name + ' ✓', 'ok');
        } catch (e) { toast(e.message, 'err'); }
      }
    }
    reload();
  };
  $('#upBtn').addEventListener('click', () => $('#fileInput').click());
  $('#zipBtn').addEventListener('click', () => $('#zipInput').click());
  $('#fileInput').addEventListener('change', e => uploadFiles([...e.target.files]));
  $('#zipInput').addEventListener('change', e => uploadFiles([...e.target.files]));
  const dz = $('#drop');
  dz.addEventListener('click', () => $('#fileInput').click());
  ['dragover', 'dragenter'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('hot'); }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('hot'); }));
  dz.addEventListener('drop', e => uploadFiles([...e.dataTransfer.files]));
}
/* Kleines eigenes Kontextmenü (Rechtsklick). */
function closeContextMenu() { const m = $('#ctxMenu'); if (m) m.remove(); }
function openContextMenu(x, y, items) {
  closeContextMenu();
  const el = document.createElement('div');
  el.id = 'ctxMenu'; el.className = 'ctx'; el.setAttribute('role', 'menu');
  el.innerHTML = items.map((it, i) => it.sep ? '<div class="ctx-sep"></div>'
    : it.head ? '<div class="ctx-head">' + esc(it.label) + '</div>'
    : '<button role="menuitem" data-i="' + i + '" class="' + (it.danger ? 'danger' : '') + '"><span class="ic">' + esc(it.icon || '') + '</span>' + esc(it.label) + '</button>').join('');
  document.body.appendChild(el);
  const r = el.getBoundingClientRect();
  el.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + 'px';
  el.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 6)) + 'px';
  el.querySelectorAll('button[data-i]').forEach(b => b.addEventListener('click', () => { closeContextMenu(); items[+b.dataset.i].run(); }));
  const first = el.querySelector('button'); if (first) first.focus();
}
document.addEventListener('click', e => { if (!e.target.closest('#ctxMenu')) closeContextMenu(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeContextMenu(); });
addEventListener('scroll', closeContextMenu, true);
addEventListener('hashchange', closeContextMenu);

/* Zielordner innerhalb einer Website wählen (für „Verschieben nach …“). */
function openSiteFolderPicker(site, startDir, onPick) {
  const load = async dir => {
    let d;
    try { d = await api('/api/sites/' + site.slug + '/files?dir=' + encodeURIComponent(dir)); }
    catch (e) { return toast(e.message, 'err'); }
    const parts = dir ? dir.split('/') : [];
    const crumbs = ['<a href="#" data-pdir="">🏠 ' + esc(site.slug) + '</a>'].concat(parts.map((p, i) =>
      '<a href="#" data-pdir="' + esc(parts.slice(0, i + 1).join('/')) + '">' + esc(p) + '</a>')).join(' / ');
    const dirs = d.entries.filter(e => e.dir);
    modal('<h3>📂 Verschieben nach …</h3>',
      '<div style="display:grid;gap:12px"><div class="crumbs" style="font-size:.88rem">' + crumbs + '</div>' +
      '<div class="disk-list">' + (dirs.length ? dirs.map(e =>
        '<a href="#" class="disk-dir" data-pdir="' + esc((dir ? dir + '/' : '') + e.name) + '">📁 ' + esc(e.name) + '</a>').join('')
        : '<p class="muted" style="font-size:.86rem">Keine Unterordner.</p>') + '</div></div>',
      '<button class="btn ghost" id="pNewDir">＋ Neuer Ordner hier</button><button class="btn ghost" data-close>Abbrechen</button>' +
      '<button class="btn" id="pPick">Hierher verschieben</button>', true);
    $('#modal').querySelectorAll('[data-pdir]').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); load(a.dataset.pdir); }));
    $('#pPick').addEventListener('click', () => { closeModal(); onPick(dir); });
    $('#pNewDir').addEventListener('click', async () => {
      const n = prompt('Name des neuen Ordners:'); if (!n) return;
      const p = (dir ? dir + '/' : '') + n;
      try { await api('/api/sites/' + site.slug + '/fileop', { method: 'POST', json: { op: 'mkdir', path: p } }); load(p); }
      catch (e) { toast(e.message, 'err'); }
    });
  };
  load(startDir || '');
}
function fileIcon(name) {
  const ext = name.split('.').pop().toLowerCase();
  return ({ html: '🌐', htm: '🌐', php: '🐘', css: '🎨', js: '⚙️', json: '🧾', md: '📝',
    png: '🖼', jpg: '🖼', jpeg: '🖼', gif: '🖼', svg: '🖼', webp: '🖼', ico: '🖼',
    zip: '📦', pdf: '📕', mp4: '🎬', webm: '🎬', mp3: '🎵', woff: '🔤', woff2: '🔤', txt: '📄' })[ext] || '📄';
}
function openEditor(site, filePath, onSave) {
  const editable = /\.(html?|css|js|json|php|md|txt|xml|svg|ini|htaccess|yml|yaml|csv)$/i.test(filePath) || !/\./.test(filePath.split('/').pop());
  if (!editable) { toast('Diese Datei ist keine Textdatei — bitte herunterladen.', 'err'); return; }
  api('/api/sites/' + site.slug + '/file?path=' + encodeURIComponent(filePath))
    .then(d => {
      modal('<h3>✏️ ' + esc(filePath) + '</h3>',
        '<textarea class="code" id="edArea" spellcheck="false"></textarea>',
        '<button class="btn ghost" data-close>Abbrechen</button><button class="btn" id="edSave">💾 Speichern</button>', true);
      $('#edArea').value = d.content;
      $('#edSave').addEventListener('click', async () => {
        try {
          await fetch('/api/sites/' + site.slug + '/file?path=' + encodeURIComponent(filePath),
            { method: 'PUT', headers: { 'X-WH': '1' }, body: $('#edArea').value })
            .then(r => r.json()).then(x => { if (x.ok === false) throw new Error(x.error); });
          toast('Gespeichert ✓', 'ok'); closeModal(); onSave && onSave();
        } catch (e) { toast(e.message, 'err'); }
      });
    })
    .catch(e => toast(e.message, 'err'));
}

/* ----- Einstellungen ----- */
async function renderSiteSettings(site) {
  stopTimers();
  OVERVIEW = OVERVIEW || await api('/api/overview');
  const freePorts = [site.port].concat(OVERVIEW.system ? OVERVIEW.system.ports.free : []);
  app.innerHTML = shell(null, siteShellHead(site, 'settings') +
    '<div class="grid2">' +
    '<div class="panel rise d1"><h3>⚙ Grundeinstellungen</h3><div class="mt" style="display:grid;gap:16px">' +
    '<label class="fld">Name<input id="sName" value="' + esc(site.name) + '"></label>' +
    '<label class="fld">Typ<select id="sType">' +
    '<option value="static"' + (site.type === 'static' ? ' selected' : '') + '>Statisch (HTML/CSS/JS)</option>' +
    '<option value="php"' + (site.type === 'php' ? ' selected' : '') + '>PHP</option>' +
    '<option value="proxy"' + (site.type === 'proxy' ? ' selected' : '') + '>Weiterleitung — ganzer Port geht an eine andere Anwendung</option>' +
    '</select></label>' +
    '<label class="fld">API-Ziel<input id="sApi" value="' + esc(site.apiTarget || '') + '" placeholder="z. B. 192.168.68.10:8090">' +
    '<span class="muted" style="font-size:.82rem;line-height:1.5;display:block;margin-top:6px">' +
    'Leer lassen, wenn die Website nur aus Dateien besteht. Ist hier etwas eingetragen, gehen alle Aufrufe, ' +
    'die mit <code>/api/</code> beginnen, an diese Anwendung — der Rest bleibt normale Datei-Auslieferung. ' +
    'Beim Typ „Weiterleitung" geht der komplette Port dorthin.</span></label>' +
    '<label class="fld">Port<select id="sPort">' +
    freePorts.map(p => '<option value="' + p + '"' + (p === site.port ? ' selected' : '') + '>' + p + (p === site.port ? ' (aktuell)' : '') + '</option>').join('') +
    '</select></label>' +
    '<label class="fld" style="grid-template-columns:1fr auto;display:grid;align-items:center">Website aktiv' +
    '<span class="switch"><input type="checkbox" id="sEnabled"' + (site.enabled ? ' checked' : '') + '><span></span></span></label>' +
    '<label class="fld" style="grid-template-columns:1fr auto;display:grid;align-items:center">Zusätzlich unter /s/' + esc(site.slug) + '/ (nur statisch)' +
    '<span class="switch"><input type="checkbox" id="sAlias"' + (site.pathAlias ? ' checked' : '') + '><span></span></span></label>' +
    '<label class="fld">Eigene Adresse<input id="sUrl" value="' + esc(site.publicUrl || '') + '" placeholder="z. B. https://bot-studio.dein-tailnet.ts.net"' + (site.tailscale ? ' disabled' : '') + '></label>' +
    '<div id="tsDomainStatus">' + (site.tailscale ? tailscaleSiteStatus(site) : '<button class="btn ghost sm" id="tsCreateDomain">Create Domain using Tailscale</button>') + '</div>' +
    '<p class="muted" style="font-size:.82rem;margin:-4px 0 8px">Leer lassen fuer die automatische Adresse ' +
    '<b>http://' + esc(location.hostname) + ':' + site.port + '</b>. Ist hier etwas eingetragen, fuehrt „Website oeffnen" dorthin.</p>' +
    '<label class="fld">Notiz<input id="sNote" value="' + esc(site.note || '') + '" placeholder="optional"></label>' +
    '</div></div>' +
    '<div class="panel rise d2"><h3>🛡 Geschützte Ordner</h3>' +
    '<p class="muted mt" style="font-size:.86rem;line-height:1.55">Diese Pfade sind von außen gesperrt (403) — z. B. Datenbank- oder Konfigurations-Ordner. Ein Pfad pro Zeile.</p>' +
    '<textarea id="sProt" class="mt" style="width:100%;min-height:130px;font-family:monospace">' +
    esc((site.protected || []).join('\n')) + '</textarea>' +
    '<h3 class="mt">🧨 Gefahrenzone</h3>' +
    '<div class="mt" style="display:flex;gap:10px;flex-wrap:wrap">' +
    '<a class="btn ghost sm" href="/api/sites/' + site.slug + '/export">💾 Backup als ZIP</a>' +
    '<button class="btn danger sm" id="delBtn">🗑 Website löschen</button></div>' +
    '</div></div>' +
    '<div class="panel rise d2 mt"><h3>💽 Zugriff auf Server-Festplatten</h3>' +
    '<p class="muted mt" style="font-size:.86rem;line-height:1.6">Gib dieser Website einzelne Ordner deiner Server-Festplatten frei, z. B. deine Filme. ' +
    'Ein Ordner erscheint dann unter <b>' + esc(siteURL(site)) + '/&lt;adresse&gt;/</b>. Nur lesen, Videos können vor- und zurückgespult werden. ' +
    'Mit „Ordnerliste abrufbar“ bekommt deine Seite per <code>fetch(\'/filme/\', {headers: {Accept: \'application/json\'}})</code> die Liste aller Dateien — ideal für eine eigene Film-Seite.' +
    (site.type === 'proxy' ? ' <b>Bei Weiterleitungen nicht verfügbar.</b>' : '') + '</p>' +
    '<div id="mountList" class="mt" style="display:grid;gap:12px"></div>' +
    '<button class="btn ghost sm mt" id="mountAdd" type="button">＋ Ordner freigeben</button></div>' +
    (window.WebHafenGitHub ? window.WebHafenGitHub.renderPanel(site) : '') +
    '<div class="mt rise d3" style="display:flex;justify-content:flex-end">' +
    '<button class="btn" id="saveBtn">💾 Einstellungen speichern</button></div>');
  bindShell(); bindSiteTabs(site);

  const mounts = (site.mounts || []).map(m => ({ ...m }));
  const drawMounts = () => {
    $('#mountList').innerHTML = mountRows(mounts, site);
    $('#mountList').querySelectorAll('.mount-row').forEach(row => {
      const m = mounts[+row.dataset.i];
      row.querySelector('[data-k="path"]').addEventListener('input', e => { m.path = e.target.value.trim().toLowerCase(); });
      row.querySelector('[data-k="browse"]').addEventListener('change', e => { m.browse = e.target.checked; });
      row.querySelector('[data-act="del"]').addEventListener('click', () => { mounts.splice(+row.dataset.i, 1); drawMounts(); });
      row.querySelector('[data-act="pick"]').addEventListener('click', () => openDiskPicker(m.source || '', dir => {
        m.source = dir;
        if (!m.path) m.path = tailscaleHostname(dir.split('/').pop()).slice(0, 40);
        drawMounts();
      }));
    });
  };
  drawMounts();
  $('#mountAdd').addEventListener('click', () => openDiskPicker('', dir => {
    mounts.push({ path: tailscaleHostname(dir.split('/').pop()).slice(0, 40), source: dir, browse: true });
    drawMounts();
    toast('Ordner hinzugefügt — zum Übernehmen „Einstellungen speichern“ drücken.');
  }));

  if (window.WebHafenGitHub) window.WebHafenGitHub.bindPanel(site, {
    api, toast, onChange: updated => { OVERVIEW = null; return renderSiteSettings(updated); },
  });

  if ($('#tsCreateDomain')) $('#tsCreateDomain').addEventListener('click', () => openTailscaleModal(site));
  if ($('#tsEditDomain')) $('#tsEditDomain').addEventListener('click', () => openTailscaleModal(site));
  if ($('#tsRefreshDomain')) $('#tsRefreshDomain').addEventListener('click', async () => {
    const btn = $('#tsRefreshDomain'); btn.disabled = true;
    try { const d = await api('/api/sites/' + site.slug + '/tailscale'); await renderSiteSettings(d.site); }
    catch (e) { toast(e.message, 'err'); if (btn.isConnected) btn.disabled = false; }
  });
  if ($('#tsRemoveDomain')) $('#tsRemoveDomain').addEventListener('click', async () => {
    const btn = $('#tsRemoveDomain'); btn.disabled = true;
    try {
      const d = await api('/api/sites/' + site.slug + '/tailscale', { method: 'DELETE' });
      toast('Tailscale-Adresse entfernt', 'ok'); await renderSiteSettings(d.site);
    } catch (e) { toast(e.message, 'err'); if (btn.isConnected) btn.disabled = false; }
  });
  if (site.tailscale && site.tailscale.status === 'starting') watchTailscaleSite(site.slug);

  $('#saveBtn').addEventListener('click', async () => {
    try {
      const d = await api('/api/sites/' + site.slug, { method: 'PATCH', json: {
        name: $('#sName').value, type: $('#sType').value, port: +$('#sPort').value,
        enabled: $('#sEnabled').checked, pathAlias: $('#sAlias').checked,
        note: $('#sNote').value, apiTarget: $('#sApi').value,
        ...(site.tailscale ? {} : { publicUrl: $('#sUrl').value }),
        protected: $('#sProt').value.split('\n').map(x => x.trim()).filter(Boolean),
        mounts: mounts.filter(m => m.source),
      } });
      toast('Gespeichert ✓', 'ok');
      OVERVIEW = null;
      renderSiteSettings(d.site);
    } catch (e) { toast(e.message, 'err'); }
  });
  $('#delBtn').addEventListener('click', async () => {
    if (!confirm('„' + site.name + '" wirklich löschen?')) return;
    const withFiles = confirm('Auch alle DATEIEN und Statistiken löschen?\n\nOK = ja, alles weg\nAbbrechen = nur aus der Verwaltung entfernen (Dateien bleiben auf der Platte)');
    try {
      await api('/api/sites/' + site.slug + '?files=' + (withFiles ? 1 : 0), { method: 'DELETE' });
      toast('Website gelöscht', 'ok'); location.hash = '#/';
    } catch (e) { toast(e.message, 'err'); }
  });
}

/* ---------------------------- Neue Website ---------------------------- */
async function openNewSiteModal() {
  OVERVIEW = OVERVIEW || await api('/api/overview').catch(() => null);
  const ts = await api('/api/tailscale');
  const free = OVERVIEW && OVERVIEW.system ? OVERVIEW.system.ports.free : [];
  modal('<h3>＋ Neue Website</h3>',
    '<label class="fld">Name<input id="nName" placeholder="z. B. Mein Portfolio" autofocus></label>' +
    '<label class="fld">Typ<select id="nType">' +
    '<option value="static">Statisch — HTML/CSS/JS (auch GitHub-Pages-Projekte wie MFU-TEST)</option>' +
    '<option value="php">PHP — z. B. wie die Montrigor-Website</option>' +
    '<option value="proxy">Weiterleitung — ganzer Port geht an eine andere Anwendung</option></select></label>' +
    '<label class="fld">API-Ziel (optional)<input id="nApi" placeholder="z. B. 192.168.68.10:8090">' +
    '<span class="muted" style="font-size:.82rem;line-height:1.5;display:block;margin-top:6px">' +
    'Nur nötig, wenn die Website ein Backend braucht. Aufrufe ab <code>/api/</code> gehen dann dorthin.</span></label>' +
    '<label class="fld">Port<select id="nPort"><option value="">Automatisch (nächster freier)</option>' +
    free.map(p => '<option value="' + p + '">' + p + '</option>').join('') + '</select></label>' +
    '<label class="fld">Eigene Adresse (optional)<input id="nUrl" placeholder="https://meine-adresse.example"></label>' +
    '<button class="btn ghost sm" id="nTsToggle" type="button">Create Domain using Tailscale</button>' +
    '<div id="nTsPanel" hidden>' + tailscaleEditor('nTs', ts) + '</div>' +
    '<p class="muted" style="font-size:.84rem;line-height:1.5">Die Website startet mit einer schönen Platzhalter-Seite. ' +
    'Danach einfach im Dateimanager eine ZIP hochladen oder Dateien reinziehen.</p>',
    '<button class="btn ghost" data-close>Abbrechen</button><button class="btn" id="nCreate">⚓ Erstellen</button>');
  let useTailscale = false;
  bindTailscaleEditor('nTs');
  $('#nTsToggle').addEventListener('click', () => {
    useTailscale = !useTailscale;
    $('#nTsPanel').hidden = !useTailscale; $('#nUrl').disabled = useTailscale;
    $('#nTsToggle').textContent = useTailscale ? 'Tailscale-Adresse weglassen' : 'Create Domain using Tailscale';
    $('#nCreate').textContent = useTailscale ? '⚓ Erstellen & Create Domain' : '⚓ Erstellen';
    if (useTailscale && !$('#nTsHostname').value) $('#nTsHostname').value = tailscaleHostname($('#nName').value);
  });
  $('#nCreate').addEventListener('click', async () => {
    const btn = $('#nCreate'); let createdSite = null;
    try {
      const domain = useTailscale ? tailscaleValues('nTs') : null;
      if (domain && !ts.available) throw new Error(tailscaleConnectionText(ts));
      btn.disabled = true; btn.textContent = 'Wird erstellt …';
      const d = await api('/api/sites', { method: 'POST', json: {
        name: $('#nName').value, type: $('#nType').value, apiTarget: $('#nApi').value,
        port: $('#nPort').value || undefined, publicUrl: domain ? '' : $('#nUrl').value } });
      createdSite = d.site;
      if (domain) await api('/api/sites/' + d.site.slug + '/tailscale', { method: 'POST', json: domain });
      closeModal(); toast('Website „' + d.site.name + '" läuft auf Port ' + d.site.port + ' ✓', 'ok');
      OVERVIEW = null;
      location.hash = '#/site/' + d.site.slug + (domain ? '/settings' : '/files');
      route();
    } catch (e) {
      if (createdSite) {
        closeModal(); OVERVIEW = null;
        toast('Website wurde erstellt. Tailscale-Adresse konnte nicht gestartet werden: ' + e.message, 'err');
        location.hash = '#/site/' + createdSite.slug + '/settings'; route();
      } else {
        toast(e.message, 'err');
        if ($('#nTsError') && useTailscale) $('#nTsError').textContent = e.message;
        if (btn.isConnected) { btn.disabled = false; btn.textContent = useTailscale ? '⚓ Erstellen & Create Domain' : '⚓ Erstellen'; }
      }
    }
  });
}

/* ---------------------------- Modal ---------------------------- */
function modal(head, body, foot, wide) {
  closeModal();
  const el = document.createElement('div');
  el.className = 'modal'; el.id = 'modal';
  el.innerHTML = '<div class="back" data-close></div><div class="box' + (wide ? ' wide' : '') + '">' +
    '<div class="head">' + head + '<button class="ibtn" data-close style="font-size:1.2rem">✕</button></div>' +
    '<div class="body">' + body + '</div><div class="foot">' + foot + '</div></div>';
  document.body.appendChild(el);
  el.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));
}
function closeModal() { const m = $('#modal'); if (m) m.remove(); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

/* ---------------------------- Router ---------------------------- */
async function route() {
  const h = location.hash || '#/';
  try {
    const m = /^#\/site\/([a-z0-9-]+)(?:\/(files|settings))?/.exec(h);
    if (m) {
      const d = await api('/api/sites/' + m[1]);
      if (m[2] === 'files') return renderSiteFiles(d.site);
      if (m[2] === 'settings') return renderSiteSettings(d.site);
      return renderSiteDash(d.site);
    }
    if (h.startsWith('#/system')) return renderSystem();
    return renderOverview();
  } catch (e) {
    if (e.message !== 'Nicht angemeldet') { toast(e.message, 'err'); }
  }
}
async function boot() {
  try {
    const me = await api('/api/me');
    if (!me.authed) return renderLogin();
    route();
  } catch (_) { renderLogin(); }
}
addEventListener('hashchange', route);
initBG();
boot();
