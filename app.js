{
'use strict';
/* Library Bodard (anciennement « Bibliothèque de nuit »), version Android.
   Les textes et les réglages sont lus en ligne (Supabase), gardés sur le téléphone pour la lecture hors connexion,
   et modifiés depuis l'espace auteur, protégé par un code vérifié par le serveur. */
const APP_NAME = 'Library Bodard';
const APP_VERSION = '1.3';
const SB_URL = 'https://iyoxvhepzwwjbxdxmtzy.supabase.co';
const SB_KEY = 'sb_publishable_Y-0d6wbMI04IA12Atbn5cQ_Bm4uETXh';
const PUB = SB_URL + '/storage/v1/object/public/fichiers/';
const PDFLIB = 'lib/';
const MAXFILE = 50 * 1048576;
const NATIVE = window.Android || null;

const $ = id => document.getElementById(id);
const app = $('app');

const store = {
  get(k, d) { try { const v = localStorage.getItem('bdn:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { if (v == null) localStorage.removeItem('bdn:' + k); else localStorage.setItem('bdn:' + k, JSON.stringify(v)); } catch (e) {} }
};
const sess = {
  get(k) { try { const v = sessionStorage.getItem('bdn:' + k); return v == null ? null : JSON.parse(v); } catch (e) { return null; } },
  set(k, v) { try { if (v == null) sessionStorage.removeItem('bdn:' + k); else sessionStorage.setItem('bdn:' + k, JSON.stringify(v)); } catch (e) {} }
};

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : d; };
const slugify = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'sans-titre';
function fnv(str) { let h = 0x811c9dc5; for (const ch of String(str)) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); }

/* ---------- Données ---------- */
function normalize(d) {
  d = d && typeof d === 'object' ? d : {};
  d.items = Array.isArray(d.items) ? d.items.filter(i => i && typeof i === 'object') : [];
  d.settings = d.settings && typeof d.settings === 'object' ? d.settings : {};
  if (d.settings.splashPhoto === 'local:couverture.jpg') d.settings.splashPhoto = 'local:ouverture.jpg';
  d.items.forEach(it => {
    if (!/^[a-z0-9-]{1,60}$/.test(it.id || '')) it.id = slugify(it.title) + '-' + fnv(Math.random()).slice(0, 4);
    if (!it.cover || typeof it.cover !== 'object') it.cover = {};
  });
  return d;
}
let seed = {};
try { seed = JSON.parse($('library').textContent); } catch (e) { seed = {}; }
const cachedLib = store.get('lib', null);
const useCache = !!(cachedLib && cachedLib.data && Array.isArray(cachedLib.data.items));
let lib = normalize(useCache ? cachedLib.data : seed);

const S = {view: '', tab: '', unlocked: false, secret: null, draft: null, set: null, scroll: {}, code: null, changeCode: false,
  restore: null, resume: '', base: useCache ? cachedLib.at || null : null, online: null};

/* Une image est soit livrée avec l'application (local:nom.jpg), soit envoyée en ligne par l'auteur. */
function media(r) {
  if (typeof r !== 'string' || !r) return '';
  if (/^local:[a-z0-9][a-z0-9._-]{0,80}$/i.test(r)) return 'img/' + r.slice(6);
  if (r.indexOf(PUB) === 0 && /^[A-Za-z0-9/._-]{1,200}$/.test(r.slice(PUB.length)) && r.indexOf('..') < 0) return r;
  return '';
}
const pdfUrlOf = it => it && it.pdf && typeof it.pdf.url === 'string' && media(it.pdf.url) === it.pdf.url ? it.pdf.url : '';
const author = () => lib.settings.authorName || 'Franklin Bodard';
const byOrder = (a, b) => (a.order || 0) - (b.order || 0);
const texts = () => lib.items.filter(i => i.kind === 'texte').sort(byOrder);
const books = () => lib.items.filter(i => i.kind === 'livre').sort(byOrder);
const findItem = id => lib.items.find(i => i.id === id);
const words = s => (String(s || '').match(/[\p{L}\p{N}’']+/gu) || []).length;
const minutes = it => Math.max(1, Math.round(words(it.body) / 180));
const route2 = it => (it.kind === 'livre' ? 'livre-' : 'texte-') + it.id;
const defTab = () => S.tab || (books().length ? 'livres' : 'textes');
const size = n => n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' Mo' : Math.max(1, Math.round(n / 1024)) + ' Ko';
function waitTxt(s) {
  s = Math.max(1, Math.round(Number(s) || 0));
  if (s < 60) return 'moins d’une minute';
  const m = Math.ceil(s / 60);
  if (m < 60) return m + ' minute' + (m > 1 ? 's' : '');
  const h = Math.round(m / 60);
  return h + ' heure' + (h > 1 ? 's' : '');
}

/* ---------- Serveur ---------- */
async function sbFetch(path, opt) {
  opt = opt || {};
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const tm = setTimeout(() => { if (ctl) ctl.abort(); }, opt.timeout || 20000);
  let r;
  try {
    r = await fetch(SB_URL + path, {method: opt.method || 'GET', headers: {apikey: SB_KEY, 'Content-Type': 'application/json'},
      body: opt.body === undefined ? undefined : JSON.stringify(opt.body), cache: 'no-store', signal: ctl ? ctl.signal : undefined});
  } catch (e) { clearTimeout(tm); throw {code: 'network'}; }
  let j = null;
  try { const t = await r.text(); j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
  clearTimeout(tm);
  if (!r.ok) {
    const o = j && typeof j === 'object' ? j : {};
    throw {code: typeof o.error === 'string' ? o.error : 'http', status: r.status, wait: o.wait, left: o.left};
  }
  return j;
}
const rpc = (fn, args) => sbFetch('/rest/v1/rpc/' + fn, {method: 'POST', body: args || {}});
const fetchRow = () => sbFetch('/rest/v1/library?id=eq.main&select=data,updated_at').then(rows => Array.isArray(rows) && rows[0] && rows[0].data && Array.isArray(rows[0].data.items) ? rows[0] : null);

let fetching = null, lastFetch = 0;
function refresh(manual) {
  if (fetching) return fetching;
  fetching = (async () => {
    try {
      const row = await fetchRow();
      lastFetch = Date.now(); S.online = true;
      if (!row) { if (manual) toast('Bibliothèque à jour.'); return false; }
      const changed = row.updated_at !== S.base || !useCacheOrFetched;
      S.base = row.updated_at;
      if (changed) {
        lib = normalize(row.data);
        store.set('lib', {data: lib, at: row.updated_at});
        useCacheOrFetched = true;
        rerender();
        pruneBooks();
      }
      if (manual) toast(changed ? 'Bibliothèque mise à jour.' : 'Bibliothèque à jour.');
      return changed;
    } catch (e) {
      S.online = false;
      if (manual) toast('Pas de connexion. Tu lis la dernière version gardée sur ton téléphone.', 4600);
      return false;
    } finally { fetching = null; }
  })();
  return fetching;
}
let useCacheOrFetched = useCache;
function rerender() {
  if (S.view === 'home' || S.view === 'author' || S.view === 'splash') route();
}

/* ---------- Icônes ---------- */
const sv = p => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
const ICON = {
  back: sv('<path d="M15 5l-7 7 7 7"/>'),
  close: sv('<path d="M6 6l12 12M18 6L6 18"/>'),
  lib: sv('<path d="M5 4v16M9 4v16M13.5 4.5l5 15"/>'),
  book: sv('<path d="M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5V19c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5z"/><path d="M12 6v13.5"/>'),
  user: sv('<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6"/>'),
  pen: sv('<path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/>'),
  plus: sv('<path d="M12 5v14M5 12h14"/>'),
  lock: sv('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>'),
  sun: sv('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: sv('<path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/>'),
  ig: sv('<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".6" fill="currentColor"/>'),
  img: sv('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M20 16l-5-5-8 8"/>'),
  file: sv('<path d="M7 3.5h7l4 4V20a.5.5 0 01-.5.5h-10A.5.5 0 017 20z"/><path d="M14 3.5V8h4"/>'),
  share: sv('<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/>')
};

/* ---------- Couverture ---------- */
const FILTERS = {none: '', warm: 'sepia(.35) brightness(.95)', dark: 'sepia(.45) brightness(.6) contrast(1.15)'};
function filterOf(c) {
  const f = c && c.filter;
  if (!f) return '';
  if (Object.prototype.hasOwnProperty.call(FILTERS, f)) return FILTERS[f];
  return /^(?:(?:sepia|brightness|contrast|saturate|grayscale)\(\d*\.?\d+\)\s*)+$/.test(f) ? f : '';
}
const safeColor = c => /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '#080605';
const imgStyle = c => 'object-position:' + num(c.x, 50) + '% ' + num(c.y, 50) + '%;' + (filterOf(c) ? 'filter:' + filterOf(c) + ';' : '');
function coverHTML(it, src) {
  const c = it.cover || {};
  const title = String(c.title || it.title || '').trim() || 'Sans titre';
  const longest = Math.max(3, ...title.split(/\s+/).map(w => [...w].length));
  const fs = Math.min(15, 82 / (longest * 0.86));
  const at = c.at === 'top' ? 't' : 'b';
  const u = src || media(c.src);
  const img = u ? '<img src="' + esc(u) + '" alt="' + esc(c.alt || '') + '" loading="lazy" decoding="async" style="' + imgStyle(c) + '">' : '';
  return '<div class="cover' + (u ? '' : ' empty') + '" style="--cbg:' + safeColor(c.bg) + '">' + img +
    '<div class="sh ' + at + '"></div><div class="ct ' + at + '"><h3 style="--fs:' + fs.toFixed(2) + 'cqw">' + esc(title).replace(/\n/g, '<br>') + '</h3><span class="by">' + esc(author()) + '</span></div></div>';
}

/* ---------- Mise en forme du texte : ** or **, _italique_ ---------- */
function inline(s) {
  return esc(s).replace(/\*\*([\s\S]+?)\*\*/g, '<span class="g">$1</span>').replace(/(^|[\s(«“"])_([^_\n]+?)_(?=$|[\s).,;:!?»”"…])/g, '$1<em>$2</em>');
}
function bodyHTML(body) {
  return String(body || '').replace(/\r/g, '').split(/\n[ \t]*\n/).map(p => p.trim()).filter(Boolean).map(p => {
    const whole = /^\*\*[\s\S]+\*\*$/.test(p) && !p.slice(2, -2).includes('**');
    const h = inline(p).replace(/\n/g, '<br>');
    return whole ? '<p class="gp">' + h + '</p>' : '<p>' + h + '</p>';
  }).join('');
}

/* ---------- Messages ---------- */
let toastT = 0;
function toast(msg, ms) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms || 3200);
}
function busy(msg) {
  let b = $('busy');
  if (!b) { b = document.createElement('div'); b.id = 'busy'; b.className = 'busy'; b.innerHTML = '<div><i></i><p id="busymsg"></p></div>'; document.body.appendChild(b); }
  $('busymsg').textContent = msg;
}
function unbusy() { const b = $('busy'); if (b) b.remove(); }
function dialog(title, text, actions) {
  const d = document.createElement('div');
  d.className = 'dlg';
  d.innerHTML = '<div class="dbox" role="dialog" aria-modal="true" aria-labelledby="dlgt"><h2 id="dlgt"></h2><p></p><div class="dact"></div></div>';
  d.querySelector('h2').textContent = title;
  d.querySelector('p').textContent = text;
  const box = d.querySelector('.dact');
  const close = () => d.remove();
  actions.forEach(a => {
    const b = document.createElement('button');
    b.className = 'btn ' + (a.cls || '');
    b.textContent = a.label;
    b.addEventListener('click', () => { close(); if (a.fn) a.fn(); });
    box.appendChild(b);
  });
  d.addEventListener('click', e => { if (e.target === d) close(); });
  document.body.appendChild(d);
  const first = box.querySelector('button'); if (first) first.focus();
}
function shareApp() {
  const st = lib.settings;
  const link = /^https:\/\/\S+$/.test(st.shareLink || '') ? st.shareLink : '';
  const text = APP_NAME + ', les textes de ' + author() + (link ? ' : ' + link : '');
  if (NATIVE && typeof NATIVE.share === 'function') { try { NATIVE.share(text); return; } catch (e) {} }
  if (navigator.share) { navigator.share({text}).catch(() => {}); return; }
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast('Lien copié.'), () => toast(text, 6000));
  else toast(text, 6000);
}

/* ---------- Navigation ---------- */
function go(h) { if (location.hash === '#' + h) route(); else location.hash = h; }
function navHTML(cur) {
  const last = findItem(store.get('last', ''));
  const lastHref = last ? '#' + route2(last) : '#' + defTab();
  return '<nav class="nav" aria-label="Navigation"><div>' +
    '<a href="#' + defTab() + '"' + (cur === 'home' ? ' aria-current="page"' : '') + '>' + ICON.lib + '<span>Bibliothèque</span></a>' +
    '<a href="' + lastHref + '"' + (last ? '' : ' data-act="nolast"') + '>' + ICON.book + '<span>Reprendre</span></a>' +
    '<a href="#auteur"' + (cur === 'author' ? ' aria-current="page"' : '') + '>' + ICON.user + '<span>L’auteur</span></a></div></nav>';
}
function route() {
  if (S.view === 'home') S.scroll[S.tab] = window.scrollY;
  stopPdf();
  const h = decodeURIComponent(location.hash.replace(/^#/, ''));
  if (h === 'textes' || h === 'livres') { S.tab = h; return home(); }
  if (h.indexOf('texte-') === 0) { const it = findItem(h.slice(6)); if (it && it.kind === 'texte') return readText(it); }
  if (h.indexOf('livre-') === 0) { const it = findItem(h.slice(6)); if (it && it.kind === 'livre') return readBook(it); }
  if (h === 'auteur') return authorPage();
  if (h === 'code') return codePage();
  if (h === 'reglages') { if (S.unlocked) return settingsPage(); S.resume = 'reglages'; return go('code'); }
  if (h === 'modifier') return S.unlocked && S.draft ? editorPage() : go(defTab());
  if (h === '' && !sess.get('seen')) return splash();
  return home();
}
/* Bouton « retour » d'Android : appelé par l'application. Renvoie false pour quitter. */
window.__back = function () {
  const d = document.querySelector('.dlg'); if (d) { d.remove(); return true; }
  if ($('busy')) return true;
  switch (S.view) {
    case 'home': case 'splash': case '': return false;
    case 'text': go('textes'); return true;
    case 'book': go('livres'); return true;
    case 'code': go(S.changeCode ? 'reglages' : 'auteur'); return true;
    case 'settings': S.set = null; go('auteur'); return true;
    case 'preview': editorPage(); return true;
    case 'edit': leaveEditor(); return true;
    default: go(defTab()); return true;
  }
};

/* ---------- Ouverture ---------- */
function splash() {
  S.view = 'splash';
  const st = lib.settings;
  const ph = media(st.splashPhoto);
  app.innerHTML = '<main class="splash">' + (ph ? '<img src="' + esc(ph) + '" alt="L’auteur qui lit à la lumière d’une lampe">' : '') +
    '<div><span class="eyebrow">' + esc(APP_NAME) + '</span><h1>' + esc(author()).replace(' ', '<br>') + '</h1>' +
    '<p>Des histoires écrites la nuit,<br>à lire sous une seule lampe.</p>' +
    '<a class="btn" href="#' + defTab() + '" data-act="enter">Entrer dans la bibliothèque</a></div></main>';
  window.scrollTo(0, 0);
}

/* ---------- Accueil ---------- */
function cardHTML(it) {
  const sub = it.kind === 'livre' ? 'Livre' : minutes(it) + ' min de lecture';
  return '<div class="card"><a href="#' + route2(it) + '">' + coverHTML(it) + '<b>' + esc(it.title) + '</b><small>' + sub + '</small></a>' +
    (S.unlocked ? '<button class="pen" data-act="edit" data-id="' + esc(it.id) + '" aria-label="Modifier ' + esc(it.title) + '">' + ICON.pen + '</button>' : '') + '</div>';
}
function emptyHTML(tab) {
  if (tab === 'livres') {
    return '<div class="empty-st"><b>Les livres arrivent bientôt</b>' + (S.unlocked ? 'Ajoute ton premier livre en PDF.<button class="btn" data-act="new" data-kind="livre">' + ICON.plus + 'Ajouter un livre</button>' : 'En attendant, les textes t’attendent dans l’onglet d’à côté.') + '</div>';
  }
  return '<div class="empty-st"><b>Aucun texte pour l’instant</b>' + (S.unlocked ? '<button class="btn" data-act="new" data-kind="texte">' + ICON.plus + 'Ajouter un texte</button>' : '') + '</div>';
}
function home() {
  S.view = 'home';
  const tab = S.tab = defTab();
  const list = tab === 'livres' ? books() : texts();
  const restore = S.unlocked && S.restore ? '<div class="banner"><p>Un brouillon non enregistré t’attend' + (S.restore.title ? ' : « ' + esc(S.restore.title) + ' »' : '') + '.</p><button class="mini gold" data-act="restore">Reprendre</button><button class="mini" data-act="norestore">Ignorer</button></div>' : '';
  const abar = S.unlocked ? '<div class="abar">' + ICON.pen + '<span>Mode auteur</span><a class="mini" href="#reglages">Réglages</a><button class="mini" data-act="lock">Quitter</button></div>' : '';
  app.innerHTML = '<main class="home"><header class="brand"><small>' + esc(author()) + '</small><h1>Ma bibliothèque</h1><em>Mes livres, mes textes, mes nuits</em></header>' +
    abar + restore + '<div class="ptr" id="ptr" aria-hidden="true"><span>Tirer pour actualiser</span></div>' +
    '<div class="tabs" role="tablist"><a role="tab" href="#livres" aria-selected="' + (tab === 'livres') + '">Livres</a><a role="tab" href="#textes" aria-selected="' + (tab === 'textes') + '">Textes</a></div>' +
    (list.length ? '<section class="grid' + (S.unlocked ? ' edit' : '') + '" aria-label="' + (tab === 'livres' ? 'Livres' : 'Textes') + '">' + list.map(cardHTML).join('') + '</section>' : emptyHTML(tab)) +
    '</main>' + (S.unlocked ? '<button class="fab" data-act="add">' + ICON.plus + 'Ajouter</button>' : '') + navHTML('home');
  window.scrollTo(0, S.scroll[tab] || 0);
}

/* ---------- Lecture d'un texte ---------- */
function readText(it, preview) {
  S.view = preview ? 'preview' : 'text';
  if (!preview) store.set('last', it.id);
  const c = it.cover || {};
  const list = texts();
  const i = list.findIndex(x => x.id === it.id);
  const nx = !preview && list.length > 1 && i >= 0 ? list[(i + 1) % list.length] : null;
  const paper = store.get('paper', false);
  const src = preview ? (S.draft.coverURL || media(c.src)) : media(c.src);
  app.innerHTML = (preview ? '<div class="pvbar"><span>Aperçu, rien n’est encore enregistré</span><button class="mini gold" data-act="edback">Revenir à l’édition</button></div>' : '') +
    '<div class="reader' + (paper ? ' paper' : '') + '" id="reader" style="--rs:' + store.get('rs', 20) + 'px">' +
    '<div class="rbar">' + (preview ? '<span class="ib"></span>' : '<a class="ib" href="#textes" aria-label="Retour à la bibliothèque">' + ICON.back + '</a>') + '<span class="sp"></span>' +
    '<button class="ib" data-act="fs" data-d="-2" aria-label="Texte plus petit">A−</button><button class="ib" data-act="fs" data-d="2" aria-label="Texte plus grand">A+</button>' +
    '<button class="ib" data-act="paper" aria-label="' + (paper ? 'Fond de nuit' : 'Fond papier') + '">' + (paper ? ICON.moon : ICON.sun) + '</button><i class="prog" id="prog"></i></div>' +
    '<div class="hero">' + (src ? '<img src="' + esc(src) + '" alt="' + esc(c.alt || '') + '" style="' + imgStyle(c) + '">' : '') +
    '<div class="htitle"><h1>' + esc(it.title || 'Sans titre') + '</h1><p>' + esc(author()) + ' · ' + minutes(it) + ' min</p></div></div>' +
    '<div class="rule"></div><article class="txt">' + bodyHTML(it.body) + '</article>' +
    '<p class="sig">' + esc(it.signature || author()) + '</p><div class="rule"></div>' +
    (nx ? '<div class="nextc"><small>Texte suivant</small><a href="#' + route2(nx) + '">' + coverHTML(nx) + '<span><b>' + esc(nx.title) + '</b><em>' + minutes(nx) + ' min de lecture</em></span></a></div>' : '') +
    (preview ? '' : '<div class="rend"><a class="btn ghost" href="#textes">Retour à la bibliothèque</a></div>') + '</div>';
  window.scrollTo(0, 0);
  progress();
}
function progress() {
  const p = $('prog'); if (!p) return;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  p.style.width = (max > 0 ? Math.min(100, window.scrollY / max * 100) : 0) + '%';
}

/* ---------- Liseuse PDF ---------- */
const PDF = {doc: null, token: 0, io: null, queue: Promise.resolve(), item: null, n: 0};
let pdfReady = null;
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('script')); document.head.appendChild(s); });
}
function loadPdfJs() {
  if (!pdfReady) {
    // Le moteur PDF tourne dans la page elle-même : c'est le plus sûr dans l'application.
    pdfReady = loadScript(PDFLIB + 'pdf.min.js').then(() => loadScript(PDFLIB + 'pdf.worker.min.js')).then(() => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFLIB + 'pdf.worker.min.js';
    }).catch(e => { pdfReady = null; throw e; });
  }
  return pdfReady;
}
/* Le PDF est gardé sur le téléphone après la première ouverture : il se relit hors connexion. */
async function pdfData(url, onProg) {
  let cache = null;
  try {
    if (window.caches) {
      cache = await caches.open('bdn-livres');
      const hit = await cache.match(url);
      if (hit) return new Uint8Array(await hit.arrayBuffer());
    }
  } catch (e) { cache = null; }
  const r = await fetch(url);
  if (!r.ok) throw new Error('http ' + r.status);
  const total = Number(r.headers.get('content-length')) || 0;
  let data;
  if (r.body && r.body.getReader) {
    const rd = r.body.getReader(); const parts = []; let got = 0;
    for (;;) { const x = await rd.read(); if (x.done) break; parts.push(x.value); got += x.value.length; if (onProg) onProg(got, total); }
    data = new Uint8Array(got); let o = 0; for (const p of parts) { data.set(p, o); o += p.length; }
  } else data = new Uint8Array(await r.arrayBuffer());
  if (cache) { try { await cache.put(url, new Response(data.slice(0), {headers: {'Content-Type': 'application/pdf'}})); } catch (e) {} }
  return data;
}
async function pruneBooks() {
  try {
    if (!window.caches) return;
    const keep = new Set(books().map(pdfUrlOf).filter(Boolean));
    const c = await caches.open('bdn-livres');
    for (const req of await c.keys()) if (!keep.has(req.url)) await c.delete(req);
  } catch (e) {}
}
function stopPdf() {
  PDF.token++;
  if (PDF.io) { PDF.io.disconnect(); PDF.io = null; }
  if (PDF.doc) { try { PDF.doc.destroy(); } catch (e) {} PDF.doc = null; }
  PDF.item = null;
}
function pmsg(t) { const m = $('pmsg'); if (m) m.textContent = t; }
async function readBook(it) {
  S.view = 'book';
  store.set('last', it.id);
  const night = store.get('pdfnight', false);
  app.innerHTML = '<div class="pdfv' + (night ? ' night' : '') + '" id="pdfv"><div class="rbar"><a class="ib" href="#livres" aria-label="Retour à la bibliothèque">' + ICON.back + '</a><b>' + esc(it.title) + '</b>' +
    '<button class="ib" data-act="pdfnight" aria-label="' + (night ? 'Pages claires' : 'Pages de nuit') + '">' + (night ? ICON.sun : ICON.moon) + '</button></div>' +
    (it.description ? '<p class="pdesc">' + esc(it.description) + '</p>' : '') +
    '<div class="pages" id="pages"><div class="pload">' + coverHTML(it) + '<p id="pmsg">Ouverture du livre…</p></div></div>' +
    '<div class="pfoot"><i id="pbar"></i><span id="pinfo">' + esc(it.title) + '</span></div></div>';
  window.scrollTo(0, 0);
  const url = pdfUrlOf(it);
  if (!url) { pmsg('Ce livre n’a pas encore de fichier PDF.'); return; }
  const tok = PDF.token;
  PDF.item = it;
  try {
    await loadPdfJs();
    if (tok !== PDF.token) return;
    const data = await pdfData(url, (got, total) => { if (tok === PDF.token) pmsg(total ? 'Chargement… ' + Math.min(100, Math.round(got / total * 100)) + ' %' : 'Chargement… ' + size(got)); });
    if (tok !== PDF.token) return;
    pmsg('Ouverture du livre…');
    const doc = await window.pdfjsLib.getDocument({data, isEvalSupported: false, standardFontDataUrl: PDFLIB + 'standard_fonts/'}).promise;
    if (tok !== PDF.token) { doc.destroy(); return; }
    PDF.doc = doc; PDF.n = doc.numPages;
    const p1 = await doc.getPage(1);
    const v = p1.getViewport({scale: 1});
    const ar = (v.width / v.height).toFixed(4);
    const pages = $('pages');
    let h = '';
    for (let n = 1; n <= doc.numPages; n++) h += '<div class="page" data-n="' + n + '" style="aspect-ratio:' + ar + '"><canvas></canvas><span class="pn">' + n + '</span></div>';
    pages.innerHTML = h;
    PDF.io = new IntersectionObserver(es => {
      es.forEach(e => { if (e.isIntersecting) queuePage(e.target, tok); else freePage(e.target); });
    }, {rootMargin: '120% 0px'});
    pages.querySelectorAll('.page').forEach(el => PDF.io.observe(el));
    const lp = Math.min(PDF.n, store.get('pg:' + it.id, 1));
    if (lp > 1) { const el = pages.children[lp - 1]; if (el) el.scrollIntoView(); toast('Reprise à la page ' + lp); }
    pageInfo();
  } catch (e) {
    if (tok === PDF.token) pmsg(navigator.onLine === false ? 'Pas de connexion. Une fois ouvert une première fois, ce livre se lira aussi hors connexion.' : 'Impossible d’ouvrir ce livre. Vérifie ta connexion, puis réessaie.');
  }
}
function queuePage(el, tok) {
  if (el.dataset.r === '1') return;
  el.dataset.r = '1';
  PDF.queue = PDF.queue.then(() => renderPage(el, tok)).catch(() => {});
}
async function renderPage(el, tok) {
  if (tok !== PDF.token || !PDF.doc || el.dataset.r !== '1') return;
  try {
    const page = await PDF.doc.getPage(+el.dataset.n);
    if (tok !== PDF.token || el.dataset.r !== '1') return;
    const v1 = page.getViewport({scale: 1});
    const w = el.clientWidth || 360;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const vp = page.getViewport({scale: w * dpr / v1.width});
    const cv = el.querySelector('canvas');
    cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
    el.style.aspectRatio = (v1.width / v1.height).toFixed(4);
    await page.render({canvasContext: cv.getContext('2d'), viewport: vp}).promise;
    if (el.dataset.r === '1') el.classList.add('done');
  } catch (e) { el.dataset.r = '0'; }
}
function freePage(el) {
  if (el.dataset.r !== '1') return;
  el.dataset.r = '0';
  el.classList.remove('done');
  const cv = el.querySelector('canvas'); cv.width = 0; cv.height = 0;
}
let pgSave = 0;
function pageInfo() {
  const pages = $('pages'); if (!pages || !PDF.n || !PDF.item) return;
  const mid = window.innerHeight / 2;
  let cur = 1;
  for (const el of pages.children) { const r = el.getBoundingClientRect(); if (r.bottom >= mid) { cur = +el.dataset.n || 1; break; } }
  const info = $('pinfo'); if (info) info.textContent = 'Page ' + cur + ' sur ' + PDF.n;
  const bar = $('pbar'); if (bar) bar.style.width = (cur / PDF.n * 100) + '%';
  clearTimeout(pgSave);
  const id = PDF.item.id;
  pgSave = setTimeout(() => store.set('pg:' + id, cur), 500);
}

/* ---------- Auteur ---------- */
function authorPage() {
  S.view = 'author';
  const st = lib.settings;
  const nb = books().length, nt = texts().length;
  const insta = /^[A-Za-z0-9._]{1,30}$/.test(st.instagram || '') ? st.instagram : '';
  const ph = media(st.authorPhoto);
  app.innerHTML = '<main class="author"><div class="ahero">' + (ph ? '<img src="' + esc(ph) + '" alt="Portrait de l’auteur">' : '') + '</div>' +
    '<div class="abox"><span class="eyebrow">L’auteur</span><h1>' + esc(author()) + '</h1>' + (st.city ? '<p class="city">' + esc(st.city) + '</p>' : '') +
    (st.bio ? '<p class="bio">' + esc(st.bio) + '</p>' : '') +
    (S.unlocked ? '<p class="hint">Tu peux changer cette présentation dans les réglages.</p>' : '') +
    '<div class="stats"><div><b>' + nb + '</b><span>' + (nb > 1 ? 'livres' : 'livre') + '</span></div><div><b>' + nt + '</b><span>' + (nt > 1 ? 'textes' : 'texte') + '</span></div></div>' +
    (insta ? '<a class="btn" href="https://www.instagram.com/' + insta + '/" target="_blank" rel="noopener">' + ICON.ig + '@' + esc(insta) + '</a>' : '') +
    '<button class="btn ghost" data-act="share">' + ICON.share + 'Partager l’application</button>' +
    (S.unlocked ? '<a class="btn ghost" href="#reglages" style="margin-top:10px">Réglages</a>' : '') +
    '<a class="discreet" href="#code">' + ICON.lock + (S.unlocked ? 'Mode auteur activé' : 'Espace auteur') + '</a></div></main>' + navHTML('author');
  window.scrollTo(0, 0);
}

/* ---------- Code (vérifié par le serveur) ---------- */
function codePage() {
  S.view = 'code';
  if (S.unlocked && !S.changeCode) { go(defTab()); return; }
  S.code = {val: '', first: null, mode: S.changeCode ? 'create' : 'wait'};
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];
  app.innerHTML = '<main class="code"><div class="rbar"><a class="ib" href="' + (S.changeCode ? '#reglages' : '#auteur') + '" aria-label="Retour">' + ICON.back + '</a></div>' +
    '<div class="lock">' + ICON.lock + '</div><h1>' + (S.changeCode ? 'Nouveau code' : 'Espace auteur') + '</h1><p id="csub"></p>' +
    '<div class="dots" id="dots" aria-hidden="true"><i></i><i></i><i></i><i></i></div><p class="cmsg" id="cmsg" role="alert"></p><p class="sr" id="clive" aria-live="polite"></p>' +
    '<div class="cretry" id="cretry" hidden><button class="btn ghost" data-act="coderetry">Réessayer</button></div>' +
    '<div class="pad">' + keys.map(k => k === '' ? '<button class="blank" tabindex="-1" aria-hidden="true"></button>' :
      k === 'del' ? '<button data-act="key" data-k="del" aria-label="Effacer">⌫</button>' : '<button data-act="key" data-k="' + k + '">' + k + '</button>').join('') + '</div></main>';
  codeSub();
  window.scrollTo(0, 0);
  if (!S.changeCode) codeStatus();
}
async function codeStatus() {
  const C = S.code; if (!C) return;
  C.mode = 'wait'; codeMsg(''); codeSub();
  try {
    const r = await rpc('author_status');
    if (S.code !== C || S.view !== 'code') return;
    C.mode = r && r.hasCode ? 'enter' : 'create';
    codeSub();
    if (r && r.wait > 0) codeMsg('Trop d’essais. Réessaie dans ' + waitTxt(r.wait) + '.');
  } catch (e) {
    if (S.code !== C || S.view !== 'code') return;
    C.mode = e && e.code === 'network' ? 'offline' : 'down'; codeSub();
  }
}
function codeSub() {
  const C = S.code, m = C.mode;
  const sub = {
    wait: 'Connexion…',
    offline: 'Il faut une connexion Internet pour entrer dans l’espace auteur.',
    down: 'Le serveur de la bibliothèque ne répond pas pour l’instant. Réessaie dans un moment.',
    enter: 'Entre ton code pour modifier ta bibliothèque.',
    create: S.changeCode ? 'Choisis ton nouveau code à 4 chiffres.' : 'Choisis un code à 4 chiffres. Il te sera demandé pour modifier ta bibliothèque.',
    confirm: 'Entre encore une fois le même code.',
    check: 'Vérification…'
  }[m] || '';
  $('csub').textContent = sub;
  [...$('dots').children].forEach((d, i) => d.classList.toggle('on', i < C.val.length));
  $('dots').classList.toggle('wait', m === 'check' || m === 'wait');
  const pad = document.querySelector('.pad'); if (pad) pad.classList.toggle('off', !['enter', 'create', 'confirm'].includes(m));
  const rt = $('cretry'); if (rt) rt.hidden = m !== 'offline' && m !== 'down';
  $('clive').textContent = C.val.length + ' chiffre' + (C.val.length > 1 ? 's' : '') + ' sur 4';
}
function codeMsg(t) { const m = $('cmsg'); if (m) m.textContent = t; }
function codeKey(k) {
  const C = S.code; if (!C || !['enter', 'create', 'confirm'].includes(C.mode)) return;
  codeMsg('');
  if (k === 'del') { C.val = C.val.slice(0, -1); return codeSub(); }
  if (C.val.length >= 4) return;
  C.val += k; codeSub();
  if (C.val.length < 4) return;
  setTimeout(() => codeDone(C), 160);
}
async function codeDone(C) {
  if (S.code !== C || C.val.length !== 4) return;
  const val = C.val, prev = C.mode;
  if (prev === 'create') { C.first = val; C.val = ''; C.mode = 'confirm'; return codeSub(); }
  if (prev === 'confirm' && val !== C.first) { C.mode = 'create'; C.first = null; return codeFail('Les deux codes ne sont pas les mêmes. Recommence.'); }
  const back = prev === 'enter' ? 'enter' : 'create';
  C.mode = 'check'; codeSub();
  let r;
  try {
    r = prev === 'enter' ? await rpc('author_check', {p_code: val}) : await rpc('author_setcode', {p_code: val, p_old: S.changeCode ? S.secret : null});
  } catch (e) {
    if (S.code !== C) return;
    C.mode = back; C.first = null;
    return codeFail(e && e.code === 'network' ? 'Pas de connexion. Vérifie Internet, puis réessaie.' : 'Le serveur ne répond pas pour l’instant. Réessaie dans un moment.');
  }
  if (S.code !== C) return;
  if (r && r.ok) {
    S.secret = val;
    if (S.changeCode) { S.changeCode = false; toast('Nouveau code enregistré.'); return go('reglages'); }
    return unlock(prev === 'confirm' ? 'Code enregistré. Bienvenue dans ton espace auteur.' : 'Mode auteur activé.');
  }
  const err = r && r.error;
  C.first = null;
  if (err === 'exists') { C.mode = 'enter'; return codeFail('Un code existe déjà pour cette bibliothèque. Entre-le.'); }
  if (err === 'locked') { C.mode = back; return codeFail('Trop d’essais. Réessaie dans ' + waitTxt(r.wait) + '.'); }
  if (err === 'bad') {
    if (S.changeCode) { S.changeCode = false; S.unlocked = false; S.secret = null; toast('Ton code a été changé ailleurs. Entre-le à nouveau.', 5200); return codePage(); }
    C.mode = 'enter';
    return codeFail(r.left > 0 ? 'Code incorrect. Encore ' + r.left + ' essai' + (r.left > 1 ? 's' : '') + ' avant une pause.' : 'Code incorrect.');
  }
  if (err === 'nocode') { C.mode = 'create'; return codeFail('Aucun code n’existe encore. Choisis-en un.'); }
  C.mode = back;
  codeFail('Une erreur est survenue. Réessaie.');
}
function codeFail(msg) {
  S.code.val = ''; codeSub();
  codeMsg(msg);
  const d = $('dots'); d.classList.remove('bad'); void d.offsetWidth; d.classList.add('bad');
}
function unlock(msg) {
  S.unlocked = true; S.changeCode = false;
  toast(msg || 'Mode auteur activé.');
  const r = S.resume; S.resume = '';
  go(r === 'reglages' || (r === 'modifier' && S.draft) ? r : defTab());
}
function relock(where, msg) {
  S.unlocked = false; S.secret = null; S.resume = where || '';
  toast(msg, 5600);
  go('code');
}

/* ---------- Édition ---------- */
function newDraft(kind) {
  const list = kind === 'livre' ? books() : texts();
  return {isNew: true, id: '', kind, title: '', body: '', signature: kind === 'texte' ? author() : '', description: '',
    cover: {src: '', alt: '', x: 50, y: 50, filter: 'none', at: 'bottom', bg: '#080605', title: ''}, pdf: null, pos: list.length, coverURL: '', files: {}};
}
function draftOf(it) {
  const list = it.kind === 'livre' ? books() : texts();
  const c = it.cover || {};
  return {isNew: false, id: it.id, kind: it.kind, title: it.title || '', body: it.body || '', signature: it.signature || '', description: it.description || '',
    cover: {src: c.src || '', alt: c.alt || '', x: num(c.x, 50), y: num(c.y, 50), filter: c.filter || 'none', at: c.at === 'top' ? 'top' : 'bottom', bg: safeColor(c.bg), title: c.title || ''},
    pdf: it.pdf ? {url: it.pdf.url || '', name: it.pdf.name || '', size: it.pdf.size || 0} : null, pos: Math.max(0, list.findIndex(x => x.id === it.id)), coverURL: '', files: {}};
}
const plainDraft = d => d ? Object.assign({}, d, {files: {}, coverURL: ''}) : null;
let dsT = 0;
function keepDraft() { clearTimeout(dsT); dsT = setTimeout(() => { if (S.draft) store.set('draft', plainDraft(S.draft)); }, 400); }
function dropDraft() { clearTimeout(dsT); store.set('draft', null); S.restore = null; }
function openEditor(d) { S.draft = d; go('modifier'); }
function leaveEditor() {
  const k = S.draft && S.draft.kind === 'livre' ? 'livres' : 'textes';
  dialog('Quitter sans enregistrer ?', 'Les changements faits ici seront perdus.', [
    {label: 'Quitter', cls: 'danger', fn: () => { S.draft = null; dropDraft(); go(k); }}, {label: 'Continuer à modifier', cls: 'ghost'}]);
}
function editorPage() {
  S.view = 'edit';
  const d = S.draft;
  const isText = d.kind === 'texte';
  const total = (isText ? texts() : books()).length + (d.isNew ? 1 : 0);
  const filt = ['none', 'warm', 'dark'].includes(d.cover.filter) ? d.cover.filter : 'custom';
  const segF = [['none', 'Naturelle'], ['warm', 'Chaude'], ['dark', 'Sombre']].map(([v, l]) => '<button type="button" data-act="filter" data-v="' + v + '" aria-pressed="' + (filt === v) + '">' + l + '</button>').join('') + (filt === 'custom' ? '<button type="button" data-act="filter" data-v="custom" aria-pressed="true">Actuelle</button>' : '');
  app.innerHTML = '<div class="ed"><div class="rbar"><button class="ib" data-act="edcancel" aria-label="Annuler">' + ICON.close + '</button><b>' + (d.isNew ? (isText ? 'Nouveau texte' : 'Nouveau livre') : 'Modifier') + '</b><button class="mini gold" data-act="edsave">Enregistrer</button></div>' +
    '<div class="edwrap"><div class="edcover"><div id="edprev"></div><div class="ctl">' +
    '<label class="filebtn">' + ICON.img + '<span>' + (d.cover.src || d.coverURL ? 'Changer l’image' : 'Choisir l’image') + '</span><input type="file" id="f-cover" accept="image/*"></label>' +
    '<p class="hint">Format conseillé : en hauteur, comme un livre (2:3).</p>' +
    '<span class="lbl">Titre sur la couverture</span><div class="seg"><button type="button" data-act="at" data-v="top" aria-pressed="' + (d.cover.at === 'top') + '">En haut</button><button type="button" data-act="at" data-v="bottom" aria-pressed="' + (d.cover.at !== 'top') + '">En bas</button></div>' +
    '</div></div>' +
    '<label class="fld"><span>Cadrage de l’image (haut ↔ bas)</span><input type="range" id="f-y" min="0" max="100" step="1"></label>' +
    '<label class="fld"><span>Cadrage de l’image (gauche ↔ droite)</span><input type="range" id="f-x" min="0" max="100" step="1"></label>' +
    '<div class="fld"><span>Ambiance de l’image</span><div class="seg" id="segf">' + segF + '</div></div>' +
    (isText ? '<div class="fld"><span>Texte déjà prêt en PDF ? (facultatif)</span><label class="filebtn">' + ICON.file + '<span>Importer un PDF</span><input type="file" id="f-import" accept="application/pdf,.pdf"></label><p class="hint">Le titre, le texte et la signature se remplissent tout seuls. Vérifie-les avant d’enregistrer.</p></div>' : '') +
    '<label class="fld"><span>Titre</span><input type="text" id="f-title" maxlength="120" autocomplete="off"></label>' +
    '<label class="fld"><span>Titre écrit sur la couverture (facultatif)</span><input type="text" id="f-ctitle" maxlength="120" autocomplete="off" placeholder="Vide : le titre ci-dessus"></label>' +
    (isText ?
      '<div class="fld"><span>Texte</span><div class="tools"><button type="button" class="mini" data-act="wrap" data-m="**">Mettre en or</button><button type="button" class="mini" data-act="wrap" data-m="_">Italique</button></div>' +
      '<textarea id="f-body" rows="16" aria-label="Texte"></textarea><p class="hint">Laisse une ligne vide entre deux paragraphes. Sélectionne une phrase puis touche « Mettre en or » : elle s’affichera en doré.</p></div>' +
      '<label class="fld"><span>Signature</span><input type="text" id="f-sig" maxlength="80" autocomplete="off"></label>'
      :
      '<div class="fld"><span>Le livre (PDF, 50 Mo au maximum)</span><label class="filebtn">' + ICON.file + '<span>' + (d.pdf ? 'Remplacer le PDF' : 'Choisir le PDF') + '</span><input type="file" id="f-pdf" accept="application/pdf,.pdf"></label><p class="pdfname" id="pdfname"></p></div>' +
      '<label class="fld"><span>Petit résumé (facultatif)</span><textarea id="f-desc" rows="4"></textarea></label>') +
    '<label class="fld"><span>Description de l’image, pour les lecteurs malvoyants (facultatif)</span><input type="text" id="f-alt" maxlength="200" autocomplete="off"></label>' +
    '<div class="fld"><span>Place dans la bibliothèque</span><div class="stepper"><button type="button" data-act="pos" data-d="-1" aria-label="Plus tôt">−</button><span id="posv"></span><button type="button" data-act="pos" data-d="1" aria-label="Plus tard">+</button></div></div>' +
    '<div class="edact">' + (isText ? '<button class="btn ghost" data-act="edpreview">Aperçu</button>' : '') + '<button class="btn" data-act="edsave">Enregistrer</button>' + (d.isNew ? '' : '<button class="btn danger" data-act="eddelete">Supprimer</button>') + '</div>' +
    '</div></div>';
  const val = (id, v) => { const e = $(id); if (e) e.value = v; };
  val('f-title', d.title); val('f-ctitle', d.cover.title); val('f-body', d.body); val('f-sig', d.signature); val('f-desc', d.description); val('f-alt', d.cover.alt);
  val('f-y', d.cover.y); val('f-x', d.cover.x);
  d.pos = Math.max(0, Math.min(d.pos, total - 1));
  $('posv').textContent = (d.pos + 1) + ' sur ' + total;
  pdfName(); edPreview();
  window.scrollTo(0, 0);
}
function edPreview() {
  const d = S.draft; const box = $('edprev'); if (!d || !box) return;
  box.innerHTML = coverHTML({title: d.title, kind: d.kind, cover: d.cover}, d.coverURL || '');
}
function pdfName() {
  const d = S.draft, e = $('pdfname'); if (!e) return;
  const f = d.files.pdf;
  e.textContent = f ? f.name + ' · ' + size(f.size) + ', sera envoyé à l’enregistrement' : d.pdf ? (d.pdf.name || 'PDF') + (d.pdf.size ? ' · ' + size(d.pdf.size) : '') : 'Aucun fichier choisi.';
}
const FIELD = {'f-title': ['title'], 'f-body': ['body'], 'f-sig': ['signature'], 'f-desc': ['description'], 'f-ctitle': ['cover', 'title'], 'f-alt': ['cover', 'alt'], 'f-y': ['cover', 'y'], 'f-x': ['cover', 'x']};
function edInput(e) {
  const f = FIELD[e.target.id]; if (!f || !S.draft) return;
  let v = e.target.value;
  if (e.target.type === 'range') v = Number(v);
  if (f.length === 1) S.draft[f[0]] = v; else S.draft[f[0]][f[1]] = v;
  if (['f-title', 'f-ctitle', 'f-y', 'f-x'].includes(e.target.id)) edPreview();
  keepDraft();
}
function edFile(e) {
  const d = S.draft; const file = e.target.files && e.target.files[0]; if (!d || !file) return;
  if (e.target.id === 'f-cover') {
    if (file.type && !/^image\//.test(file.type)) return toast('Choisis une image (JPEG ou PNG).');
    if (d.coverURL) URL.revokeObjectURL(d.coverURL);
    d.files.cover = file; d.coverURL = URL.createObjectURL(file);
    edPreview();
  } else if (e.target.id === 'f-import') {
    importPdf(file); e.target.value = '';
  } else if (e.target.id === 'f-pdf') {
    if (file.type && file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return toast('Choisis un fichier PDF.');
    if (file.size > MAXFILE) return toast('Ce PDF dépasse 50 Mo, il est trop lourd pour être envoyé.', 5200);
    d.files.pdf = file; pdfName();
  }
}
/* Importer un texte depuis un PDF : on lit les lignes, on retrouve les paragraphes, le titre et la signature. */
async function pdfToText(file) {
  await loadPdfJs();
  const doc = await window.pdfjsLib.getDocument({data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, standardFontDataUrl: PDFLIB + 'standard_fonts/'}).promise;
  const lines = [];
  for (let n = 1; n <= Math.min(doc.numPages, 60); n++) {
    const page = await doc.getPage(n);
    const tc = await page.getTextContent();
    let cur = null;
    for (const it of tc.items) {
      if (typeof it.str !== 'string') continue;
      const y = Math.round(it.transform[5]), h = Math.abs(it.transform[3]) || 10;
      if (!cur || Math.abs(cur.y - y) > h * 0.5) { if (cur) lines.push(cur); cur = {y, h, t: '', page: n}; }
      cur.t += it.str;
      if (it.hasEOL) { lines.push(cur); cur = null; }
    }
    if (cur) lines.push(cur);
  }
  doc.destroy();
  const L = lines.map(l => Object.assign(l, {t: l.t.replace(/\s+/g, ' ').trim()})).filter(l => l.t);
  if (!L.length) return null;
  const gaps = [];
  for (let i = 1; i < L.length; i++) if (L[i].page === L[i - 1].page) gaps.push(L[i - 1].y - L[i].y);
  const sorted = gaps.filter(g => g > 0).sort((a, b) => a - b);
  const normal = sorted.length ? sorted[Math.floor(sorted.length * 0.3)] : 14;
  const maxLen = Math.max(...L.map(l => l.t.length));
  const paras = []; let p = [];
  L.forEach((l, i) => {
    const gap = i ? (l.page === L[i - 1].page ? L[i - 1].y - l.y : normal * 2) : 0;
    if (i && gap > normal * 1.45) { paras.push(p); p = []; }
    p.push(l.t);
  });
  if (p.length) paras.push(p);
  const join = ls => ls.reduce((acc, t, i) => {
    if (!i) return t;
    const prev = ls[i - 1];
    if (/[-‐]$/.test(prev) && /^[a-zà-ÿ]/.test(t)) return acc.replace(/[-‐]$/, '') + t;
    const wrapped = prev.length > maxLen * 0.8 && !/[.!?…:»"]$/.test(prev);
    return acc + (wrapped ? ' ' : '\n') + t;
  }, '');
  let blocks = paras.map(join).filter(Boolean);
  let title = '', sig = '';
  if (blocks.length > 1 && blocks[0].length <= 120 && !blocks[0].includes('\n')) title = blocks.shift();
  else if (blocks.length && blocks[0].split('\n')[0].length <= 90) { const f = blocks[0].split('\n'); title = f.shift(); blocks[0] = f.join('\n'); blocks = blocks.filter(Boolean); }
  if (blocks.length) {
    const last = blocks[blocks.length - 1].split('\n'), tail = last[last.length - 1];
    if (tail.length <= 60 && /bodard|chocho|franklin/i.test(tail)) { sig = tail.replace(/^\s*(by|par)\s+/i, '').replace(/\(\s*/g, '(').replace(/\s*\)/g, ')').trim(); last.pop(); blocks[blocks.length - 1] = last.join('\n'); blocks = blocks.filter(Boolean); }
  }
  title = title.replace(/[.\s]+$/, '');
  if (title && title === title.toUpperCase() && /[A-ZÀ-Ý]/.test(title)) title = title.charAt(0) + title.slice(1).toLowerCase();
  return {title, body: blocks.join('\n\n'), sig};
}
async function importPdf(file) {
  const d = S.draft; if (!d) return;
  if (file.type && file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return toast('Choisis un fichier PDF.');
  busy('Lecture du PDF…');
  let r = null;
  try { r = await pdfToText(file); } catch (e) { r = null; }
  unbusy();
  if (!r || !r.body.trim()) return toast('Je n’ai pas trouvé de texte dans ce PDF. C’est peut-être une photo ou un scan.', 5600);
  const apply = () => {
    if (r.title) d.title = r.title;
    d.body = r.body;
    if (r.sig) d.signature = r.sig;
    const set = (id, v) => { const el = $(id); if (el) el.value = v; };
    set('f-title', d.title); set('f-body', d.body); set('f-sig', d.signature);
    edPreview(); keepDraft();
    toast('Texte importé. Vérifie le titre et les paragraphes avant d’enregistrer.', 5200);
  };
  if (d.body.trim()) dialog('Remplacer le texte ?', 'Le texte déjà écrit ici sera remplacé par celui du PDF.', [{label: 'Remplacer', fn: apply}, {label: 'Annuler', cls: 'ghost'}]);
  else apply();
}
function wrapSel(m) {
  const t = $('f-body'); if (!t) return;
  const a = t.selectionStart, b = t.selectionEnd;
  if (a === b) return toast('Sélectionne d’abord la phrase à mettre en valeur.');
  let s = t.value.slice(a, b);
  const lead = s.match(/^\s*/)[0], trail = s.match(/\s*$/)[0];
  s = s.trim();
  const rep = s.startsWith(m) && s.endsWith(m) && s.length > m.length * 2 ? s.slice(m.length, -m.length) : m + s + m;
  t.setRangeText(lead + rep + trail, a, b, 'select');
  S.draft.body = t.value;
  keepDraft();
  t.focus();
}

/* ---------- Envoi des fichiers ---------- */
const OKIMG = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
async function shrink(file) {
  let url = '';
  const img = new Image();
  try { url = URL.createObjectURL(file); img.src = url; await img.decode(); }
  catch (e) { if (url) URL.revokeObjectURL(url); if (OKIMG.includes(file.type)) return file; throw {code: 'format'}; }
  try {
    const w = img.naturalWidth, h = img.naturalHeight, max = 1400;
    if (OKIMG.includes(file.type) && Math.max(w, h) <= max && file.size < 1.5 * 1048576) return file;
    const k = Math.min(1, max / Math.max(w, h));
    const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
    const ctx = cv.getContext('2d'); ctx.fillStyle = '#080605'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(img, 0, 0, cv.width, cv.height);
    const b = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.86));
    if (b) return b;
    if (OKIMG.includes(file.type)) return file;
    throw {code: 'format'};
  } finally { URL.revokeObjectURL(url); }
}
function putFile(url, file, type, onProg) {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('Content-Type', type);
    x.setRequestHeader('Cache-Control', 'max-age=31536000');
    x.setRequestHeader('x-upsert', 'false');
    x.setRequestHeader('apikey', SB_KEY);
    x.timeout = 20 * 60 * 1000;
    if (x.upload && onProg) x.upload.onprogress = e => { if (e.lengthComputable && e.total) onProg(e.loaded / e.total); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? res() : rej({code: x.status === 413 ? 'too_big' : 'upload', status: x.status}));
    x.onerror = () => rej({code: 'network'});
    x.ontimeout = () => rej({code: 'network'});
    x.send(file);
  });
}
async function uploadFile(file, kind, label) {
  const type = kind === 'pdf' ? 'application/pdf' : (OKIMG.includes(file.type) ? file.type : 'image/jpeg');
  if (file.size > MAXFILE) throw {code: 'too_big'};
  busy(label);
  const t = await sbFetch('/functions/v1/auteur', {method: 'POST', body: {code: S.secret, type}, timeout: 30000});
  if (!t || !t.ok || !media(t.publicUrl) || typeof t.uploadUrl !== 'string' || t.uploadUrl.indexOf(SB_URL + '/storage/v1/') !== 0) throw {code: 'server'};
  await putFile(t.uploadUrl, file, type, p => busy(label + ' ' + Math.min(100, Math.round(p * 100)) + ' %'));
  return t.publicUrl;
}
function uploadError(e, where) {
  const c = e && e.code;
  unbusy();
  if (c === 'format') return toast('Ce format d’image n’est pas pris en charge. Choisis une photo JPEG ou PNG.', 5200);
  if (c === 'bad' || c === 'nocode') return relock(where, 'Ton code t’est redemandé. Tes modifications sont gardées.');
  if (c === 'locked') return toast('Trop d’essais de code. Réessaie dans ' + waitTxt(e.wait) + '.', 5200);
  if (c === 'too_big') return toast('Ce fichier est trop lourd : 50 Mo au maximum.', 5200);
  if (c === 'network') return toast('Pas de connexion : le fichier n’a pas été envoyé. Vérifie Internet, puis réessaie.', 5200);
  toast('L’envoi du fichier a échoué. Réessaie dans un moment.', 5200);
}

/* ---------- Enregistrement en ligne ---------- */
let saving = false;
async function saveLib(mutate, okMsg, after, where, done) {
  if (saving) return false;
  if (!S.unlocked || !S.secret) { relock(where, 'Entre ton code pour enregistrer.'); return false; }
  saving = true;
  busy('Enregistrement…');
  try {
    for (let attempt = 0; ; attempt++) {
      const next = normalize(JSON.parse(JSON.stringify(lib)));
      mutate(next);
      next.updated = Date.now();
      const r = await rpc('author_save', {p_code: S.secret, p_data: next, p_base: S.base});
      if (r && r.ok) {
        lib = next; S.base = r.updated_at; useCacheOrFetched = true;
        store.set('lib', {data: lib, at: S.base});
        saving = false; unbusy();
        if (done) done();
        toast(okMsg);
        go(after || defTab());
        pruneBooks();
        return true;
      }
      const c = r && r.error;
      if (c === 'conflict' && attempt < 2) {
        // Une autre version a été enregistrée entre-temps : on la récupère et on y applique la modification.
        busy('Mise à jour de la bibliothèque…');
        const row = await fetchRow();
        if (row) { lib = normalize(row.data); S.base = row.updated_at; store.set('lib', {data: lib, at: S.base}); }
        else S.base = null;
        continue;
      }
      throw {code: c || 'server', wait: r && r.wait};
    }
  } catch (e) {
    saving = false; unbusy();
    const c = e && e.code;
    if (c === 'bad' || c === 'nocode') { relock(where, 'Ton code t’est redemandé. Tes modifications sont gardées.'); return false; }
    if (c === 'locked') toast('Trop d’essais de code. Réessaie dans ' + waitTxt(e.wait) + '.', 5200);
    else if (c === 'invalid') toast('La bibliothèque est devenue trop lourde pour être enregistrée.', 5200);
    else if (c === 'conflict') toast('La bibliothèque a changé pendant l’enregistrement. Réessaie.', 5200);
    else if (c === 'network') toast('Pas de connexion : rien n’a été enregistré. Vérifie Internet, puis réessaie.', 5200);
    else toast('Le serveur ne répond pas pour l’instant : rien n’a été enregistré. Réessaie dans un moment.', 5600);
    return false;
  }
}
function draftToItem(d, id) {
  const it = {id, kind: d.kind, title: d.title.trim(), cover: {src: d.cover.src || '', alt: d.cover.alt.trim(), x: num(d.cover.x, 50), y: num(d.cover.y, 50), filter: d.cover.filter || 'none', at: d.cover.at === 'top' ? 'top' : 'bottom', bg: safeColor(d.cover.bg), title: (d.cover.title || '').trim()}};
  if (d.kind === 'texte') { it.body = d.body.replace(/\r/g, '').trim(); it.signature = d.signature.trim(); }
  else { it.description = d.description.trim(); it.pdf = d.pdf; }
  const old = findItem(id); it.added = old && old.added ? old.added : Date.now();
  return it;
}
async function saveDraft() {
  const d = S.draft; if (!d || saving) return;
  if (!d.title.trim()) { toast('Donne un titre.'); const f = $('f-title'); if (f) f.focus(); return; }
  if (d.kind === 'texte' && !d.body.trim()) { toast('Le texte est vide.'); return; }
  if (d.kind === 'livre' && !d.pdf && !d.files.pdf) { toast('Choisis le fichier PDF du livre.'); return; }
  if (!S.unlocked || !S.secret) return relock('modifier', 'Entre ton code pour enregistrer.');
  try {
    if (d.files.cover) {
      busy('Préparation de l’image…');
      const f = await shrink(d.files.cover);
      d.cover.src = await uploadFile(f, 'image', 'Envoi de l’image…');
      d.files.cover = null;
      if (d.coverURL) { URL.revokeObjectURL(d.coverURL); d.coverURL = ''; }
      keepDraft();
    }
    if (d.files.pdf) {
      const f = d.files.pdf;
      const url = await uploadFile(f, 'pdf', 'Envoi du PDF…');
      d.pdf = {url, name: f.name, size: f.size}; d.files.pdf = null; pdfName(); keepDraft();
    }
  } catch (e) { return uploadError(e, 'modifier'); }
  const id = d.isNew ? (() => { const base = slugify(d.title); let v = base, n = 2; while (findItem(v)) v = base + '-' + n++; return v; })() : d.id;
  const item = draftToItem(d, id);
  const kind = d.kind, pos = d.pos;
  saveLib(n => {
    const others = n.items.filter(i => i.id !== id);
    const same = others.filter(i => i.kind === kind).sort(byOrder);
    same.splice(Math.min(pos, same.length), 0, item);
    same.forEach((i, k) => { i.order = (k + 1) * 10; });
    n.items = others.filter(i => i.kind !== kind).concat(same);
  }, d.isNew ? 'Ajouté à la bibliothèque.' : 'Modification enregistrée.', kind === 'livre' ? 'livres' : 'textes', 'modifier', () => { S.draft = null; dropDraft(); });
}
function deleteDraft() {
  const d = S.draft; if (!d || d.isNew) return;
  dialog('Supprimer « ' + d.title + ' » ?', 'Il disparaîtra de la bibliothèque pour tous les lecteurs. Cette action est définitive.', [
    {label: 'Supprimer définitivement', cls: 'danger', fn: () => saveLib(n => { n.items = n.items.filter(i => i.id !== d.id); }, 'Supprimé.', d.kind === 'livre' ? 'livres' : 'textes', 'modifier', () => { S.draft = null; dropDraft(); })},
    {label: 'Annuler', cls: 'ghost'}
  ]);
}

/* ---------- Réglages ---------- */
function settingsPage() {
  S.view = 'settings';
  S.changeCode = false;
  const st = lib.settings;
  S.set = S.set || {bio: st.bio || '', city: st.city || '', instagram: st.instagram || '', shareLink: st.shareLink || '', authorPhoto: st.authorPhoto || '', splashPhoto: st.splashPhoto || '', files: {}};
  app.innerHTML = '<div class="ed"><div class="rbar"><a class="ib" href="#auteur" data-act="setcancel" aria-label="Fermer">' + ICON.close + '</a><b>Réglages</b><button class="mini gold" data-act="setsave">Enregistrer</button></div><div class="edwrap">' +
    '<div class="share"><p>Pour donner l’application à quelqu’un, envoie-lui le fichier de l’application, ou le lien où tu l’as déposé (Google Drive par exemple). Ce que tu ajoutes ici apparaît chez tous les lecteurs.</p><button class="btn ghost" data-act="share">' + ICON.share + 'Partager l’application</button></div>' +
    '<label class="fld"><span>Présentation (page L’auteur)</span><textarea id="s-bio" rows="5"></textarea></label>' +
    '<label class="fld"><span>Ville</span><input type="text" id="s-city" maxlength="80" autocomplete="off"></label>' +
    '<label class="fld"><span>Instagram (sans le @)</span><input type="text" id="s-insta" maxlength="30" autocomplete="off" autocapitalize="none"></label>' +
    '<label class="fld"><span>Lien pour télécharger l’application, envoyé avec « Partager » (facultatif)</span><input type="text" id="s-link" maxlength="300" autocomplete="off" autocapitalize="none" placeholder="https://drive.google.com/…"></label>' +
    '<div class="fld"><span>Photo de la page L’auteur</span><label class="filebtn">' + ICON.img + '<span>Changer la photo</span><input type="file" id="s-aphoto" accept="image/*"></label><p class="pdfname" id="s-aname"></p></div>' +
    '<div class="fld"><span>Photo de l’écran d’ouverture</span><label class="filebtn">' + ICON.img + '<span>Changer la photo</span><input type="file" id="s-sphoto" accept="image/*"></label><p class="pdfname" id="s-sname"></p></div>' +
    '<div class="fld"><span>Code de l’espace auteur</span><button class="btn ghost" data-act="newcode">' + ICON.lock + 'Changer le code</button></div>' +
    '<div class="edact"><button class="btn" data-act="setsave">Enregistrer les réglages</button></div>' +
    '<p class="hint" style="text-align:center;margin-top:18px">' + APP_NAME + ' · version ' + APP_VERSION + '</p></div></div>';
  $('s-bio').value = S.set.bio; $('s-city').value = S.set.city; $('s-insta').value = S.set.instagram; $('s-link').value = S.set.shareLink;
  setNames();
  window.scrollTo(0, 0);
}
function setNames() {
  const f = S.set.files;
  $('s-aname').textContent = f.authorPhoto ? (f.authorPhoto.name || 'Photo') + ', sera envoyée à l’enregistrement' : '';
  $('s-sname').textContent = f.splashPhoto ? (f.splashPhoto.name || 'Photo') + ', sera envoyée à l’enregistrement' : '';
}
const SFIELD = {'s-bio': 'bio', 's-city': 'city', 's-insta': 'instagram', 's-link': 'shareLink'};
async function saveSettings() {
  const s = S.set; if (!s || saving) return;
  s.instagram = s.instagram.trim().replace(/^@/, '');
  if (s.instagram && !/^[A-Za-z0-9._]{1,30}$/.test(s.instagram)) return toast('Le nom Instagram ne peut contenir que des lettres, des chiffres, des points et des tirets bas.', 5200);
  s.shareLink = s.shareLink.trim();
  if (s.shareLink && !/^https:\/\/\S+$/.test(s.shareLink)) return toast('Le lien doit commencer par https://', 4200);
  if (!S.unlocked || !S.secret) return relock('reglages', 'Entre ton code pour enregistrer.');
  try {
    for (const k of ['authorPhoto', 'splashPhoto']) {
      if (s.files[k]) {
        busy('Préparation de la photo…');
        const f = await shrink(s.files[k]);
        s[k] = await uploadFile(f, 'image', 'Envoi de la photo…');
        s.files[k] = null;
      }
    }
  } catch (e) { return uploadError(e, 'reglages'); }
  const next = {bio: s.bio.trim(), city: s.city.trim(), instagram: s.instagram, shareLink: s.shareLink, authorPhoto: s.authorPhoto, splashPhoto: s.splashPhoto};
  saveLib(n => { Object.assign(n.settings, next); }, 'Réglages enregistrés.', 'auteur', 'reglages', () => { S.set = null; });
}

/* ---------- Événements ---------- */
app.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act;
  if (a === 'enter') { sess.set('seen', 1); return; }
  if (a === 'nolast') { e.preventDefault(); toast('Ouvre d’abord un livre ou un texte.'); return; }
  if (a === 'fs') { const r = $('reader'); const v = Math.min(28, Math.max(16, store.get('rs', 20) + Number(el.dataset.d))); store.set('rs', v); if (r) r.style.setProperty('--rs', v + 'px'); progress(); return; }
  if (a === 'paper') { const p = !store.get('paper', false); store.set('paper', p); const r = $('reader'); if (r) r.classList.toggle('paper', p); el.innerHTML = p ? ICON.moon : ICON.sun; el.setAttribute('aria-label', p ? 'Fond de nuit' : 'Fond papier'); return; }
  if (a === 'pdfnight') { const p = !store.get('pdfnight', false); store.set('pdfnight', p); const v = $('pdfv'); if (v) v.classList.toggle('night', p); el.innerHTML = p ? ICON.sun : ICON.moon; el.setAttribute('aria-label', p ? 'Pages claires' : 'Pages de nuit'); return; }
  if (a === 'share') return shareApp();
  if (a === 'key') return codeKey(el.dataset.k);
  if (a === 'coderetry') return codeStatus();
  if (a === 'lock') { S.unlocked = false; S.secret = null; toast('Mode auteur fermé.'); return home(); }
  if (a === 'add') {
    return dialog('Ajouter', 'Que veux-tu ajouter à la bibliothèque ?', [
      {label: 'Un texte', fn: () => openEditor(newDraft('texte'))},
      {label: 'Un livre (PDF)', cls: 'ghost', fn: () => openEditor(newDraft('livre'))},
      {label: 'Annuler', cls: 'ghost'}]);
  }
  if (a === 'new') return openEditor(newDraft(el.dataset.kind));
  if (a === 'edit') { e.preventDefault(); const it = findItem(el.dataset.id); if (it) openEditor(draftOf(it)); return; }
  if (a === 'restore') { const r = S.restore; S.restore = null; if (!r) return home(); r.files = {}; r.coverURL = ''; S.draft = r; return go('modifier'); }
  if (a === 'norestore') { dropDraft(); return home(); }
  if (a === 'at') { S.draft.cover.at = el.dataset.v; el.parentNode.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === el))); keepDraft(); return edPreview(); }
  if (a === 'filter') { if (el.dataset.v !== 'custom') S.draft.cover.filter = el.dataset.v; el.parentNode.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === el))); keepDraft(); return edPreview(); }
  if (a === 'wrap') return wrapSel(el.dataset.m);
  if (a === 'pos') {
    const d = S.draft; const total = (d.kind === 'livre' ? books() : texts()).length + (d.isNew ? 1 : 0);
    d.pos = Math.min(total - 1, Math.max(0, d.pos + Number(el.dataset.d)));
    $('posv').textContent = (d.pos + 1) + ' sur ' + total; keepDraft(); return;
  }
  if (a === 'edpreview') { const d = S.draft; return readText({id: d.id || 'apercu', kind: 'texte', title: d.title, body: d.body, signature: d.signature, cover: d.cover}, true); }
  if (a === 'edback') return editorPage();
  if (a === 'edsave') return saveDraft();
  if (a === 'eddelete') return deleteDraft();
  if (a === 'edcancel') return leaveEditor();
  if (a === 'setcancel') { S.set = null; return; }
  if (a === 'setsave') return saveSettings();
  if (a === 'newcode') { S.changeCode = true; return go('code'); }
});
app.addEventListener('input', e => {
  if (S.view === 'edit') return edInput(e);
  if (S.view === 'settings' && S.set && SFIELD[e.target.id]) S.set[SFIELD[e.target.id]] = e.target.value;
});
app.addEventListener('change', e => {
  if (e.target.type !== 'file') return;
  if (S.view === 'edit') return edFile(e);
  if (S.view === 'settings' && S.set) {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    if (f.type && !/^image\//.test(f.type)) return toast('Choisis une image (JPEG ou PNG).');
    S.set.files[e.target.id === 's-aphoto' ? 'authorPhoto' : 'splashPhoto'] = f; setNames();
  }
});
document.addEventListener('keydown', e => {
  if (S.view !== 'code' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^[0-9]$/.test(e.key)) { e.preventDefault(); codeKey(e.key); } else if (e.key === 'Backspace') { e.preventDefault(); codeKey('del'); }
});
window.addEventListener('hashchange', route);
let scT = 0;
window.addEventListener('scroll', () => {
  if (scT) return;
  scT = requestAnimationFrame(() => { scT = 0; if (S.view === 'text' || S.view === 'preview') progress(); else if (S.view === 'book') pageInfo(); });
}, {passive: true});
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastFetch > 60000) refresh(false); });

/* Tirer vers le bas pour actualiser */
let ptrY = null, ptrD = 0;
window.addEventListener('touchstart', e => { if (S.view !== 'home' || window.scrollY > 0 || e.touches.length > 1) { ptrY = null; return; } ptrY = e.touches[0].clientY; ptrD = 0; }, {passive: true});
window.addEventListener('touchmove', e => {
  if (ptrY == null) return;
  ptrD = e.touches[0].clientY - ptrY;
  const el = $('ptr'); if (!el) return;
  if (ptrD > 0) { el.style.height = Math.min(64, ptrD * 0.45) + 'px'; el.classList.toggle('ready', ptrD > 120); el.firstChild.textContent = ptrD > 120 ? 'Relâche pour actualiser' : 'Tirer pour actualiser'; }
}, {passive: true});
window.addEventListener('touchend', () => {
  if (ptrY == null) return;
  const el = $('ptr');
  if (el) {
    if (ptrD > 120) {
      el.firstChild.textContent = 'Actualisation…';
      refresh(true).then(() => { const p = $('ptr'); if (p) { p.style.height = '0'; p.classList.remove('ready'); } });
    } else el.style.height = '0';
  }
  ptrY = null;
});

/* ---------- Démarrage ---------- */
(function start() {
  const r = store.get('draft', null);
  S.restore = r && (r.kind === 'texte' || r.kind === 'livre') && r.cover ? r : null;
  if (location.hash) sess.set('seen', 1);
  route();
  refresh(false);
})();
}
