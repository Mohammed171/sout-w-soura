/* أرشيف صوت وصورة · Sout w Soura archive
   A static archive that lives entirely in the browser.
   No build step, no server, no dependencies. */

import { haystack, match } from './normalize.js';
import { openDB, getAll, getOne, put, del, uid, clearStore } from './db.js';
import { t, tx, setLang, getLang, MONTHS_AR, MONTHS_EN } from './i18n.js';
import { renderPack, renderRoomPack } from './print.js';

/* --------------------------------------------------------------- state */

const state = {
  series: null,
  people: [],
  editions: [],
  songs: [],
  works: [],
  rooms: [],
  photos: [],
  urls: new Map(),
  index: [],
  query: '',
};

const AR_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const isAr = () => getLang() === 'ar';
const num = (n) => {
  const s = String(n);
  return isAr() ? s.replace(/\d/g, (d) => AR_DIGITS[+d]) : s;
};

/* --------------------------------------------------------------- utils */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function fmtDate(d) {
  if (!d || !d.y) return '';
  const parts = [];
  if (d.d) parts.push(num(d.d));
  if (d.m) parts.push(isAr() ? MONTHS_AR[d.m - 1] : MONTHS_EN[d.m - 1]);
  parts.push(num(d.y));
  return parts.join(' ');
}

function isoDate(d) {
  if (!d || !d.y) return '';
  const mm = d.m ? String(d.m).padStart(2, '0') : '';
  const dd = d.d ? String(d.d).padStart(2, '0') : '';
  return [d.y, mm, dd].filter(Boolean).join('-');
}

const personById = (id) => state.people.find((p) => p.id === id) || null;
const editionById = (id) => state.editions.find((e) => e.id === id) || null;
const photoById = (id) => state.photos.find((p) => p.id === id) || null;
const workById = (id) => state.works.find((w) => w.id === id) || null;
const roomById = (id) => state.rooms.find((r) => r.id === id) || null;
function workTitle(w) { return w ? (isAr() ? (w.titleAr || w.titleEn) : (w.titleEn || w.titleAr)) : ''; }
function roomTitle(r) { return r ? (isAr() ? (r.titleAr || r.titleEn) : (r.titleEn || r.titleAr)) : ''; }
function roomText(r) { return r ? (isAr() ? (r.textAr || r.textEn) : (r.textEn || r.textAr)) : ''; }
function roomWorks(r) { return (r && r.workIds ? r.workIds : []).map(workById).filter(Boolean); }

function personName(p) {
  if (!p) return '';
  return isAr() ? (p.nameAr || p.nameEn) : (p.nameEn || p.nameAr);
}
function personNameOther(p) {
  if (!p) return '';
  return isAr() ? (p.nameEn || '') : (p.nameAr || '');
}
function editionTitle(e) {
  if (!e) return '';
  return isAr() ? (e.titleAr || e.titleEn) : (e.titleEn || e.titleAr);
}
function editionSub(e) {
  if (!e) return '';
  return isAr() ? (e.subtitleAr || '') : (e.subtitleEn || '');
}

function photoURL(id, thumb = false) {
  const key = thumb ? `t:${id}` : `f:${id}`;
  if (state.urls.has(key)) return state.urls.get(key);
  const p = photoById(id);
  if (!p) return '';
  if (p.src) {
    const url = U(thumb && p.thumb ? p.thumb : p.src);
    state.urls.set(key, url);
    return url;
  }
  const blob = (thumb && p.thumb) ? p.thumb : p.blob;
  if (!blob) return '';
  const url = URL.createObjectURL(blob);
  state.urls.set(key, url);
  return url;
}

function photoCard(p) {
  const cap = isAr() ? (p.captionAr || p.captionEn) : (p.captionEn || p.captionAr);
  const alt = p.altAr || cap || '';
  return `<figure class="photo">
    <img src="${photoURL(p.id, true)}" alt="${esc(alt)}" data-act="zoom-photo" data-id="${p.id}" loading="lazy" />
    <button class="del" data-act="del-photo" data-id="${p.id}" aria-label="${t('del')}">✕</button>
    ${cap ? `<figcaption class="cap">${esc(cap)}</figcaption>` : ''}
  </figure>`;
}

function forgetPhotoURLs(id) {
  for (const key of [`t:${id}`, `f:${id}`]) {
    if (state.urls.has(key)) {
      URL.revokeObjectURL(state.urls.get(key));
      state.urls.delete(key);
    }
  }
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 2400);
}

function tagPerson(id, extraClass = '') {
  const p = personById(id);
  if (!p) return '';
  const other = personNameOther(p);
  return `<a class="tag ${extraClass}" href="#/person/${p.id}" title="${esc(other)}">${esc(personName(p))}</a>`;
}

/* --------------------------------------------------------------- boot */

/* --------------------------------------------------------------- boot */

/* The archive itself lives in data/archive.json in this repo. That file is the
   one source of truth: it is fetched on every load, and when its bytes differ
   from the copy this browser last saw, the browser's copy is replaced. So
   editing the file on github.com and committing it is enough - no server, no
   account, no token. */
const DATA_URL = 'data/archive.json';

function fingerprint(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${h.toString(16)}-${text.length}`;
}

async function hasLocalArchive() {
  const mark = await getOne('meta', 'dataHash');
  return !!(mark && mark.v);
}

/* Edits made in the page are drafts until they are exported and committed.
   Before the file replaces them, a copy is kept here, so nothing typed in the
   browser disappears without a way back to it. */
async function stashDraft() {
  const dirty = await getOne('meta', 'dirty');
  if (!dirty || !dirty.v) return;
  await put('meta', {
    k: 'draft', at: new Date().toISOString(),
    series: state.series, people: state.people, editions: state.editions,
    songs: state.songs, works: state.works, rooms: state.rooms, photos: state.photos,
  });
}

async function applyArchive(data, mark) {
  for (const url of state.urls.values()) if (String(url).startsWith('blob:')) URL.revokeObjectURL(url);
  state.urls.clear();
  for (const store of ['people', 'editions', 'songs', 'works', 'rooms', 'photos']) await clearStore(store);
  if (data.series) await put('meta', data.series);
  for (const p of data.people || []) await put('people', p);
  for (const e of data.editions || []) await put('editions', e);
  for (const so of data.songs || []) await put('songs', so);
  for (const w of data.works || []) await put('works', w);
  for (const r of data.rooms || []) await put('rooms', r);
  for (const ph of data.photos || []) await put('photos', ph);
  await put('meta', { k: 'dataHash', v: mark, at: new Date().toISOString() });
  await put('meta', { k: 'dirty', v: 0 });
}

async function loadArchive() {
  let text = null;
  try {
    /* A unique query string per load: neither this browser nor GitHub's CDN can
       answer from a copy older than the last commit. */
    const res = await fetch(`${U(DATA_URL)}?v=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) text = await res.text();
  } catch (e) { /* no network; this browser may still hold the archive */ }
  if (text) {
    let data = null;
    try { data = JSON.parse(text); } catch (e) { data = null; }
    if (data && data.app === 'sout-w-soura-archive') {
      const mark = fingerprint(text);
      const stored = await getOne('meta', 'dataHash');
      if (stored && stored.v === mark) return;   // same file: keep the local copy
      if (stored) { await loadAll(); await stashDraft(); }
      await applyArchive(data, mark);
      return;
    }
  }
  if (await hasLocalArchive()) return;           // offline, but it is here
  throw new Error(isAr() ? 'تعذّر تحميل بيانات الأرشيف.' : 'The archive data could not be loaded.');
}

async function loadAll() {
  state.draft = (await getOne('meta', 'draft')) || null;
  const [series, people, editions, songs, works, rooms, photos] = await Promise.all([
    getOne('meta', 'series'), getAll('people'), getAll('editions'),
    getAll('songs'), getAll('works'), getAll('rooms'), getAll('photos'),
  ]);
  state.series = series || SEED.series;
  state.people = people.sort((a, b) => (a.nameAr || a.nameEn).localeCompare(b.nameAr || b.nameEn, 'ar'));
  const dateKey = (x) => (x.date && x.date.y ? x.date.y * 10000 + (x.date.m || 0) * 100 + (x.date.d || 0) : 0);
  state.editions = editions.sort((a, b) => {
    const ua = a.status === 'upcoming' ? 1 : 0;
    const ub = b.status === 'upcoming' ? 1 : 0;
    if (ua !== ub) return ua - ub;
    const da = dateKey(a);
    const db = dateKey(b);
    if (da !== db) return da - db;
    return (a.order || 0) - (b.order || 0);
  });
  state.songs = songs;
  // a predictable order for the painting pickers and the loose list; inside a
  // room the order is the one he set, and that lives in the room itself
  state.works = works.sort((a, b) => String(a.titleAr || a.titleEn || '').localeCompare(String(b.titleAr || b.titleEn || ''), 'ar'));
  state.rooms = rooms.sort((a, b) => (a.order || 0) - (b.order || 0));
  state.photos = photos.sort((a, b) => ((a.order || 999) - (b.order || 999)) || String(a.id).localeCompare(String(b.id)));
  buildIndex();
}

function buildIndex() {
  const items = [];
  const add = (item, values) => items.push({ ...item, hay: haystack(values) });

  for (const e of state.editions) {
    const ppl = [...(e.honouredIds || []), ...(e.circleIds || []), ...(e.bandLeaderIds || []), ...(e.speakerIds || [])]
      .map((id) => personById(id)).filter(Boolean).flatMap((p) => [p.nameAr, p.nameEn, ...(p.altAr || []), ...(p.altEn || [])]);
    add({ type: 'edition', id: e.id, route: `#/edition/${e.id}`, titleAr: e.titleAr, titleEn: e.titleEn, subAr: e.subtitleAr, subEn: e.subtitleEn },
      [e.titleAr, e.titleEn, e.subtitleAr, e.subtitleEn, e.venueAr, e.venueEn, e.cityAr, e.cityEn, e.bandAr, e.bandEn,
        e.speakersNoteAr, e.speakersNoteEn, e.paintingsNoteAr, e.paintingsNoteEn, ...ppl]);
  }
  for (const p of state.people) {
    add({ type: 'person', id: p.id, route: `#/person/${p.id}`, titleAr: p.nameAr, titleEn: p.nameEn, subAr: '', subEn: '' },
      [p.nameAr, p.nameEn, ...(p.altAr || []), ...(p.altEn || []), p.noteAr, p.noteEn]);
  }
  for (const s of state.songs) {
    const ed = editionById(s.editionId);
    const ppl = [s.performerId, s.composerId, s.lyricistId].map((id) => personById(id)).filter(Boolean)
      .flatMap((p) => [p.nameAr, p.nameEn]);
    add({ type: 'song', id: s.id, route: `#/edition/${s.editionId}`, titleAr: s.titleAr, titleEn: s.titleEn, subAr: ed ? editionTitle(ed) : '', subEn: ed ? (ed.titleEn || '') : '' },
      [s.titleAr, s.titleEn, s.arrangementAr, s.arrangementEn, s.year, ...ppl, ed ? ed.titleAr : '', ed ? ed.titleEn : '']);
  }
  for (const r of state.rooms) {
    const works = roomWorks(r);
    add({ type: 'room', id: r.id, route: `#/room/${r.id}`, titleAr: r.titleAr, titleEn: r.titleEn, subAr: `${works.length}`, subEn: `${works.length}` },
      [r.titleAr, r.titleEn, r.textAr, r.textEn, ...works.flatMap((w) => [w.titleAr, w.titleEn, w.mediumAr])]);
  }
  for (const w of state.works) {
    const ed = w.editionId ? editionById(w.editionId) : null;
    const rooms = (w.roomIds || []).map(roomById).filter(Boolean);
    const sub = ed ? editionTitle(ed) : (rooms.length ? roomTitle(rooms[0]) : '');
    add({ type: 'work', id: w.id, route: `#/work/${w.id}`, titleAr: w.titleAr, titleEn: w.titleEn, subAr: sub, subEn: ed ? (ed.titleEn || '') : (rooms.length ? (rooms[0].titleEn || '') : '') },
      [w.titleAr, w.titleEn, w.mediumAr, w.mediumEn, w.noteAr,
        ed ? ed.titleAr : '', ed ? ed.titleEn : '',
        ...rooms.flatMap((r) => [r.titleAr, r.titleEn])]);
  }
  state.index = items;
}

function searchIndex(q) {
  const out = { edition: [], room: [], person: [], song: [], work: [] };
  if (!q.trim()) return out;
  for (const item of state.index) {
    if (match(item.hay, q)) out[item.type].push(item);
  }
  return out;
}

/* --------------------------------------------------------------- shell */

function renderContact() {
  const foot = $('#footContact');
  if (!foot) return;
  const c = state.series && state.series.contact;
  foot.textContent = c ? `${t('contactLine')}: ${c}` : '';
  foot.hidden = !c;
}

function applyLang() {
  const ar = isAr();
  document.documentElement.lang = ar ? 'ar' : 'en';
  document.documentElement.dir = ar ? 'rtl' : 'ltr';
  $('#langBtn').textContent = ar ? 'EN' : 'ع';
  $('#langBtn').setAttribute('aria-label', ar ? 'Switch to English' : 'التبديل إلى العربية');
  $('#addEditionBtn').textContent = t('addEdition');
  $('#menuBtn').setAttribute('aria-label', t('menu'));
  const navLabels = { home: t('navEditions'), works: t('navWorks'), people: t('navPeople'), search: t('navSearch'), data: t('navData') };
  $$('#nav a').forEach((a) => { a.textContent = navLabels[a.dataset.nav]; });
  $$('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  renderContact();
  document.title = ar ? 'أرشيف صوت وصورة · Sout w Soura Archive' : 'Sout w Soura Archive · أرشيف صوت وصورة';
}

/* --------------------------------------------------------------- router */

/* Real paths, not hashes: /room/<id> is a page a gallery can be sent, and the
   app is served for any path by 404.html on GitHub Pages. The hash form is
   still understood, so an old link keeps working. */

const BASE = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const U = (path) => BASE + (path.startsWith('/') ? path : '/' + path);

function currentPath() {
  let p = location.pathname || '/';
  if (BASE && p.startsWith(BASE)) p = p.slice(BASE.length) || '/';
  if (p === '/index.html' || p === '/404.html') p = '/';
  if (location.hash.startsWith('#/')) p = location.hash.slice(1);
  return p;
}

function currentRoute() {
  return currentPath().split('?')[0].split('/').filter(Boolean);
}

function routeQuery() {
  const fromPath = currentPath().split('?')[1] || '';
  const fromHash = location.hash.startsWith('#/') ? (location.hash.split('?')[1] || '') : '';
  return new URLSearchParams(fromPath || fromHash || location.search.replace(/^\?/, ''));
}

function go(path, { replace = false } = {}) {
  const url = U(path);
  try {
    if (replace) history.replaceState({}, '', url);
    else history.pushState({}, '', url);
  } catch (e) { location.assign(url); return; }
  render();
}

/* Every anchor the app renders carries a hash while it is being built, so the
   templates stay readable; this turns them into the real address once. */
function localizeLinks(root = document) {
  root.querySelectorAll('a[href^="#/"]').forEach((a) => {
    a.setAttribute('href', U(a.getAttribute('href').slice(1)));
  });
}

function setActiveNav(name) {
  $$('#nav a').forEach((a) => {
    if (a.dataset.nav === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  $('#nav').classList.remove('open');
  $('#menuBtn').setAttribute('aria-expanded', 'false');
}

function render() {
  const seg = currentRoute();
  const view = $('#view');
  $('#addEditionBtn').hidden = seg[0] === 'print';

  if (!seg.length) { setActiveNav('home'); view.innerHTML = viewHome(); }
  else if (seg[0] === 'edition' && seg[1]) { setActiveNav('home'); view.innerHTML = viewEdition(seg[1]); }
  else if (seg[0] === 'works') { setActiveNav('works'); view.innerHTML = viewRooms(); }
  else if (seg[0] === 'room' && seg[1]) { setActiveNav('works'); view.innerHTML = viewRoom(seg[1]); }
  else if (seg[0] === 'work' && seg[1]) { setActiveNav('works'); view.innerHTML = viewWork(seg[1]); }
  else if (seg[0] === 'people') { setActiveNav('people'); view.innerHTML = viewPeople(); }
  else if (seg[0] === 'person' && seg[1]) { setActiveNav('people'); view.innerHTML = viewPerson(seg[1]); }
  else if (seg[0] === 'search') { setActiveNav('search'); view.innerHTML = viewSearch(); wireSearch(); }
  else if (seg[0] === 'data') { setActiveNav('data'); view.innerHTML = viewData(); }
  else if (seg[0] === 'print' && seg[1] === 'room' && seg[2]) { setActiveNav('works'); view.innerHTML = renderRoomPack(seg[2], state, { t, tx, isAr, num, esc, fmtDate, personName, personNameOther, photoURL, workTitle, roomTitle, roomText, roomWorks }); }
  else if (seg[0] === 'print' && seg[1]) { setActiveNav(''); view.innerHTML = renderPack(seg[1], state, { t, tx, isAr, num, esc, fmtDate, editionTitle, editionSub, personName, personNameOther, photoURL }); }
  else { view.innerHTML = notFound(); }
  fitPlates(view);
  localizeLinks(document);
  updateMeta();
  renderContact();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}

/* Title and share description per page. Crawlers that run JavaScript (Google)
   see these; chat apps that do not will still show the site-wide card. */
function updateMeta() {
  const seg = currentRoute();
  const base = isAr() ? 'أرشيف صوت وصورة' : 'Sout w Soura archive';
  let title = base;
  let desc = isAr()
    ? 'أمسيات غنائية ولوحات: لكل أمسية صانع أغنية مصري، وعائلته، وفرقة، ولوحات محمد عبداللا.'
    : 'Concert evenings and paintings, one Egyptian songwriter at a time.';
  let img = '';
  if (seg[0] === 'room' && seg[1]) {
    const r = roomById(seg[1]);
    if (r) {
      title = `${roomTitle(r)} · ${base}`;
      const t = roomText(r);
      if (t) desc = t.slice(0, 200);
      const works = roomWorks(r);
      const cover = works.find((w) => w.photoId);
      if (cover) img = photoURL(cover.photoId, true);
    }
  } else if (seg[0] === 'work' && seg[1]) {
    const w = workById(seg[1]);
    if (w) {
      const roomOf = (w.roomIds || []).map(roomById).filter(Boolean)[0];
      title = `${workTitle(w) || (roomOf ? roomTitle(roomOf) : t('worksTitle'))} · ${base}`;
      if (w.photoId) img = photoURL(w.photoId, true);
    }
  } else if (seg[0] === 'edition' && seg[1]) {
    const e = editionById(seg[1]);
    if (e) title = `${editionTitle(e)} · ${base}`;
  } else if (seg[0] === 'person' && seg[1]) {
    const p = personById(seg[1]);
    if (p) title = `${personName(p)} · ${base}`;
  } else if (seg[0] === 'works') {
    title = `${t('worksTitle')} · ${base}`;
  }
  document.title = title;
  const set = (sel, attr, value) => { const el = document.head.querySelector(sel); if (el) el.setAttribute(attr, value); };
  set('meta[property="og:title"]', 'content', title);
  set('meta[property="og:description"]', 'content', desc);
  set('meta[name="description"]', 'content', desc);
  if (img) {
    let og = document.head.querySelector('meta[property="og:image"]');
    if (!og) { og = document.createElement('meta'); og.setAttribute('property', 'og:image'); document.head.appendChild(og); }
    og.setAttribute('content', img);
  }
  const canon = document.head.querySelector('link[rel="canonical"]');
  if (canon) canon.setAttribute('href', location.origin + location.pathname);
}

function notFound() {
  return `<div class="wrap"><div class="empty"><p class="empty-title">${isAr() ? 'الصفحة غير موجودة' : 'Page not found'}</p>
    <p>${isAr() ? 'الرابط لا يشير إلى شيء في هذا الأرشيف.' : 'That link does not point to anything in this archive.'}</p>
    <a class="btn" href="#/">${t('backToArchive')}</a></div></div>`;
}

/* ----------------------------------------------------------------- home */

function viewHome() {
  const s = state.series;
  const ar = isAr();
  const past = state.editions.filter((e) => e.status !== 'upcoming').length;
  const upcoming = state.editions.filter((e) => e.status === 'upcoming').length;
  const artist = ar ? (s.artistAr || s.artistEn) : (s.artistEn || s.artistAr);

  const rows = state.editions.map((e) => {
    const songs = state.songs.filter((x) => x.editionId === e.id).length;
    const works = state.works.filter((x) => x.editionId === e.id).length;
    const photos = state.photos.filter((x) => x.editionId === e.id).length;
    const counts = [
      songs ? `${num(songs)} ${t('songs')}` : '',
      works ? `${num(works)} ${t('paintings')}` : '',
      photos ? `${num(photos)} ${t('photos')}` : '',
    ].filter(Boolean);
    const countsLine = counts.length ? counts.join(' · ') : (isAr() ? 'بانتظار التوثيق' : 'awaiting records');
    const isUpcoming = e.status === 'upcoming';
    const d = e.date && e.date.y
      ? `<span class="d">${esc(fmtDate(e.date))}</span><span class="y">${isUpcoming ? t('upcoming') : t('held')}</span>`
      : `<span class="y">${t('upcoming')}</span>`;
    const venue = ar ? (e.venueAr || e.venueEn) : (e.venueEn || e.venueAr);
    const honoured = (e.honouredIds || []).map((id) => tagPerson(id, 'tag-accent')).join('');
    return `<li>
      <div class="ed-row">
        <div class="ed-date">${d}</div>
        <div class="ed-body">
          <h3><a href="#/edition/${e.id}">${esc(editionTitle(e))}</a></h3>
          ${editionSub(e) ? `<p class="ed-sub">${esc(editionSub(e))}</p>` : ''}
          <p class="ed-people">${honoured}${isUpcoming ? `<span class="tag tag-upcoming">${t('upcoming')}</span>` : ''}</p>
        </div>
        <div class="ed-side">
          <span class="ed-venue">${esc(venue)}</span>
          <span class="ed-counts ${counts.length ? '' : 'zero'}">${countsLine}</span>
          <a class="btn btn-sm btn-quiet" href="#/edition/${e.id}">${isAr() ? 'افتح' : 'Open'}</a>
        </div>
      </div>
    </li>`;
  }).join('');

  return `<div class="wrap">
    <section class="hero">
      <p class="eyebrow">${t('heroEyebrow')}</p>
      <h1 class="hero-title">${esc(ar ? s.titleAr : s.titleEn)}</h1>
      <p class="hero-sub">${esc(s.latin || '')}${artist ? ' · ' + esc(artist) : ''}</p>
      <p class="hero-blurb">${esc(ar ? (s.blurbAr || s.blurbEn) : (s.blurbEn || s.blurbAr))}</p>
      <div class="hero-meta">
        <span><b>${num(past)}</b> ${ar ? 'أمسيات أقيمت' : 'evenings held'}</span>
        ${upcoming ? `<span><b>${num(upcoming)}</b> ${ar ? 'قادمة' : 'coming'}</span>` : ''}
        <span><b>${num(state.people.length)}</b> ${ar ? 'أسماء' : 'people'}</span>
        <span><b>${num(state.songs.length)}</b> ${ar ? 'أغانٍ مسجَّلة' : 'songs recorded'}</span>
      </div>
    </section>

    <div class="section-head">
      <h2>${t('evenings')}</h2>
      <span class="count">${num(state.editions.length)}</span>
      <span class="grow"></span>
      <button class="btn btn-sm" data-act="add-edition">${t('addEdition')}</button>
    </div>
    ${state.editions.length
      ? `<ul class="timeline">${rows}</ul>`
      : `<div class="empty"><p class="empty-title">${t('noEditions')}</p><p>${t('noEditionsBody')}</p>
         <button class="btn btn-accent" data-act="add-edition">${t('addEdition')}</button></div>`}

    <div class="section-head">
      <h2>${t('worksTitle')}</h2>
      <span class="count">${num(state.rooms.length)} ${t('rooms')}</span>
      <span class="grow"></span>
      <a class="btn btn-sm" href="#/works">${t('worksTitle')} ←</a>
    </div>
    ${state.rooms.length ? `<div class="rooms-grid">${homeRoomCards()}</div>`
      : `<div class="empty"><p class="empty-title">${t('noRooms')}</p><p>${t('noRoomsBody')}</p>
         <button class="btn btn-accent" data-act="add-room">${t('addRoom')}</button></div>`}
  </div>`;
}

function homeRoomCards(limit = 3) {
  return state.rooms.slice(0, limit).map((r) => {
    const works = roomWorks(r);
    const cover = works.find((w) => w.photoId) || works[0];
    const coverImg = cover && cover.photoId
      ? `<img src="${photoURL(cover.photoId, true)}" alt="" loading="lazy" />`
      : `<span class="rc-empty">${esc(t('noWorksInRoom'))}</span>`;
    return `<a class="room-card" href="#/room/${r.id}">
      <div class="rc-cover">${coverImg}</div>
      <div class="rc-body">
        <span class="rc-title">${esc(roomTitle(r))}</span>
        <span class="rc-meta">${num(works.length)} ${t('paintingsCount')}</span>
      </div>
    </a>`;
  }).join('');
}

/* -------------------------------------------------------------- edition */

function viewEdition(id) {
  const e = editionById(id);
  if (!e) return notFound();
  const ar = isAr();
  const songs = state.songs.filter((s) => s.editionId === e.id).sort((a, b) => (a.order || 0) - (b.order || 0));
  const works = state.works.filter((w) => w.editionId === e.id);
  const editionRooms = state.rooms.filter((r) => r.editionId === e.id);
  const roomPhotoIds = editionRooms.flatMap((r) => r.photoIds || []);
  const photos = state.photos.filter((p) => p.editionId === e.id || roomPhotoIds.includes(p.id));
  const venue = ar ? (e.venueAr || e.venueEn) : (e.venueEn || e.venueAr);
  const city = ar ? (e.cityAr || e.cityEn) : (e.cityEn || e.cityAr);
  const band = ar ? (e.bandAr || e.bandEn) : (e.bandEn || e.bandAr);
  const leaders = (e.bandLeaderIds || []).map((pid) => personById(pid)).filter(Boolean);
  const speakersNote = ar ? (e.speakersNoteAr || e.speakersNoteEn) : (e.speakersNoteEn || e.speakersNoteAr);
  const speakers = (e.speakerIds || []).map((pid) => personById(pid)).filter(Boolean);
  const paintingsNote = ar ? (e.paintingsNoteAr || e.paintingsNoteEn) : (e.paintingsNoteEn || e.paintingsNoteAr);
  const circle = (e.circleIds || []).map((pid) => personById(pid)).filter(Boolean);
  const honoured = (e.honouredIds || []).map((pid) => personById(pid)).filter(Boolean);
  const note = ar ? (e.noteAr || e.noteEn) : (e.noteEn || e.noteAr);
  const links = (e.links || []).filter((l) => l && l.url);

  const fact = (label, value) => value
    ? `<div class="fact"><dt>${label}</dt><dd>${value}</dd></div>` : '';

  const songRows = songs.map((s, i) => {
    const perf = personById(s.performerId);
    const comp = personById(s.composerId);
    const lyr = personById(s.lyricistId);
    const credits = [
      comp ? `<span><span class="k">${t('composer')}</span> <a href="#/person/${comp.id}">${esc(personName(comp))}</a></span>` : '',
      lyr ? `<span><span class="k">${t('lyricist')}</span> <a href="#/person/${lyr.id}">${esc(personName(lyr))}</a></span>` : '',
      perf ? `<span><span class="k">${t('performer')}</span> <a href="#/person/${perf.id}">${esc(personName(perf))}</a></span>` : '',
      s.year ? `<span><span class="k">${t('year')}</span> ${esc(s.year)}</span>` : '',
    ].filter(Boolean).join('');
    const arr = ar ? (s.arrangementAr || s.arrangementEn) : (s.arrangementEn || s.arrangementAr);
    return `<li class="song">
      <span class="n">${num(i + 1)}</span>
      <div><span class="st">${esc(ar ? (s.titleAr || s.titleEn) : (s.titleEn || s.titleAr))}${(s.titleAr && s.titleEn) ? `<span class="st-en">${esc(ar ? s.titleEn : s.titleAr)}</span>` : ''}</span></div>
      <div class="credits">${credits || `<span class="k">${t('notRecorded')}</span>`}</div>
      <div class="row-actions">
        <button class="btn btn-sm btn-quiet" data-act="edit-song" data-id="${s.id}" aria-label="${t('edit')}">✎</button>
        <button class="btn btn-sm btn-quiet" data-act="del-song" data-id="${s.id}" aria-label="${t('del')}">✕</button>
      </div>
      ${arr ? `<p class="arr"><span class="k">${t('arrangement')}</span> ${esc(arr)}</p>` : ''}
    </li>`;
  }).join('');

  const workCards = works.map((w) => {
    const img = w.photoId ? `<img src="${photoURL(w.photoId, true)}" alt="${esc(ar ? (w.titleAr || w.titleEn) : (w.titleEn || w.titleAr))}" loading="lazy" />` : `<span class="noimg">${t('noPhotos')}</span>`;
    const statusLabel = { exhibited: t('exhibited'), gifted: t('gifted'), sold: t('sold') }[w.status] || '';
    const meta = [ar ? w.mediumAr : w.mediumEn, w.dimensions, w.year ? num(w.year) : ''].filter(Boolean).join(' · ');
    return `<article class="work">
      <div class="frame">${img}</div>
      <div class="cap">
        <span class="wt">${esc(ar ? (w.titleAr || w.titleEn) : (w.titleEn || w.titleAr) || t('untitled'))}</span>
        ${meta ? `<span class="wm">${esc(meta)}</span>` : ''}
        ${statusLabel ? `<span class="wm"><span class="tag tag-quiet">${statusLabel}</span></span>` : ''}
        <div class="wacts">
          <button class="btn btn-sm btn-quiet" data-act="edit-work" data-id="${w.id}">${t('edit')}</button>
          <button class="btn btn-sm btn-quiet" data-act="del-work" data-id="${w.id}">${t('del')}</button>
        </div>
      </div>
    </article>`;
  }).join('');

  const photoCards = photos.map(photoCard).join('');

  return `<div class="wrap">
    <div class="crumb">
      <a href="#/">← ${t('backToArchive')}</a>
      <span aria-hidden="true">/</span>
      <span>${esc(editionTitle(e))}</span>
    </div>

    <div class="ed-hero">
      <div class="ed-hero-main">
        <p class="eyebrow">${e.status === 'upcoming' ? t('upcoming') : t('held')}${e.date && e.date.y ? ' · ' + esc(fmtDate(e.date)) : ''}</p>
        <h1>${esc(editionTitle(e))}</h1>
        ${editionSub(e) ? `<p class="ed-hero-sub">${esc(editionSub(e))}</p>` : ''}
        ${(ar ? e.titleEn : e.titleAr) ? `<p class="ed-latin">${esc(ar ? (e.titleEn || '') : (e.titleAr || ''))}</p>` : ''}
        <div class="people-strip">${honoured.map((p) => `
          <a class="person-card" href="#/person/${p.id}">
            <span class="pen">${t('honoured')}</span>
            <span class="pname">${esc(personName(p))}</span>
            ${personNameOther(p) ? `<span class="proles">${esc(personNameOther(p))}</span>` : ''}
          </a>`).join('')}</div>
        <div class="head-actions" style="margin-top:18px">
          <a class="btn" href="#/print/${e.id}">${t('printPack')}</a>
          <button class="btn" data-act="edit-edition" data-id="${e.id}">${t('editEdition')}</button>
          <button class="btn btn-danger" data-act="del-edition" data-id="${e.id}">${t('deleteEdition')}</button>
        </div>
      </div>

      <aside class="facts"><dl>
        ${fact(t('date'), e.date && e.date.y ? esc(fmtDate(e.date)) : `<span class="muted">${t('notRecorded')}</span>`)}
        ${fact(t('venue'), venue ? `${esc(venue)}${city ? ` <span class="muted">· ${esc(city)}</span>` : ''}` : `<span class="muted">${t('notRecorded')}</span>`)}
        ${fact(t('band'), band ? esc(band) : `<span class="muted">${t('notRecorded')}</span>`)}
        ${fact(t('bandLeader'), leaders.length ? leaders.map((p) => `<a href="#/person/${p.id}">${esc(personName(p))}</a>`).join('، ') : '')}
        ${fact(t('room'), editionRooms.length ? editionRooms.map((r) => `<a href="#/room/${r.id}">${esc(roomTitle(r))}</a>`).join('، ') : '')}
        ${fact(t('familySpoke'), (speakersNote || speakers.length)
          ? `${speakers.map((p) => `<a href="#/person/${p.id}">${esc(personName(p))}</a>`).join('، ')}${speakersNote ? (speakers.length ? '<br>' : '') + esc(speakersNote) : ''}`
          : '')}
      </dl></aside>
    </div>


    ${links.length ? `<section class="block" id="press">
      <div class="block-head"><h2>${t('press')}</h2><span class="count">${num(links.length)}</span></div>
      <ul class="link-list">
        ${links.map((l) => `<li>
          <a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(isAr() ? (l.labelAr || l.labelEn) : (l.labelEn || l.labelAr))}</a>
          <span class="lu">${esc(l.url)}</span>
        </li>`).join('')}
      </ul>
    </section>` : ''}

    <section class="block" id="songs">
      <div class="block-head">
        <h2>${t('songs')}</h2>
        ${songs.length ? `<span class="count">${num(songs.length)}</span>` : ''}
        <span class="grow"></span>
        <button class="btn btn-sm" data-act="add-song" data-id="${e.id}">${t('addSong')}</button>
      </div>
      ${songs.length ? `<ul class="song-list">${songRows}</ul>`
        : `<div class="empty"><p class="empty-title">${t('noSongs')}</p><p>${t('noSongsBody')}</p>
           <button class="btn btn-accent" data-act="add-song" data-id="${e.id}">${t('addSong')}</button></div>`}
    </section>

    ${circle.length ? `<section class="block">
      <div class="block-head"><h2>${t('circle')}</h2><span class="count">${num(circle.length)}</span></div>
      <div class="people-strip">${circle.map((p) => `
        <a class="person-card" href="#/person/${p.id}">
          <span class="pname">${esc(personName(p))}</span>
          ${personNameOther(p) ? `<span class="proles">${esc(personNameOther(p))}</span>` : ''}
        </a>`).join('')}</div>
    </section>` : ''}

    <section class="block" id="works">
      <div class="block-head">
        <h2>${t('paintings')}</h2>
        ${works.length ? `<span class="count">${num(works.length)}</span>` : ''}
        <span class="grow"></span>
        <button class="btn btn-sm" data-act="add-work" data-id="${e.id}">${t('addWork')}</button>
      </div>
      ${paintingsNote ? `<p class="block-note">${esc(paintingsNote)}</p>` : ''}
      ${works.length ? `<div class="grid-cards">${workCards}</div>`
        : `<div class="empty"><p class="empty-title">${t('noWorks')}</p><p>${t('noWorksBody')}</p>
           <button class="btn btn-accent" data-act="add-work" data-id="${e.id}">${t('addWork')}</button></div>`}
    </section>

    <section class="block" id="photos">
      <div class="block-head">
        <h2>${t('photos')}</h2>
        ${photos.length ? `<span class="count">${num(photos.length)}</span>` : ''}
        <span class="grow"></span>
        <button class="btn btn-sm" data-act="add-photos" data-id="${e.id}">${t('addPhoto')}</button>
      </div>
      ${photos.length ? `<div class="photo-grid">${photoCards}</div>`
        : `<div class="empty"><p class="empty-title">${t('noPhotos')}</p><p>${t('noPhotosBody')}</p>
           <button class="btn btn-accent" data-act="add-photos" data-id="${e.id}">${t('addPhoto')}</button></div>`}
    </section>
  </div>`;
}

/* --------------------------------------------------------------- people */

const ROLE_ORDER = ['honoured', 'composer', 'lyricist', 'performer', 'band', 'family', 'other'];
const ROLE_KEY = {
  honoured: 'roleHonoured', composer: 'roleComposer', lyricist: 'roleLyricist',
  performer: 'rolePerformer', band: 'roleBand', family: 'roleFamily', other: 'roleOther',
};
const roleLabel = (r) => t(ROLE_KEY[r] || 'roleOther');

function viewPeople() {
  const groups = ROLE_ORDER.map((role) => {
    const list = state.people.filter((p) => (p.roles || []).includes(role));
    if (!list.length) return '';
    return `<section class="role-group">
      <h2>${roleLabel(role)} <span class="count">${num(list.length)}</span></h2>
      <div class="people-grid">${list.map((p) => `
        <a class="person-card" href="#/person/${p.id}">
          <span class="pname">${esc(personName(p))}</span>
          ${personNameOther(p) ? `<span class="proles">${esc(personNameOther(p))}</span>` : ''}
          <span class="proles">${(p.roles || []).map(roleLabel).join(' · ')}</span>
        </a>`).join('')}</div>
    </section>`;
  }).join('');

  return `<div class="wrap">
    <div class="page-head">
      <div class="grow">
        <p class="eyebrow">${t('series')}</p>
        <h1>${t('peopleTitle')}</h1>
        <p class="hero-blurb" style="margin-top:10px">${t('peopleBlurb')}</p>
      </div>
      <div class="head-actions"><button class="btn btn-accent" data-act="add-person">${t('addPerson')}</button></div>
    </div>
    ${groups || `<div class="empty"><p>${t('noPeopleYet')}</p><button class="btn btn-accent" data-act="add-person">${t('addPerson')}</button></div>`}
  </div>`;
}

function viewPerson(id) {
  const p = personById(id);
  if (!p) return notFound();
  const ar = isAr();
  const editions = state.editions.filter((e) =>
    (e.honouredIds || []).includes(p.id) || (e.circleIds || []).includes(p.id) ||
    (e.bandLeaderIds || []).includes(p.id) || (e.speakerIds || []).includes(p.id) ||
    (e.bandMemberIds || []).includes(p.id));
  const songs = state.songs.filter((s) => s.composerId === p.id || s.lyricistId === p.id || s.performerId === p.id);
  const note = ar ? (p.noteAr || p.noteEn) : (p.noteEn || p.noteAr);
  const portrait = p.photoId ? `<img src="${photoURL(p.photoId, false)}" alt="${esc(personName(p))}" />` : `<span class="ph">${isAr() ? 'لا صورة' : 'No photograph'}</span>`;

  const editionLinks = editions.map((e) => {
    const as = [];
    if ((e.honouredIds || []).includes(p.id)) as.push(t('asHonoured'));
    if ((e.circleIds || []).includes(p.id)) as.push(t('asCircle'));
    if ((e.bandLeaderIds || []).includes(p.id)) as.push(t('asLeader'));
    if ((e.speakerIds || []).includes(p.id)) as.push(t('asSpeaker'));
    if ((e.bandMemberIds || []).includes(p.id)) as.push(t('asBand'));
    return `<a class="result" href="#/edition/${e.id}">
      <span class="rt">${esc(editionTitle(e))}</span>
      <span class="rs">${esc(fmtDate(e.date))}${as.length ? ' · ' + as.join(' · ') : ''}</span>
    </a>`;
  }).join('');

  const songLinks = songs.map((s) => {
    const ed = editionById(s.editionId);
    const as = [];
    if (s.composerId === p.id) as.push(t('asComposer'));
    if (s.lyricistId === p.id) as.push(t('asLyricist'));
    if (s.performerId === p.id) as.push(t('asPerformer'));
    return `<a class="result" href="#/edition/${s.editionId}">
      <span class="rt">${esc(ar ? (s.titleAr || s.titleEn) : (s.titleEn || s.titleAr))}</span>
      <span class="rs">${esc(ed ? editionTitle(ed) : '')} · ${as.join(' · ')}</span>
    </a>`;
  }).join('');

  return `<div class="wrap">
    <div class="crumb"><a href="#/people">← ${t('peopleTitle')}</a><span aria-hidden="true">/</span><span>${esc(personName(p))}</span></div>
    <div class="person-hero">
      <div class="portrait">${portrait}</div>
      <div>
        <p class="eyebrow">${(p.roles || []).map(roleLabel).join(' · ')}</p>
        <h1 style="font-size:clamp(1.8rem,5vw,2.6rem)">${esc(personName(p))}</h1>
        ${personNameOther(p) ? `<p class="ed-latin" style="margin-top:4px">${esc(personNameOther(p))}</p>` : ''}
        ${note ? `<p class="hero-blurb" style="margin-top:14px">${esc(note)}</p>` : ''}
        <div class="head-actions" style="margin-top:16px">
          <button class="btn" data-act="edit-person" data-id="${p.id}">${t('editPerson')}</button>
        </div>
      </div>
    </div>

    <section class="block">
      <div class="block-head"><h2>${t('appearsIn')}</h2></div>
      ${editionLinks || `<p class="block-note">${t('nothingLinked')}</p>`}
      ${songLinks ? `<div style="margin-top:16px">${songLinks}</div>` : ''}
    </section>
  </div>`;
}

/* --------------------------------------------------------------- search */

function viewSearch() {
  const q = routeQuery().get('q') || state.query || '';
  state.query = q;
  return `<div class="wrap">
    <div class="page-head"><div class="grow"><p class="eyebrow">${t('series')}</p><h1>${t('searchTitle')}</h1></div></div>
    <div class="search-box">
      <input type="search" id="q" value="${esc(q)}" placeholder="${t('searchPlaceholder')}" autocomplete="off" autofocus />
    </div>
    <p class="block-note">${t('searchHint')}</p>
    <div id="searchResults"></div>
  </div>`;
}

function renderSearchResults(q) {
  const host = $('#searchResults');
  if (!host) return;
  const res = searchIndex(q);
  const total = res.edition.length + res.room.length + res.person.length + res.song.length + res.work.length;
  if (!q.trim()) { host.innerHTML = ''; return; }
  if (!total) {
    host.innerHTML = `<div class="empty"><p class="empty-title">${t('noResults')}</p><p>${t('noResultsBody')}</p></div>`;
    return;
  }
  const group = (label, items) => items.length ? `<section class="result-group">
    <h2>${label} <span class="count">${num(items.length)}</span></h2>
    ${items.map((it) => {
      const title = isAr() ? (it.titleAr || it.titleEn) : (it.titleEn || it.titleAr);
      const sub = isAr() ? (it.subAr || '') : (it.subEn || it.subAr || '');
      return `<a class="result" href="${it.route}"><span class="rt">${esc(title)}</span>${sub ? `<span class="rs">${esc(sub)}</span>` : ''}</a>`;
    }).join('')}
  </section>` : '';
  host.innerHTML = group(t('groupEditions'), res.edition) + group(t('groupRooms'), res.room)
    + group(t('groupPeople'), res.person) + group(t('groupSongs'), res.song) + group(t('groupWorks'), res.work);
}

function wireSearch() {
  const input = $('#q');
  if (!input) return;
  renderSearchResults(input.value);
  let timer = null;
  input.addEventListener('input', () => {
    state.query = input.value;
    try { history.replaceState(null, '', U(`/search${input.value ? '?q=' + encodeURIComponent(input.value) : ''}`)); } catch (e) {}
    clearTimeout(timer);
    timer = setTimeout(() => renderSearchResults(input.value), 90);
  });
}

/* ----------------------------------------------------------------- data */

function viewData() {
  const s = state.series;
  const stat = (label, n) => `<div><b>${num(n)}</b>${label}</div>`;
  return `<div class="wrap">
    <div class="page-head"><div class="grow"><p class="eyebrow">${t('series')}</p><h1>${t('dataTitle')}</h1>
      <p class="hero-blurb" style="margin-top:10px">${t('dataBlurb')}</p></div></div>

    <div class="data-card">
      <h2>${t('stats')}</h2>
      <div class="data-stats">
        ${stat(t('evenings'), state.editions.length)}
        ${stat(t('peopleTitle'), state.people.length)}
        ${stat(t('songs'), state.songs.length)}
        ${stat(t('paintings'), state.works.length)}
        ${stat(t('rooms'), state.rooms.length)}
        ${stat(t('photos'), state.photos.length)}
      </div>
    </div>

    <div class="data-card">
      <h2>${t('seriesEdit')}</h2>
      <p>${esc(isAr() ? (s.blurbAr || '') : (s.blurbEn || ''))}</p>
      <div class="row"><button class="btn" data-act="edit-series">${t('editSeries')}</button></div>
    </div>

    <div class="data-card">
      <h2>${isAr() ? 'فين بيتحفظ الأرشيف' : 'Where the archive lives'}</h2>
      <p>${isAr()
        ? 'كل اللي على الصفحة بيتحمّل من ملف واحد في المستودع: data/archive.json. عدّله من GitHub واعمل commit، والصفحة بتتحدّث لوحدها في خلال دقيقة لكل الناس.'
        : 'Everything on the page is loaded from one file in the repository: data/archive.json. Edit it on GitHub and commit, and the page updates itself within a minute for everyone.'}</p>
      <p class="block-note">${isAr()
        ? 'لو عدّلت هنا في المتصفح، التعديل بيتحفظ على جهازك لوحده ومش بيطلع لحد. نزّل نسخة من تحت وابعتلي، أو حطها في الملف بنفسك.'
        : 'Edits made here in the browser are saved on this device only and do not reach anyone. Download a copy below and send it to me, or put it into the file yourself.'}</p>
    </div>

    ${state.draft ? `<div class="data-card">
      <h2>${isAr() ? 'تعديلات محفوظة قبل آخر تحديث' : 'Edits kept from before the last update'}</h2>
      <p>${isAr()
        ? 'الملف المنشور اتغيّر، فالتعديلات اللي كانت في المتصفح اتحفظت هنا بدل ما تضيع. نزّلها، أو امسحها لو مش محتاجها.'
        : 'The published file changed, so the edits that were in this browser were kept here instead of being lost. Download them, or discard them if you do not need them.'}</p>
      <p class="block-note">${esc(String(state.draft.at || '').slice(0, 16).replace('T', ' '))}</p>
      <div class="row">
        <button class="btn" data-act="draft-download">${isAr() ? 'تنزيلها' : 'Download them'}</button>
        <button class="btn btn-danger" data-act="draft-discard">${isAr() ? 'مسحها' : 'Discard'}</button>
      </div>
    </div>` : ''}

    <div class="data-card">
      <h2>${t('exportJson')}</h2>
      <p>${t('exportPhotosNote')}${t('storageNote')}</p>
      <div class="row">
        <button class="btn btn-accent" data-act="export">${t('exportJson')}</button>
        <label class="btn">${t('importJson')}<input type="file" id="importFile" accept="application/json,.json" hidden /></label>
      </div>
      <p class="block-note" style="margin-top:10px">${t('importWarning')}</p>
    </div>
  </div>`;
}

/* --------------------------------------------------------------- photos */

async function compressImage(file, maxDim, quality) {
  let source;
  try {
    source = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (e) {
    source = await new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(e); };
      img.src = url;
    });
  }
  const w0 = source.width || source.naturalWidth;
  const h0 = source.height || source.naturalHeight;
  const scale = Math.min(1, maxDim / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale));
  const h = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0, w, h);
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
  if (source.close) source.close();
  return { blob, w, h };
}

async function savePhotoFile(file, editionId, captionAr = '', captionEn = '') {
  const full = await compressImage(file, 1600, 0.82);
  const thumb = await compressImage(file, 480, 0.72);
  const rec = {
    id: uid('ph'), editionId: editionId || '', captionAr, captionEn,
    blob: full.blob, thumb: thumb.blob, w: full.w, h: full.h,
    createdAt: new Date().toISOString(),
  };
  await put('photos', rec);
  state.photos.push(rec);
  return rec;
}

/* -------------------------------------------------------------- dialogs */

function openDialog({ title, body, submitLabel, onSubmit, danger = false }) {
  const host = $('#dialogHost');
  const shell = document.createElement('div');
  shell.innerHTML = `<dialog class="dlg">
    <form novalidate>
      <div class="dlg-head">
        <h2>${esc(title)}</h2>
        <button type="button" class="btn btn-quiet btn-sm" data-close aria-label="${t('cancel')}">✕</button>
      </div>
      <div class="dlg-body">${body}</div>
      <div class="dlg-foot">
        <button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-accent'}">${esc(submitLabel || t('save'))}</button>
        <button type="button" class="btn" data-close>${t('cancel')}</button>
      </div>
    </form>
  </dialog>`;
  const dlg = shell.firstElementChild;
  host.appendChild(dlg);
  const form = dlg.querySelector('form');
  dlg.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-close]')) dlg.close();
    if (ev.target === dlg) dlg.close();
  });
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const ok = await onSubmit(form, dlg);
    if (ok !== false) dlg.close();
  });
  dlg.addEventListener('close', () => { dlg.remove(); });
  dlg.showModal();
  return dlg;
}

function refreshPersonSelects(form) {
  form.querySelectorAll('select[data-people]').forEach((sel) => {
    const cur = sel.value;
    sel.innerHTML = personOptions(cur);
  });
}

function confirmDialog(message, onYes) {
  openDialog({
    title: t('confirmDelete'),
    body: `<p style="font-size:.95rem">${esc(message)}</p>`,
    submitLabel: t('del'),
    danger: true,
    onSubmit: async () => { await onYes(); return true; },
  });
}

const input = (name, label, value = '', opts = {}) => `<div class="field">
  <label for="f-${name}">${esc(label)}${opts.hint ? `<span class="hint">${esc(opts.hint)}</span>` : ''}</label>
  <input id="f-${name}" type="${opts.type || 'text'}" name="${name}" value="${esc(value)}" ${opts.required ? 'required' : ''} ${opts.placeholder ? `placeholder="${esc(opts.placeholder)}"` : ''} />
</div>`;

const area = (name, label, value = '', rows = 3) => `<div class="field">
  <label for="f-${name}">${esc(label)}</label>
  <textarea id="f-${name}" name="${name}" rows="${rows}">${esc(value)}</textarea>
</div>`;

function personOptions(selected, placeholder = true) {
  const opts = placeholder ? `<option value="">${t('pickNone')}</option>` : '';
  return opts + state.people.map((p) => `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${esc(personName(p))}</option>`).join('');
}

function checkPicker(name, selectedIds = []) {
  if (!state.people.length) return `<p class="block-note">${t('noPeopleYet')}</p>`;
  const items = ROLE_ORDER.flatMap((role) => state.people.filter((p) => (p.roles || []).includes(role)))
    .filter((p, i, arr) => arr.findIndex((x) => x.id === p.id) === i);
  return `<div class="picker" data-picker="${name}"><ul>
    ${items.map((p) => `<li><label><input type="checkbox" value="${p.id}" ${selectedIds.includes(p.id) ? 'checked' : ''} /> <span>${esc(personName(p))}</span>
      <span class="tag tag-role">${(p.roles || []).map(roleLabel).join(' · ')}</span></label></li>`).join('')}
  </ul></div>`;
}

const picked = (form, name) => Array.from(form.querySelectorAll(`[data-picker="${name}"] input:checked`)).map((i) => i.value);

function monthSelect(value) {
  const opts = [`<option value="">—</option>`].concat(
    (isAr() ? MONTHS_AR : MONTHS_EN).map((m, i) => `<option value="${i + 1}" ${value === i + 1 ? 'selected' : ''}>${m}</option>`));
  return opts.join('');
}

/* ---------------------------------------------------------- forms: edition */

function editionForm(e) {
  const isNew = !e;
  const ed = e || {
    titleAr: '', titleEn: '', subtitleAr: '', subtitleEn: '', date: { y: new Date().getFullYear(), m: null, d: null },
    venueAr: '', venueEn: '', cityAr: 'القاهرة', cityEn: 'Cairo', status: 'past',
    honouredIds: [], circleIds: [], bandAr: '', bandEn: '', bandLeaderIds: [], bandMemberIds: [],
    speakerIds: [], speakersNoteAr: '', speakersNoteEn: '', paintingsNoteAr: '', paintingsNoteEn: '', noteAr: '', noteEn: '',
    order: state.editions.length + 1,
  };
  const body = `
    <div class="two-col">
      ${input('titleAr', t('fieldTitleAr'), ed.titleAr, { required: true })}
      ${input('titleEn', t('fieldTitleEn'), ed.titleEn)}
    </div>
    <div class="two-col">
      ${input('subtitleAr', t('fieldSubAr'), ed.subtitleAr)}
      ${input('subtitleEn', t('fieldSubEn'), ed.subtitleEn)}
    </div>
    <div class="field-row" style="margin-bottom:14px">
      <div class="field"><label for="f-y">${t('fieldYear')}</label>
        <input id="f-y" type="number" name="y" value="${ed.date && ed.date.y ? ed.date.y : ''}" min="1900" max="2100" /></div>
      <div class="field"><label for="f-m">${t('fieldMonth')}</label>
        <select id="f-m" name="m">${monthSelect(ed.date ? ed.date.m : null)}</select></div>
      <div class="field"><label for="f-d">${t('fieldDay')}<span class="hint">${t('dayOptional')}</span></label>
        <input id="f-d" type="number" name="d" value="${ed.date && ed.date.d ? ed.date.d : ''}" min="1" max="31" /></div>
      <div class="field"><label for="f-status">${t('fieldStatus')}</label>
        <select id="f-status" name="status">
          <option value="past" ${ed.status !== 'upcoming' ? 'selected' : ''}>${t('held')}</option>
          <option value="upcoming" ${ed.status === 'upcoming' ? 'selected' : ''}>${t('upcoming')}</option>
        </select></div>
    </div>
    <div class="two-col">
      ${input('venueAr', t('fieldVenueAr'), ed.venueAr)}
      ${input('venueEn', t('fieldVenueEn'), ed.venueEn)}
    </div>
    <div class="two-col">
      ${input('cityAr', t('fieldCityAr'), ed.cityAr)}
      ${input('cityEn', t('fieldCityEn'), ed.cityEn)}
    </div>
    <fieldset><legend>${t('honoured')}</legend>${checkPicker('honouredIds', ed.honouredIds || [])}</fieldset>
    <fieldset><legend>${t('circle')}</legend>${checkPicker('circleIds', ed.circleIds || [])}</fieldset>
    <div class="two-col">
      ${input('bandAr', t('fieldBandAr'), ed.bandAr)}
      ${input('bandEn', t('fieldBandEn'), ed.bandEn)}
    </div>
    <fieldset><legend>${t('fieldLeader')}</legend>${checkPicker('bandLeaderIds', ed.bandLeaderIds || [])}</fieldset>
    <div class="two-col">
      ${area('speakersNoteAr', t('fieldSpeakersAr'), ed.speakersNoteAr, 2)}
      ${area('speakersNoteEn', t('fieldSpeakersEn'), ed.speakersNoteEn, 2)}
    </div>
    <fieldset><legend>${t('familySpoke')}</legend>${checkPicker('speakerIds', ed.speakerIds || [])}</fieldset>
    <div class="two-col">
      ${area('paintingsNoteAr', t('fieldPaintingsAr'), ed.paintingsNoteAr, 2)}
      ${area('paintingsNoteEn', t('fieldPaintingsEn'), ed.paintingsNoteEn, 2)}
    </div>
    ${area('links', t('fieldLinks'), (ed.links || []).map((l) => [l.labelAr || '', l.labelEn || '', l.url || ''].join(' | ')).join('\n'), 3)}
    ${area('noteAr', t('fieldNoteAr'), ed.noteAr, 2)}
  `;
  return { body, ed, isNew };
}

async function openEditionForm(id) {
  const existing = id ? editionById(id) : null;
  const { body, ed, isNew } = editionForm(existing);
  openDialog({
    title: isNew ? t('addEdition').replace('+ ', '') : t('editEdition'),
    body,
    onSubmit: async (form) => {
      const v = (n) => (form.querySelector(`[name="${n}"]`) || {}).value || '';
      const titleAr = v('titleAr').trim();
      const titleEn = v('titleEn').trim();
      if (!titleAr && !titleEn) { toast(t('required')); return false; }
      const rec = {
        ...ed,
        titleAr, titleEn,
        subtitleAr: v('subtitleAr').trim(), subtitleEn: v('subtitleEn').trim(),
        date: { y: v('y') ? +v('y') : null, m: v('m') ? +v('m') : null, d: v('d') ? +v('d') : null },
        venueAr: v('venueAr').trim(), venueEn: v('venueEn').trim(),
        cityAr: v('cityAr').trim(), cityEn: v('cityEn').trim(),
        status: v('status') || 'past',
        honouredIds: picked(form, 'honouredIds'),
        circleIds: picked(form, 'circleIds'),
        bandAr: v('bandAr').trim(), bandEn: v('bandEn').trim(),
        bandLeaderIds: picked(form, 'bandLeaderIds'),
        speakerIds: picked(form, 'speakerIds'),
        speakersNoteAr: v('speakersNoteAr').trim(), speakersNoteEn: v('speakersNoteEn').trim(),
        paintingsNoteAr: v('paintingsNoteAr').trim(), paintingsNoteEn: v('paintingsNoteEn').trim(),
        noteAr: v('noteAr').trim(),
        links: v('links').split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
          const parts = line.split('|').map((x) => x.trim());
          const url = (parts.find((x) => /^https?:\/\//i.test(x)) || '').trim();
          const labels = parts.filter((x) => x !== url);
          return { labelAr: labels[0] || '', labelEn: labels[1] || labels[0] || '', url };
        }).filter((l) => l.url),
      };
      if (!rec.id) rec.id = uid('ed');
      if (!rec.songIds) rec.songIds = [];
      if (!rec.workIds) rec.workIds = [];
      if (!rec.photoIds) rec.photoIds = [];
      await put('editions', rec);
      await loadAll();
      toast(t('saved'));
      go(`/edition/${rec.id}`);
      render();
      return true;
    },
  });
}

/* ------------------------------------------------------------ forms: song */

async function openSongForm(editionId, songId) {
  const existing = songId ? state.songs.find((s) => s.id === songId) : null;
  const s = existing || {
    editionId, titleAr: '', titleEn: '', composerId: '', lyricistId: '', performerId: '',
    year: '', arrangementAr: '', arrangementEn: '',
    order: state.songs.filter((x) => x.editionId === editionId).length + 1,
  };
  const ed = editionById(editionId);
  const body = `
    <p class="block-note" style="margin-top:0">${esc(editionTitle(ed))}</p>
    <div class="two-col">
      ${input('titleAr', t('fieldTitleAr'), s.titleAr, { required: true })}
      ${input('titleEn', t('fieldTitleEn'), s.titleEn)}
    </div>
    <div class="field-row" style="margin-bottom:14px">
      <div class="field"><label for="f-order">${t('fieldOrder')}</label>
        <input id="f-order" type="number" name="order" value="${s.order || ''}" min="1" /></div>
      <div class="field"><label for="f-year">${t('fieldYear')}</label>
        <input id="f-year" type="text" name="year" value="${esc(s.year || '')}" inputmode="numeric" /></div>
    </div>
    <div class="field"><label for="f-composer">${t('composer')}</label>
      <select id="f-composer" name="composerId" data-people>${personOptions(s.composerId)}</select></div>
    <div class="field"><label for="f-lyricist">${t('lyricist')}</label>
      <select id="f-lyricist" name="lyricistId" data-people>${personOptions(s.lyricistId)}</select></div>
    <div class="field"><label for="f-performer">${t('performer')}</label>
      <select id="f-performer" name="performerId" data-people>${personOptions(s.performerId)}</select></div>
    <p style="margin:-4px 0 14px"><button type="button" class="btn btn-sm" data-quick-person>${t('addPerson')}</button></p>
    <div class="two-col">
      ${area('arrangementAr', t('fieldArrangementAr'), s.arrangementAr, 2)}
      ${area('arrangementEn', t('fieldArrangementEn'), s.arrangementEn, 2)}
    </div>
  `;
  const dlg = openDialog({
    title: existing ? t('editSong') : t('addSong').replace('+ ', ''),
    body,
    onSubmit: async (form) => {
      const v = (n) => (form.querySelector(`[name="${n}"]`) || {}).value || '';
      const titleAr = v('titleAr').trim();
      const titleEn = v('titleEn').trim();
      if (!titleAr && !titleEn) { toast(t('required')); return false; }
      const rec = {
        ...s,
        editionId,
        titleAr, titleEn,
        composerId: v('composerId'), lyricistId: v('lyricistId'), performerId: v('performerId'),
        year: v('year').trim(),
        arrangementAr: v('arrangementAr').trim(), arrangementEn: v('arrangementEn').trim(),
        order: v('order') ? +v('order') : s.order,
      };
      if (!rec.id) rec.id = uid('so');
      await put('songs', rec);
      await loadAll();
      toast(t('saved'));
      render();
      return true;
    },
  });
  const qp = dlg.querySelector('[data-quick-person]');
  if (qp) qp.addEventListener('click', () => openPersonForm(null, () => refreshPersonSelects(dlg.querySelector('form'))));
}

/* ---------------------------------------------------------- forms: person */

async function openPersonForm(personId, onSaved) {
  const existing = personId ? personById(personId) : null;
  const p = existing || { nameAr: '', nameEn: '', altAr: [], altEn: [], roles: ['honoured'], noteAr: '', noteEn: '', photoId: '' };
  const roles = ROLE_ORDER.map((r) => `<li><label><input type="checkbox" name="roles" value="${r}" ${(p.roles || []).includes(r) ? 'checked' : ''} /> <span>${roleLabel(r)}</span></label></li>`).join('');
  const body = `
    <div class="two-col">
      ${input('nameAr', t('fieldNameAr'), p.nameAr, { required: true })}
      ${input('nameEn', t('fieldNameEn'), p.nameEn)}
    </div>
    <div class="two-col">
      ${input('altAr', t('fieldAltNames'), (p.altAr || []).join('، '))}
      ${input('altEn', t('fieldAltNames'), (p.altEn || []).join(', '))}
    </div>
    <fieldset><legend>${t('fieldRoles')}</legend><div class="picker"><ul>${roles}</ul></div></fieldset>
    <div class="two-col">
      ${area('noteAr', t('fieldNoteAr'), p.noteAr, 2)}
      ${area('noteEn', t('fieldNoteAr'), p.noteEn, 2)}
    </div>
    <div class="field"><label for="f-photo">${t('fieldPhoto')}</label>
      <div class="upload"><input id="f-photo" type="file" name="photo" accept="image/*" /></div>
      ${p.photoId ? `<div class="thumbs"><span class="t"><img src="${photoURL(p.photoId, true)}" alt="" /></span></div>` : ''}
    </div>
  `;
  openDialog({
    title: existing ? t('editPerson') : t('addPerson').replace('+ ', ''),
    body,
    onSubmit: async (form) => {
      const v = (n) => (form.querySelector(`[name="${n}"]`) || {}).value || '';
      const nameAr = v('nameAr').trim();
      const nameEn = v('nameEn').trim();
      if (!nameAr && !nameEn) { toast(t('required')); return false; }
      const rec = {
        ...p,
        nameAr, nameEn,
        altAr: v('altAr').split(/[,،]/).map((x) => x.trim()).filter(Boolean),
        altEn: v('altEn').split(/[,،]/).map((x) => x.trim()).filter(Boolean),
        roles: Array.from(form.querySelectorAll('input[name="roles"]:checked')).map((i) => i.value),
        noteAr: v('noteAr').trim(), noteEn: v('noteEn').trim(),
      };
      if (!rec.id) rec.id = uid('p');
      const file = (form.querySelector('[name="photo"]') || {}).files;
      if (file && file[0]) {
        const ph = await savePhotoFile(file[0], '', '', '');
        rec.photoId = ph.id;
      }
      await put('people', rec);
      await loadAll();
      toast(t('saved'));
      if (onSaved) onSaved(rec); else render();
      return true;
    },
  });
}

/* ------------------------------------------------------------ forms: work */

function roomPicker(selectedIds = []) {
  if (!state.rooms.length) return `<p class="block-note">${t('noRooms')}</p>`;
  return `<div class="picker" data-picker="roomIds"><ul>
    ${state.rooms.map((r) => `<li><label><input type="checkbox" value="${r.id}" ${selectedIds.includes(r.id) ? 'checked' : ''} /> <span>${esc(roomTitle(r))}</span></label></li>`).join('')}
  </ul></div>`;
}

async function openWorkForm(opts = {}) {
  const workId = opts.workId || null;
  const existing = workId ? state.works.find((w) => w.id === workId) : null;
  const w = existing || {
    editionId: opts.editionId || '', roomIds: opts.roomId ? [opts.roomId] : [],
    titleAr: '', titleEn: '', mediumAr: '', mediumEn: '', dimensions: '', year: '',
    status: 'exhibited', personIds: [], noteAr: '', photoId: '',
  };
  const body = `
    <div class="two-col">
      ${input('titleAr', t('fieldTitleAr'), w.titleAr)}
      ${input('titleEn', t('fieldTitleEn'), w.titleEn)}
    </div>
    <div class="two-col">
      ${input('mediumAr', t('fieldWorkMediumAr'), w.mediumAr)}
      ${input('mediumEn', t('fieldWorkMediumEn'), w.mediumEn)}
    </div>
    <div class="field-row" style="margin-bottom:14px">
      <div class="field"><label for="f-dim">${t('fieldDims')}</label>
        <input id="f-dim" type="text" name="dimensions" value="${esc(w.dimensions || '')}" placeholder="50 × 70" /></div>
      <div class="field"><label for="f-wy">${t('fieldYear')}</label>
        <input id="f-wy" type="text" name="year" value="${esc(w.year || '')}" inputmode="numeric" /></div>
      <div class="field"><label for="f-wstatus">${t('fieldWorkStatus')}</label>
        <select id="f-wstatus" name="status">
          <option value="exhibited" ${w.status === 'exhibited' ? 'selected' : ''}>${t('exhibited')}</option>
          <option value="gifted" ${w.status === 'gifted' ? 'selected' : ''}>${t('gifted')}</option>
          <option value="sold" ${w.status === 'sold' ? 'selected' : ''}>${t('sold')}</option>
        </select></div>
    </div>
    <div class="field"><label for="f-wedition">${t('fieldWorkEdition')}</label>
      <select id="f-wedition" name="editionId">
        <option value="">${t('pickNone')}</option>
        ${state.editions.map((e) => `<option value="${e.id}" ${w.editionId === e.id ? 'selected' : ''}>${esc(editionTitle(e))}</option>`).join('')}
      </select></div>
    <fieldset><legend>${t('fieldWorkRooms')}</legend>${roomPicker(w.roomIds || [])}</fieldset>
    <fieldset><legend>${t('fieldWorkPeople')}</legend>${checkPicker('workPeople', w.personIds || [])}</fieldset>
    ${area('noteAr', t('fieldWorkNote'), w.noteAr, 2)}
    <div class="field"><label for="f-wphoto">${t('fieldPhoto')}</label>
      <div class="upload"><input id="f-wphoto" type="file" name="photo" accept="image/*" /></div>
      ${w.photoId ? `<div class="thumbs"><span class="t"><img src="${photoURL(w.photoId, true)}" alt="" /></span></div>` : ''}
    </div>
  `;
  openDialog({
    title: existing ? t('editWork') : t('addWork').replace('+ ', ''),
    body,
    onSubmit: async (form) => {
      const v = (n) => (form.querySelector(`[name="${n}"]`) || {}).value || '';
      const rec = {
        ...w,
        editionId: v('editionId') || '',
        roomIds: picked(form, 'roomIds'),
        titleAr: v('titleAr').trim(), titleEn: v('titleEn').trim(),
        mediumAr: v('mediumAr').trim(), mediumEn: v('mediumEn').trim(),
        dimensions: v('dimensions').trim(), year: v('year').trim(),
        status: v('status') || 'exhibited',
        personIds: picked(form, 'workPeople'),
        noteAr: v('noteAr').trim(),
      };
      if (!rec.id) rec.id = uid('w');
      const file = (form.querySelector('[name="photo"]') || {}).files;
      if (file && file[0]) {
        const ph = await savePhotoFile(file[0], rec.editionId || '', '', '');
        rec.photoId = ph.id;
      }
      await put('works', rec);
      await loadAll();
      toast(t('saved'));
      render();
      return true;
    },
  });
}

/* ------------------------------------------------------------ forms: room */

function opRow(id) {
  const w = workById(id);
  return `<li data-id="${id}"><span class="op-t">${esc(workTitle(w) || t('untitled'))}</span>
    <button type="button" class="op-btn" data-op-up aria-label="${t('moveUp')}">▲</button>
    <button type="button" class="op-btn" data-op-down aria-label="${t('moveDown')}">▼</button>
    <button type="button" class="op-btn" data-op-del aria-label="${t('del')}">✕</button></li>`;
}

function orderedWorkPicker(selectedIds) {
  const all = state.works;
  const chosen = (selectedIds || []).filter((id) => all.some((w) => w.id === id));
  return `<div class="ordered-picker">
    <div>
      <h4>${t('pickWorks')}</h4>
      <div class="picker" data-op-pick><ul>
        ${all.length ? all.map((w) => `<li><label><input type="checkbox" value="${w.id}" ${chosen.includes(w.id) ? 'checked' : ''} /> <span>${esc(workTitle(w) || t('untitled'))}</span></label></li>`).join('')
          : `<li class="empty-mini">${t('noWorksYet')}</li>`}
      </ul></div>
    </div>
    <div>
      <h4>${t('fieldRoomWorks')}</h4>
      <ol class="op-chosen" data-chosen>
        ${chosen.length ? chosen.map(opRow).join('') : `<li class="op-empty">${t('orderHint')}</li>`}
      </ol>
    </div>
  </div>`;
}

function wireOrderedPicker(dlg) {
  const chosen = dlg.querySelector('[data-chosen]');
  const picks = dlg.querySelector('[data-op-pick]');
  if (!chosen || !picks) return;
  const clean = () => {
    const empty = chosen.querySelector('.op-empty');
    if (empty && chosen.querySelector('li[data-id]')) empty.remove();
    if (!chosen.querySelector('li[data-id]') && !chosen.querySelector('.op-empty')) {
      chosen.insertAdjacentHTML('beforeend', `<li class="op-empty">${t('orderHint')}</li>`);
    }
  };
  const sync = () => {
    const checked = Array.from(picks.querySelectorAll('input:checked')).map((i) => i.value);
    Array.from(chosen.querySelectorAll('li[data-id]')).forEach((li) => {
      if (!checked.includes(li.dataset.id)) li.remove();
    });
    checked.forEach((id) => {
      if (!chosen.querySelector(`li[data-id="${id}"]`)) chosen.insertAdjacentHTML('beforeend', opRow(id));
    });
    clean();
  };
  picks.addEventListener('change', sync);
  chosen.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-op-up],[data-op-down],[data-op-del]');
    if (!btn) return;
    const li = btn.closest('li[data-id]');
    if (!li) return;
    if (btn.hasAttribute('data-op-del')) {
      const box = picks.querySelector(`input[value="${li.dataset.id}"]`);
      if (box) box.checked = false;
      li.remove();
    } else if (btn.hasAttribute('data-op-up') && li.previousElementSibling && li.previousElementSibling.dataset.id) {
      chosen.insertBefore(li, li.previousElementSibling);
    } else if (btn.hasAttribute('data-op-down') && li.nextElementSibling) {
      chosen.insertBefore(li.nextElementSibling, li);
    }
    clean();
  });
}

function parseVideos(text) {
  return String(text || '').split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const parts = line.split('|').map((x) => x.trim());
    const src = parts.find((x) => /\.(mp4|webm|mov|m4v)(\?|$)/i.test(x) || /^https?:\/\//i.test(x)) || '';
    const poster = parts.find((x) => /\.(jpe?g|png|webp)(\?|$)/i.test(x)) || '';
    const labels = parts.filter((x) => x !== src && x !== poster);
    return { id: uid('vd'), titleAr: labels[0] || '', titleEn: labels[1] || labels[0] || '', src, poster };
  }).filter((v) => v.src);
}

function openRoomForm(roomId) {
  const existing = roomId ? roomById(roomId) : null;
  const r = existing || { titleAr: '', titleEn: '', textAr: '', textEn: '', workIds: [], videos: [], order: state.rooms.length + 1 };
  const videoText = (r.videos || []).map((v) => [v.titleAr || '', v.titleEn || '', v.src || '', v.poster || ''].join(' | ')).join('\n');
  const body = `
    <div class="two-col">
      ${input('titleAr', t('fieldRoomTitleAr'), r.titleAr, { required: true })}
      ${input('titleEn', t('fieldRoomTitleEn'), r.titleEn)}
    </div>
    <div class="two-col">
      ${area('textAr', t('fieldRoomTextAr'), r.textAr, 3)}
      ${area('textEn', t('fieldRoomTextEn'), r.textEn, 3)}
    </div>
    ${orderedWorkPicker(r.workIds || [])}
    ${area('videos', t('fieldRoomVideos'), videoText, 2)}
    <p class="block-note">${isAr() ? 'سطر لكل فيديو: العنوان | Title | media/…/file.mp4 | media/…/poster.jpg' : 'One line per video: label | Title | media/…/file.mp4 | media/…/poster.jpg'}</p>
  `;
  const dlg = openDialog({
    title: existing ? t('editRoom') : t('addRoom').replace('+ ', ''),
    body,
    onSubmit: async (form) => {
      const v = (n) => (form.querySelector(`[name="${n}"]`) || {}).value || '';
      const titleAr = v('titleAr').trim();
      const titleEn = v('titleEn').trim();
      if (!titleAr && !titleEn) { toast(t('required')); return false; }
      const chosen = Array.from(form.querySelectorAll('[data-chosen] li[data-id]')).map((li) => li.dataset.id);
      const rec = {
        ...r,
        titleAr, titleEn,
        textAr: v('textAr').trim(), textEn: v('textEn').trim(),
        workIds: chosen,
        photoIds: r.photoIds || [],
        editionId: r.editionId || '',
        videos: parseVideos(v('videos')),
        order: r.order || state.rooms.length + 1,
      };
      if (!rec.id) rec.id = uid('rm');
      await put('rooms', rec);
      for (const w of state.works) {
        const inRoom = chosen.includes(w.id);
        const had = (w.roomIds || []).includes(rec.id);
        if (inRoom !== had) {
          const ids = (w.roomIds || []).filter((x) => x !== rec.id);
          if (inRoom) ids.push(rec.id);
          await put('works', { ...w, roomIds: ids });
        }
      }
      await loadAll();
      toast(t('saved'));
      go(`/room/${rec.id}`);
      render();
      return true;
    },
  });
  wireOrderedPicker(dlg);
}

/* ----------------------------------------------------------- photos: add */

function openPhotoDialog(editionId) {
  const body = `
    <div class="field">
      <label for="f-files">${t('addPhoto')}</label>
      <div class="upload">
        <input id="f-files" type="file" accept="image/*" multiple />
        <p style="margin:6px 0 0;font-size:.8rem">${isAr() ? 'تُضغط الصور في هذا الجهاز قبل الحفظ.' : 'Photographs are compressed on this device before they are stored.'}</p>
      </div>
    </div>
    <div id="photoRows"></div>
  `;
  const dlg = openDialog({
    title: t('addPhoto').replace('+ ', ''),
    body,
    submitLabel: t('add'),
    onSubmit: async (form) => {
      const files = Array.from((form.querySelector('#f-files') || {}).files || []);
      if (!files.length) { toast(t('required')); return false; }
      for (let i = 0; i < files.length; i++) {
        const cap = (form.querySelector(`[name="cap${i}"]`) || {}).value || '';
        await savePhotoFile(files[i], editionId, isAr() ? cap : '', isAr() ? '' : cap);
      }
      await loadAll();
      toast(t('photoAdded'));
      render();
      return true;
    },
  });
  const filesInput = dlg.querySelector('#f-files');
  filesInput.addEventListener('change', () => {
    const rows = dlg.querySelector('#photoRows');
    const files = Array.from(filesInput.files || []);
    rows.innerHTML = files.map((f, i) => `<div class="field">
      <label for="f-cap${i}">${esc(f.name)}</label>
      <input id="f-cap${i}" type="text" name="cap${i}" placeholder="${t('fieldCaptionAr')}" />
    </div>`).join('');
  });
}

/* ---------------------------------------------------------- forms: series */

function openSeriesForm() {
  const s = state.series;
  const body = `
    <div class="two-col">
      ${input('titleAr', t('fieldTitleAr'), s.titleAr)}
      ${input('titleEn', t('fieldTitleEn'), s.titleEn)}
    </div>
    ${input('latin', isAr() ? 'الاسم اللاتيني' : 'Latin name', s.latin || '')}
    ${input('contact', t('fieldContact'), s.contact || '')}
    <div class="two-col">
      ${input('artistAr', t('fieldArtistAr'), s.artistAr || '')}
      ${input('artistEn', t('fieldArtistEn'), s.artistEn || '')}
    </div>
    <div class="two-col">
      ${area('blurbAr', t('fieldBlurbAr'), s.blurbAr, 4)}
      ${area('blurbEn', t('fieldBlurbEn'), s.blurbEn, 4)}
    </div>
  `;
  openDialog({
    title: t('editSeries'),
    body,
    onSubmit: async (form) => {
      const v = (n) => (form.querySelector(`[name="${n}"]`) || {}).value || '';
      const rec = {
        k: 'series',
        titleAr: v('titleAr').trim(), titleEn: v('titleEn').trim(),
        latin: v('latin').trim(),
        contact: v('contact').trim(),
        artistAr: v('artistAr').trim(), artistEn: v('artistEn').trim(),
        blurbAr: v('blurbAr').trim(), blurbEn: v('blurbEn').trim(),
      };
      await put('meta', rec);
      await loadAll();
      toast(t('saved'));
      render();
      return true;
    },
  });
}

/* --------------------------------------------------------------- deletes */

async function deleteEdition(id) {
  const e = editionById(id);
  if (!e) return;
  for (const s of state.songs.filter((x) => x.editionId === id)) await del('songs', s.id);
  for (const w of state.works.filter((x) => x.editionId === id)) {
    if (w.photoId) { await del('photos', w.photoId); forgetPhotoURLs(w.photoId); }
    await del('works', w.id);
  }
  for (const p of state.photos.filter((x) => x.editionId === id)) {
    await del('photos', p.id); forgetPhotoURLs(p.id);
  }
  await del('editions', id);
  await loadAll();
  toast(t('deleted'));
  go('/');
  render();
}

async function deleteSong(id) {
  const s = state.songs.find((x) => x.id === id);
  if (!s) return;
  await del('songs', id);
  await loadAll();
  toast(t('deleted'));
  render();
}

async function deleteWork(id) {
  const w = state.works.find((x) => x.id === id);
  if (!w) return;
  if (w.photoId) { await del('photos', w.photoId); forgetPhotoURLs(w.photoId); }
  await del('works', id);
  await loadAll();
  toast(t('deleted'));
  render();
}

async function deleteRoom(id) {
  for (const w of state.works) {
    if ((w.roomIds || []).includes(id)) {
      await put('works', { ...w, roomIds: w.roomIds.filter((x) => x !== id) });
    }
  }
  await del('rooms', id);
  await loadAll();
  toast(t('deleted'));
  go('/works');
  render();
}

async function deletePhoto(id) {
  await del('photos', id);
  forgetPhotoURLs(id);
  await loadAll();
  toast(t('deleted'));
  render();
}

async function deletePerson(id) {
  for (const e of state.editions) {
    const touched = ['honouredIds', 'circleIds', 'bandLeaderIds', 'bandMemberIds', 'speakerIds']
      .some((k) => (e[k] || []).includes(id));
    if (touched) {
      const rec = { ...e };
      for (const k of ['honouredIds', 'circleIds', 'bandLeaderIds', 'bandMemberIds', 'speakerIds']) {
        rec[k] = (rec[k] || []).filter((x) => x !== id);
      }
      await put('editions', rec);
    }
  }
  for (const s of state.songs) {
    if (s.composerId === id || s.lyricistId === id || s.performerId === id) {
      const rec = { ...s };
      if (rec.composerId === id) rec.composerId = '';
      if (rec.lyricistId === id) rec.lyricistId = '';
      if (rec.performerId === id) rec.performerId = '';
      await put('songs', rec);
    }
  }
  for (const w of state.works) {
    if ((w.personIds || []).includes(id)) {
      await put('works', { ...w, personIds: w.personIds.filter((x) => x !== id) });
    }
  }
  const p = personById(id);
  if (p && p.photoId) { await del('photos', p.photoId); forgetPhotoURLs(p.photoId); }
  await del('people', id);
  await loadAll();
  toast(t('deleted'));
  go('/people');
  render();
}

/* ------------------------------------------------------- export / import */

function download(blob, filename) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

async function dataURLToBlob(dataUrl) {
  const res = await fetch(dataUrl);
  return res.blob();
}

async function exportArchive() {
  const photos = [];
  for (const p of state.photos) {
    photos.push({
      id: p.id, editionId: p.editionId, captionAr: p.captionAr, captionEn: p.captionEn,
      w: p.w, h: p.h, createdAt: p.createdAt,
      dataUrl: await blobToDataURL(p.blob),
      thumbUrl: p.thumb ? await blobToDataURL(p.thumb) : '',
    });
  }
  const payload = {
    app: 'sout-w-soura-archive', version: 1, exportedAt: new Date().toISOString(),
    series: state.series, people: state.people, editions: state.editions,
    songs: state.songs, works: state.works, rooms: state.rooms, photos,
  };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  download(blob, `sout-w-soura-${new Date().toISOString().slice(0, 10)}.json`);
  toast(t('exported'));
}

function downloadDraft() {
  const d = state.draft;
  if (!d) return;
  const payload = {
    app: 'sout-w-soura-archive', version: 1, exportedAt: d.at || new Date().toISOString(),
    series: d.series, people: d.people, editions: d.editions, songs: d.songs,
    works: d.works, rooms: d.rooms,
    photos: (d.photos || []).map((ph) => ({ ...ph, blob: undefined })),
  };
  download(new Blob([JSON.stringify(payload)], { type: 'application/json' }), `sout-w-soura-draft-${String(d.at || '').slice(0, 10)}.json`);
}

async function discardDraft() {
  await del('meta', 'draft');
  state.draft = null;
  render();
}

async function importArchive(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch (e) { toast(t('failed')); return; }
  if (!data || data.app !== 'sout-w-soura-archive') { toast(t('failed')); return; }
  confirmDialog(t('importWarning'), async () => {
    for (const store of ['people', 'editions', 'songs', 'works', 'rooms', 'photos']) await clearStore(store);
    await put('meta', data.series || SEED.series);
    for (const p of data.people || []) await put('people', p);
    for (const e of data.editions || []) await put('editions', e);
    for (const s of data.songs || []) await put('songs', s);
    for (const w of data.works || []) await put('works', w);
    for (const r of data.rooms || []) await put('rooms', r);
    for (const ph of data.photos || []) {
      const rec = { ...ph };
      delete rec.dataUrl; delete rec.thumbUrl;
      if (ph.dataUrl) rec.blob = await dataURLToBlob(ph.dataUrl);
      if (ph.thumbUrl) rec.thumb = await dataURLToBlob(ph.thumbUrl);
      await put('photos', rec);
    }
    for (const url of state.urls.values()) URL.revokeObjectURL(url);
    state.urls.clear();
    await loadAll();
    toast(t('imported'));
    render();
  });
}

function playVideo(btn) {
  const card = btn.closest('.video-card');
  if (!card) return;
  const src = card.dataset.src;
  const poster = card.dataset.poster || '';
  card.innerHTML = `<video controls autoplay playsinline preload="metadata"${poster ? ` poster="${esc(poster)}"` : ''}><source src="${esc(src)}" type="video/mp4" />${esc(t('videoNoSupport'))}</video>`;
}

/* --------------------------------------------------------------- actions */

function wireShell() {
  $('#langBtn').addEventListener('click', () => {
    setLang(isAr() ? 'en' : 'ar');
    localStorage.setItem('sws-lang', getLang());
    applyLang();
    render();
  });
  $('#menuBtn').addEventListener('click', () => {
    const nav = $('#nav');
    const open = nav.classList.toggle('open');
    $('#menuBtn').setAttribute('aria-expanded', String(open));
  });
  $('#addEditionBtn').addEventListener('click', () => openEditionForm(null));

  document.addEventListener('click', async (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    const id = el.dataset.id;
    if (act === 'add-edition') { ev.preventDefault(); openEditionForm(null); }
    else if (act === 'edit-edition') { openEditionForm(id); }
    else if (act === 'del-edition') {
      const e = editionById(id);
      confirmDialog(isAr() ? `حذف «${editionTitle(e)}» وكل أغانيها ولوحاتها وصورها؟` : `Delete "${editionTitle(e)}" with its songs, paintings and photographs?`,
        () => deleteEdition(id));
    }
    else if (act === 'add-song') { openSongForm(id); }
    else if (act === 'edit-song') {
      const s = state.songs.find((x) => x.id === id);
      if (s) openSongForm(s.editionId, id);
    }
    else if (act === 'del-song') {
      const s = state.songs.find((x) => x.id === id);
      confirmDialog(isAr() ? `حذف الأغنية «${s ? (s.titleAr || s.titleEn) : ''}»؟` : `Delete the song "${s ? (s.titleEn || s.titleAr) : ''}"?`, () => deleteSong(id));
    }
    else if (act === 'add-work') { openWorkForm({ editionId: id || '', roomId: el.dataset.room || '' }); }
    else if (act === 'edit-work') { openWorkForm({ workId: id }); }
    else if (act === 'add-room') { openRoomForm(null); }
    else if (act === 'edit-room') { openRoomForm(id); }
    else if (act === 'del-room') {
      const r = roomById(id);
      confirmDialog(isAr() ? `حذف قاعة «${roomTitle(r)}»؟ اللوحات تبقى في الأرشيف.` : `Delete the room "${roomTitle(r)}"? The paintings stay in the archive.`, () => deleteRoom(id));
    }
    else if (act === 'play-video') { playVideo(el); }
    else if (act === 'del-work') { confirmDialog(t('del') + '?', () => deleteWork(id)); }
    else if (act === 'add-photos') { openPhotoDialog(id); }
    else if (act === 'del-photo') { confirmDialog(t('del') + '?', () => deletePhoto(id)); }
    else if (act === 'zoom-photo') {
      const p = photoById(id);
      if (p) {
        const cap = (isAr() ? (p.captionAr || p.captionEn) : (p.captionEn || p.captionAr)) || t('photos');
        const note = isAr() ? (p.noteAr || p.noteEn) : (p.noteEn || p.noteAr);
        openDialog({
          title: cap,
          body: `<img src="${photoURL(id, false)}" alt="${esc(p.altAr || cap)}" style="width:100%;border-radius:6px" />
            ${note ? `<p class="block-note" style="margin-top:10px">${esc(note)}</p>` : ''}
            ${p.credit ? `<p class="block-note">${esc(p.credit)}</p>` : ''}`,
          submitLabel: t('cancel'),
          onSubmit: async () => true,
        });
      }
    }
    else if (act === 'add-person') { openPersonForm(null); }
    else if (act === 'edit-person') { openPersonForm(id); }
    else if (act === 'edit-series') { openSeriesForm(); }
    else if (act === 'export') { exportArchive(); }
    else if (act === 'draft-download') { downloadDraft(); }
    else if (act === 'draft-discard') { discardDraft(); }
    else if (act === 'print') { window.print(); }
  });

  document.addEventListener('change', async (ev) => {
    if (ev.target.id === 'importFile' && ev.target.files && ev.target.files[0]) {
      await importArchive(ev.target.files[0]);
      ev.target.value = '';
    }
  });

  window.addEventListener('popstate', render);

  document.addEventListener('click', (ev) => {
    const a = ev.target.closest('a[href]');
    if (!a) return;
    if (a.target && a.target !== '_self') return;
    if (a.hasAttribute('download')) return;
    const href = a.getAttribute('href') || '';
    if (href.startsWith('#/')) {
      ev.preventDefault();
      go(href.slice(1));
      return;
    }
    if (!href.startsWith(BASE + '/')) return;
    ev.preventDefault();
    go(href.slice(BASE.length));
  });
}

/* ------------------------------------------------------------------ init */

async function init() {
  const saved = localStorage.getItem('sws-lang');
  setLang(saved || 'ar');
  applyLang();
  await openDB();
  await loadArchive();
  await loadAll();
  wireShell();
  if (location.hash.startsWith('#/')) {
    try { history.replaceState({}, '', U(location.hash.slice(1))); } catch (e) {}
  }
  render();
}

init().catch((err) => {
  console.error(err);
  const view = $('#view');
  if (view) view.innerHTML = `<div class="wrap"><div class="empty"><p class="empty-title">${t('failed')}</p><p>${esc(String(err && err.message || err))}</p></div></div>`;
});

/* ---------------------------------------------------------------- rooms */

function plate(w, link = true) {
  const ph = w.photoId ? photoById(w.photoId) : null;
  const img = w.photoId
    ? `<img src="${photoURL(w.photoId, false)}" alt="${esc(workTitle(w))}" loading="lazy" />`
    : `<span class="pl-none">${isAr() ? 'لا صورة' : 'no photograph'}</span>`;
  /* A crop is shown at its own pixel width and never stretched: the
     photographs came from a phone and some works are small in them. */
  /* the plate carries the frame and the mat, so its cap is the photograph's
     own width plus the 42px of frame the CSS draws around it */
  const natW = ph && ph.w ? ` style="max-width:${ph.w + 42}px"` : '';
  const meta = [isAr() ? w.mediumAr : w.mediumEn, w.dimensions, w.year ? num(w.year) : ''].filter(Boolean).join(' · ');
  const title = workTitle(w);
  const inner = `<div class="pl-img">${img}</div>
    <div class="pl-cap">
      ${title ? `<span class="pl-title">${esc(title)}</span>` : ''}
      ${meta ? `<span class="pl-meta">${esc(meta)}</span>` : ''}
    </div>`;
  const cls = `plate${w.wide ? ' pl-wide' : ''}`;
  return link ? `<a class="${cls}"${natW} href="#/work/${w.id}">${inner}</a>` : `<div class="${cls}"${natW}>${inner}</div>`;
}

/* A photograph whose pixel size is not recorded still must never be stretched:
   read its real width from the image itself and cap the plate at that. */
function fitPlates(root) {
  (root || document).querySelectorAll('.gallery-works > .plate').forEach((a) => {
    if (a.style.maxWidth) return;
    const img = a.querySelector('img');
    if (!img) return;
    const apply = () => { if (img.naturalWidth) a.style.maxWidth = `${img.naturalWidth + 42}px`; };
    if (img.complete && img.naturalWidth) apply();
    else img.addEventListener('load', apply, { once: true });
  });
}

function viewRooms() {
  const rooms = state.rooms.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  const cards = rooms.map((r) => {
    const works = roomWorks(r);
    const cover = works.find((w) => w.photoId) || works[0];
    const coverImg = cover && cover.photoId
      ? `<img src="${photoURL(cover.photoId, true)}" alt="" loading="lazy" />`
      : `<span class="rc-empty">${esc(t('noWorksInRoom'))}</span>`;
    const videos = (r.videos || []).filter((v) => v && v.src).length;
    return `<a class="room-card" href="#/room/${r.id}">
      <div class="rc-cover">${coverImg}</div>
      <div class="rc-body">
        <span class="rc-title">${esc(roomTitle(r))}</span>
        <span class="rc-meta">${num(works.length)} ${t('paintingsCount')}${videos ? ` · ${num(videos)} ${t('videos')}` : ''}</span>
        ${roomText(r) ? `<span class="rc-text">${esc(roomText(r))}</span>` : ''}
      </div>
    </a>`;
  }).join('');

  const loose = state.works.filter((w) => !(w.roomIds || []).length);
  const looseHtml = loose.length ? `<section class="block">
    <div class="block-head"><h2>${t('standaloneWorks')}</h2><span class="count">${num(loose.length)}</span></div>
    <div class="gallery gallery-works">${loose.map((w) => plate(w)).join('')}</div>
  </section>` : '';

  return `<div class="wrap">
    <div class="page-head">
      <div class="grow">
        <p class="eyebrow">${t('series')}</p>
        <h1>${t('worksTitle')}</h1>
        <p class="hero-blurb" style="margin-top:10px">${t('worksBlurb')}</p>
      </div>
      <div class="head-actions">
        <button class="btn btn-accent" data-act="add-room">${t('addRoom')}</button>
        <button class="btn" data-act="add-work">${t('addWork')}</button>
      </div>
    </div>
    ${rooms.length ? `<div class="rooms-grid">${cards}</div>`
      : `<div class="empty"><p class="empty-title">${t('noRooms')}</p><p>${t('noRoomsBody')}</p>
         <button class="btn btn-accent" data-act="add-room">${t('addRoom')}</button></div>`}
    ${looseHtml}
  </div>`;
}

function videoBlock(videos) {
  const list = (videos || []).filter((v) => v && v.src);
  if (!list.length) return '';
  return `<section class="video-block">
    <div class="block-head"><h2>${t('videos')}</h2><span class="count">${num(list.length)}</span></div>
    ${list.map((v) => {
      const title = isAr() ? (v.titleAr || v.titleEn) : (v.titleEn || v.titleAr);
      return `<div class="video-card" data-src="${esc(v.src)}" data-poster="${esc(v.poster || '')}">
        ${v.poster ? `<img class="vc-poster" src="${esc(v.poster)}" alt="" loading="lazy" />` : ''}
        <button type="button" class="vc-play" data-act="play-video"><span>▶ ${t('playVideo')}</span></button>
      </div>
      ${title ? `<p class="video-title">${esc(title)}</p>` : ''}`;
    }).join('')}
    <p class="block-note">${t('videoLazy')}</p>
  </section>`;
}

function viewRoom(id) {
  const r = roomById(id);
  if (!r) return notFound();
  const works = roomWorks(r);
  const roomPhotos = (r.photoIds || []).map(photoById).filter(Boolean);
  const evening = r.editionId ? editionById(r.editionId) : null;
  return `<div class="wrap">
    <div class="crumb"><a href="#/works">← ${t('worksTitle')}</a><span aria-hidden="true">/</span><span>${esc(roomTitle(r))}</span></div>
    <div class="room-hero">
      <h1>${esc(roomTitle(r))}</h1>
      ${(isAr() ? r.titleEn : r.titleAr) ? `<p class="ed-latin">${esc(isAr() ? (r.titleEn || '') : (r.titleAr || ''))}</p>` : ''}
      ${roomText(r) ? `<p class="room-text">${esc(roomText(r))}</p>` : ''}
      <div class="head-actions" style="margin-top:18px">
        ${evening ? `<a class="btn" href="#/edition/${evening.id}">${esc(editionTitle(evening))}</a>` : ''}
        <a class="btn" href="#/print/room/${r.id}">${t('printRoomPack')}</a>
        <button class="btn" data-act="edit-room" data-id="${r.id}">${t('editRoom')}</button>
        <button class="btn btn-danger" data-act="del-room" data-id="${r.id}">${t('deleteRoom')}</button>
      </div>
    </div>

    <section class="block">
      <div class="block-head">
        <h2>${t('paintings')}</h2>
        ${works.length ? `<span class="count">${num(works.length)}</span>` : ''}
        <span class="grow"></span>
        <button class="btn btn-sm" data-act="add-work" data-room="${r.id}">${t('addWork')}</button>
      </div>
      ${works.length ? `<div class="gallery gallery-works">${works.map((w) => plate(w)).join('')}</div>`
        : `<div class="empty"><p class="empty-title">${t('noWorksInRoom')}</p><p>${t('noWorksBody')}</p>
           <button class="btn btn-accent" data-act="add-work" data-room="${r.id}">${t('addWork')}</button></div>`}
    </section>

    ${roomPhotos.length ? `<section class="block">
      <div class="block-head"><h2>${t('photos')}</h2><span class="count">${num(roomPhotos.length)}</span></div>
      <div class="photo-grid">${roomPhotos.map(photoCard).join('')}</div>
    </section>` : ''}

    ${videoBlock(r.videos)}
  </div>`;
}

function viewWork(id) {
  const w = workById(id);
  if (!w) return notFound();
  const rooms = (w.roomIds || []).map(roomById).filter(Boolean);
  const heading = workTitle(w) || (rooms.length ? roomTitle(rooms[0]) : t('worksTitle'));
  const ed = w.editionId ? editionById(w.editionId) : null;
  const meta = [isAr() ? w.mediumAr : w.mediumEn, w.dimensions, w.year ? num(w.year) : ''].filter(Boolean).join(' · ');
  const note = isAr() ? (w.noteAr || '') : '';
  const people = (w.personIds || []).map(personById).filter(Boolean);
  return `<div class="wrap">
    <div class="crumb"><a href="#/works">← ${t('worksTitle')}</a><span aria-hidden="true">/</span><span>${esc(heading)}</span></div>
    <figure class="work-figure">
      ${w.photoId ? `<div class="work-frame"${(photoById(w.photoId) || {}).w ? ` style="max-width:${(photoById(w.photoId) || {}).w + 46}px"` : ''}><img src="${photoURL(w.photoId, false)}" alt="${esc(workTitle(w))}" /></div>` : `<div class="empty">${t('noPhotos')}</div>`}
      <figcaption class="work-caption">
        ${workTitle(w) ? `<div class="wc-title">${esc(workTitle(w))}</div>` : ''}
        ${meta ? `<div class="wc-meta">${esc(meta)}</div>` : ''}
        ${people.length ? `<div class="wc-meta">${people.map((p) => `<a href="#/person/${p.id}">${esc(personName(p))}</a>`).join(' · ')}</div>` : ''}
        ${note ? `<p class="wc-note">${esc(note)}</p>` : ''}
        ${(rooms.length || ed) ? `<div class="wc-meta" style="margin-top:10px">${t('belongsTo')}:
          ${rooms.map((r) => `<a href="#/room/${r.id}">${esc(roomTitle(r))}</a>`).join(' · ')}
          ${ed ? `<a href="#/edition/${ed.id}">${esc(editionTitle(ed))}</a>` : ''}</div>` : ''}
        <div class="head-actions" style="margin-top:16px">
          <button class="btn" data-act="edit-work" data-id="${w.id}">${t('editWork')}</button>
          <button class="btn btn-danger" data-act="del-work" data-id="${w.id}">${t('del')}</button>
        </div>
        ${contactLine()}
      </figcaption>
    </figure>
  </div>`;
}

function contactLine() {
  const c = state.series && state.series.contact;
  if (!c) return '';
  return `<p class="wc-meta" style="margin-top:18px">${t('contactLine')}: ${esc(c)}</p>`;
}
