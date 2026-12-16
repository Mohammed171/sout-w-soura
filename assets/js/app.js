/* أرشيف صوت وصورة · Sout w Soura archive
   A static archive that lives entirely in the browser.
   No build step, no server, no dependencies. */

import { haystack, match } from './normalize.js';
import { openDB, getAll, getOne, put, del, uid, clearStore } from './db.js';
import { SEED, SEED_VERSION } from './seed.js';
import { t, tx, setLang, getLang, MONTHS_AR, MONTHS_EN } from './i18n.js';
import { renderPack } from './print.js';

/* --------------------------------------------------------------- state */

const state = {
  series: null,
  people: [],
  editions: [],
  songs: [],
  works: [],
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
  const blob = (thumb && p.thumb) ? p.thumb : p.blob;
  if (!blob) return '';
  const url = URL.createObjectURL(blob);
  state.urls.set(key, url);
  return url;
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

async function seedIfNeeded() {
  const seeded = await getOne('meta', 'seed');
  if (!seeded) {
    await put('meta', SEED.series);
    for (const p of SEED.people) await put('people', p);
    for (const e of SEED.editions) await put('editions', e);
    await put('meta', { k: 'seed', v: SEED_VERSION, at: new Date().toISOString() });
    return;
  }
  if ((seeded.v || 1) < SEED_VERSION) {
    const series = await getOne('meta', 'series');
    // Only fills a blank the person left blank; never overwrites what he typed.
    if (series && !series.artistAr && SEED.series.artistAr) {
      await put('meta', { ...series, artistAr: SEED.series.artistAr });
    }
    await put('meta', { k: 'seed', v: SEED_VERSION, at: new Date().toISOString() });
  }
}

async function loadAll() {
  const [series, people, editions, songs, works, photos] = await Promise.all([
    getOne('meta', 'series'), getAll('people'), getAll('editions'),
    getAll('songs'), getAll('works'), getAll('photos'),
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
  state.works = works;
  state.photos = photos;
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
  for (const w of state.works) {
    const ed = editionById(w.editionId);
    add({ type: 'work', id: w.id, route: `#/edition/${w.editionId}`, titleAr: w.titleAr, titleEn: w.titleEn, subAr: ed ? editionTitle(ed) : '', subEn: ed ? (ed.titleEn || '') : '' },
      [w.titleAr, w.titleEn, w.mediumAr, w.mediumEn, w.noteAr, ed ? ed.titleAr : '', ed ? ed.titleEn : '']);
  }
  state.index = items;
}

function searchIndex(q) {
  const out = { edition: [], person: [], song: [], work: [] };
  if (!q.trim()) return out;
  for (const item of state.index) {
    if (match(item.hay, q)) out[item.type].push(item);
  }
  return out;
}

/* --------------------------------------------------------------- shell */

function applyLang() {
  const ar = isAr();
  document.documentElement.lang = ar ? 'ar' : 'en';
  document.documentElement.dir = ar ? 'rtl' : 'ltr';
  $('#langBtn').textContent = ar ? 'EN' : 'ع';
  $('#langBtn').setAttribute('aria-label', ar ? 'Switch to English' : 'التبديل إلى العربية');
  $('#addEditionBtn').textContent = t('addEdition');
  $('#menuBtn').setAttribute('aria-label', t('menu'));
  const navLabels = { home: t('navEditions'), people: t('navPeople'), search: t('navSearch'), data: t('navData') };
  $$('#nav a').forEach((a) => { a.textContent = navLabels[a.dataset.nav]; });
  $$('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.title = ar ? 'أرشيف صوت وصورة · Sout w Soura Archive' : 'Sout w Soura Archive · أرشيف صوت وصورة';
}

/* --------------------------------------------------------------- router */

function currentRoute() {
  const raw = location.hash.replace(/^#/, '');
  const path = raw.split('?')[0];
  return path.split('/').filter(Boolean);
}

function routeQuery() {
  const raw = location.hash.replace(/^#/, '');
  const qs = raw.split('?')[1] || '';
  return new URLSearchParams(qs);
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
  else if (seg[0] === 'people') { setActiveNav('people'); view.innerHTML = viewPeople(); }
  else if (seg[0] === 'person' && seg[1]) { setActiveNav('people'); view.innerHTML = viewPerson(seg[1]); }
  else if (seg[0] === 'search') { setActiveNav('search'); view.innerHTML = viewSearch(); wireSearch(); }
  else if (seg[0] === 'data') { setActiveNav('data'); view.innerHTML = viewData(); }
  else if (seg[0] === 'print' && seg[1]) { setActiveNav(''); view.innerHTML = renderPack(seg[1], state, { t, tx, isAr, num, esc, fmtDate, editionTitle, editionSub, personName, personNameOther, photoURL }); }
  else { view.innerHTML = notFound(); }
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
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
  </div>`;
}

/* -------------------------------------------------------------- edition */

function viewEdition(id) {
  const e = editionById(id);
  if (!e) return notFound();
  const ar = isAr();
  const songs = state.songs.filter((s) => s.editionId === e.id).sort((a, b) => (a.order || 0) - (b.order || 0));
  const works = state.works.filter((w) => w.editionId === e.id);
  const photos = state.photos.filter((p) => p.editionId === e.id);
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

  const photoCards = photos.map((p) => {
    const cap = ar ? (p.captionAr || p.captionEn) : (p.captionEn || p.captionAr);
    return `<figure class="photo">
      <img src="${photoURL(p.id, true)}" alt="${esc(cap || '')}" data-act="zoom-photo" data-id="${p.id}" loading="lazy" />
      <button class="del" data-act="del-photo" data-id="${p.id}" aria-label="${t('del')}">✕</button>
      ${cap ? `<figcaption class="cap">${esc(cap)}</figcaption>` : ''}
    </figure>`;
  }).join('');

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
        ${fact(t('familySpoke'), (speakersNote || speakers.length)
          ? `${speakers.map((p) => `<a href="#/person/${p.id}">${esc(personName(p))}</a>`).join('، ')}${speakersNote ? (speakers.length ? '<br>' : '') + esc(speakersNote) : ''}`
          : '')}
      </dl></aside>
    </div>

    ${note ? `<p class="block-note" style="margin-top:22px">${esc(note)}</p>` : ''}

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
  const total = res.edition.length + res.person.length + res.song.length + res.work.length;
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
  host.innerHTML = group(t('groupEditions'), res.edition) + group(t('groupPeople'), res.person)
    + group(t('groupSongs'), res.song) + group(t('groupWorks'), res.work);
}

function wireSearch() {
  const input = $('#q');
  if (!input) return;
  renderSearchResults(input.value);
  let timer = null;
  input.addEventListener('input', () => {
    state.query = input.value;
    history.replaceState(null, '', `#/search${input.value ? '?q=' + encodeURIComponent(input.value) : ''}`);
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
        ${stat(t('photos'), state.photos.length)}
      </div>
    </div>

    <div class="data-card">
      <h2>${t('seriesEdit')}</h2>
      <p>${esc(isAr() ? (s.blurbAr || '') : (s.blurbEn || ''))}</p>
      <div class="row"><button class="btn" data-act="edit-series">${t('editSeries')}</button></div>
    </div>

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
      location.hash = `#/edition/${rec.id}`;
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

async function openWorkForm(editionId, workId) {
  const existing = workId ? state.works.find((w) => w.id === workId) : null;
  const w = existing || {
    editionId, titleAr: '', titleEn: '', mediumAr: '', mediumEn: '', dimensions: '', year: '',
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
        editionId,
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
        const ph = await savePhotoFile(file[0], editionId, '', '');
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
  location.hash = '#/';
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
  location.hash = '#/people';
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
    songs: state.songs, works: state.works, photos,
  };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  download(blob, `sout-w-soura-${new Date().toISOString().slice(0, 10)}.json`);
  toast(t('exported'));
}

async function importArchive(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch (e) { toast(t('failed')); return; }
  if (!data || data.app !== 'sout-w-soura-archive') { toast(t('failed')); return; }
  confirmDialog(t('importWarning'), async () => {
    for (const store of ['people', 'editions', 'songs', 'works', 'photos']) await clearStore(store);
    await put('meta', data.series || SEED.series);
    for (const p of data.people || []) await put('people', p);
    for (const e of data.editions || []) await put('editions', e);
    for (const s of data.songs || []) await put('songs', s);
    for (const w of data.works || []) await put('works', w);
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
    else if (act === 'add-work') { openWorkForm(id); }
    else if (act === 'edit-work') {
      const w = state.works.find((x) => x.id === id);
      if (w) openWorkForm(w.editionId, id);
    }
    else if (act === 'del-work') { confirmDialog(t('del') + '?', () => deleteWork(id)); }
    else if (act === 'add-photos') { openPhotoDialog(id); }
    else if (act === 'del-photo') { confirmDialog(t('del') + '?', () => deletePhoto(id)); }
    else if (act === 'zoom-photo') {
      const p = photoById(id);
      if (p) {
        openDialog({
          title: (isAr() ? (p.captionAr || p.captionEn) : (p.captionEn || p.captionAr)) || t('photos'),
          body: `<img src="${photoURL(id, false)}" alt="" style="width:100%;border-radius:6px" />`,
          submitLabel: t('cancel'),
          onSubmit: async () => true,
        });
      }
    }
    else if (act === 'add-person') { openPersonForm(null); }
    else if (act === 'edit-person') { openPersonForm(id); }
    else if (act === 'edit-series') { openSeriesForm(); }
    else if (act === 'export') { exportArchive(); }
    else if (act === 'print') { window.print(); }
  });

  document.addEventListener('change', async (ev) => {
    if (ev.target.id === 'importFile' && ev.target.files && ev.target.files[0]) {
      await importArchive(ev.target.files[0]);
      ev.target.value = '';
    }
  });

  window.addEventListener('hashchange', render);
}

/* ------------------------------------------------------------------ init */

async function init() {
  const saved = localStorage.getItem('sws-lang');
  setLang(saved || 'ar');
  applyLang();
  await openDB();
  await seedIfNeeded();
  await loadAll();
  wireShell();
  render();
}

init().catch((err) => {
  console.error(err);
  const view = $('#view');
  if (view) view.innerHTML = `<div class="wrap"><div class="empty"><p class="empty-title">${t('failed')}</p><p>${esc(String(err && err.message || err))}</p></div></div>`;
});
