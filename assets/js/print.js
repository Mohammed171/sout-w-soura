/* The documentation pack: one evening as a printable A4 document.
   Cover, programme, the songs performed, the paintings, photographs.
   Printed from the browser dialog, so it also saves as PDF. */

export function renderPack(id, state, h) {
  const { t, isAr, num, esc, fmtDate, editionTitle, editionSub, personName, personNameOther, photoURL } = h;
  const e = state.editions.find((x) => x.id === id);
  if (!e) {
    return `<div class="wrap"><div class="empty"><p class="empty-title">${isAr() ? 'الليلة غير موجودة' : 'Evening not found'}</p>
      <a class="btn" href="#/">${t('backToArchive')}</a></div></div>`;
  }

  const songs = state.songs.filter((s) => s.editionId === e.id).sort((a, b) => (a.order || 0) - (b.order || 0));
  const works = state.works.filter((w) => w.editionId === e.id);
  const photos = state.photos.filter((p) => p.editionId === e.id);
  const byId = (pid) => state.people.find((p) => p.id === pid) || null;
  const venue = isAr() ? (e.venueAr || e.venueEn) : (e.venueEn || e.venueAr);
  const city = isAr() ? (e.cityAr || e.cityEn) : (e.cityEn || e.cityAr);
  const band = isAr() ? (e.bandAr || e.bandEn) : (e.bandEn || e.bandAr);
  const leaders = (e.bandLeaderIds || []).map(byId).filter(Boolean);
  const honoured = (e.honouredIds || []).map(byId).filter(Boolean);
  const circle = (e.circleIds || []).map(byId).filter(Boolean);
  const speakers = (e.speakerIds || []).map(byId).filter(Boolean);
  const speakersNote = isAr() ? (e.speakersNoteAr || e.speakersNoteEn) : (e.speakersNoteEn || e.speakersNoteAr);
  const paintingsNote = isAr() ? (e.paintingsNoteAr || e.paintingsNoteEn) : (e.paintingsNoteEn || e.paintingsNoteAr);
  const dateText = e.date && e.date.y ? fmtDate(e.date) : (isAr() ? 'لم يُحدد بعد' : 'not set yet');
  const seriesAr = state.series.titleAr || 'صوت وصورة';
  const seriesEn = state.series.titleEn || 'Sout w Soura';
  const artist = isAr() ? (state.series.artistAr || state.series.artistEn) : (state.series.artistEn || state.series.artistAr);

  const photoSheets = [];
  for (let i = 0; i < photos.length; i += 6) photoSheets.push(photos.slice(i, i + 6));
  const totalSheets = 3 + (works.length ? 1 : 0) + photoSheets.length;

  const head = (label, n) => `<div class="sheet-head"><span>${esc(seriesAr)} · ${esc(seriesEn)}</span><span>${esc(label)} · ${num(n)}</span></div>`;
  const foot = (n) => `<div class="sheet-foot"><span>${esc(editionTitle(e))}</span><span>${t('packPage')} ${num(n)} / ${num(totalSheets)}</span></div>`;

  /* ---- cover */
  const cover = `<section class="sheet sheet-cover">
    <div>
      <p class="cover-latin">${esc(seriesEn)} · ${esc(state.series.latin || '')}</p>
      <h1>${esc(isAr() ? (e.titleAr || e.titleEn) : (e.titleEn || e.titleAr))}</h1>
      <p class="cover-series">${esc(isAr() ? (e.titleEn || '') : (e.titleAr || ''))}<small>${esc(seriesAr)} — ${esc(seriesEn)}</small></p>
    </div>
    <div>
      <div class="cover-rule"></div>
      <dl class="cover-facts">
        <div><dt>${isAr() ? 'التاريخ' : 'Date'}</dt><dd>${esc(dateText)}</dd></div>
        <div><dt>${isAr() ? 'المكان' : 'Venue'}</dt><dd>${esc([venue, city].filter(Boolean).join(' · '))}</dd></div>
        <div><dt>${isAr() ? 'المُكرَّم' : 'Honoured'}</dt><dd>${honoured.map((p) => esc(personName(p))).join(' · ') || esc(isAr() ? 'لم يُسجَّل' : 'not recorded')}</dd></div>
        <div><dt>${isAr() ? 'الفرقة' : 'Band'}</dt><dd>${esc([band, leaders.map(personName).join('، ')].filter(Boolean).join(' — ')) || esc(isAr() ? 'لم تُسجَّل' : 'not recorded')}</dd></div>
      </dl>
    </div>
    <div class="cover-foot">
      <span>${esc(artist || '')}</span>
      <span>${t('packDocumented')}</span>
    </div>
  </section>`;

  /* ---- programme */
  const row = (label, value) => value ? `<li><span>${value}</span><span class="lab">${label}</span></li>` : '';
  const programme = `<section class="sheet">
    ${head(t('packProgramme'), 2)}
    <h2 class="st">${t('packProgramme')}</h2>
    <p class="st-sub">${esc(editionTitle(e))}${editionSub(e) ? ' — ' + esc(editionSub(e)) : ''}</p>
    <p class="lead">${esc(isAr() ? (state.series.blurbAr || state.series.blurbEn || '') : (state.series.blurbEn || state.series.blurbAr || ''))}</p>
    <ul class="pack-list">
      ${row(isAr() ? 'المُكرَّم' : 'Honoured', honoured.map((p) => `<bdi>${esc(personName(p))}</bdi>${personNameOther(p) ? ` <span class="en">${esc(personNameOther(p))}</span>` : ''}`).join('<br>'))}
      ${row(isAr() ? 'الدائرة' : 'Circle', circle.map((p) => `<bdi>${esc(personName(p))}</bdi>`).join('<br>'))}
      ${row(isAr() ? 'الفرقة' : 'Band', band ? esc(band) : '')}
      ${row(isAr() ? 'قائد الفرقة' : 'Band leader', leaders.map((p) => `<bdi>${esc(personName(p))}</bdi>`).join('<br>'))}
      ${row(isAr() ? 'من تحدث من العائلة' : 'Family who spoke', [speakers.map((p) => `<bdi>${esc(personName(p))}</bdi>`).join('<br>'), speakersNote ? esc(speakersNote) : ''].filter(Boolean).join('<br>'))}
      ${row(isAr() ? 'اللوحات' : 'Paintings', paintingsNote ? esc(paintingsNote) : '')}
      ${row(isAr() ? 'صحافة' : 'Press', (e.links || []).filter((l) => l && l.url).map((l) => esc(isAr() ? (l.labelAr || l.labelEn) : (l.labelEn || l.labelAr))).join(' · '))}
      ${row(isAr() ? 'العدد' : 'Counts', isAr()
        ? `${num(songs.length)} أغنية مسجَّلة · ${num(works.length)} لوحة مسجَّلة`
        : `${num(songs.length)} songs recorded · ${num(works.length)} paintings recorded`)}
    </ul>
    <p class="sheet-note">${isAr()
      ? 'الوثيقة تعرض ما هو مسجَّل في أرشيف صوت وصورة حتى تاريخ الطباعة. ما لم يُسجَّل بعد مكتوب صراحةً أنه غير مسجَّل، ولم يُقدَّر تقديراً.'
      : 'This document shows what is recorded in the Sout w Soura archive as of the printing date. Anything not yet recorded is marked as such rather than estimated.'}</p>
    ${foot(2)}
  </section>`;

  /* ---- songs */
  const songRows = songs.map((s, i) => {
    const comp = byId(s.composerId); const lyr = byId(s.lyricistId); const perf = byId(s.performerId);
    const arr = isAr() ? (s.arrangementAr || s.arrangementEn) : (s.arrangementEn || s.arrangementAr);
    const title = isAr() ? (s.titleAr || s.titleEn) : (s.titleEn || s.titleAr);
    const other = isAr() ? s.titleEn : s.titleAr;
    return `<tr>
      <td>${num(i + 1)}</td>
      <td class="title">${esc(title)}${other ? `<span class="en">${esc(other)}</span>` : ''}</td>
      <td>${comp ? esc(personName(comp)) : '—'}</td>
      <td>${lyr ? esc(personName(lyr)) : '—'}</td>
      <td>${perf ? esc(personName(perf)) : '—'}</td>
      <td>${s.year ? esc(s.year) : '—'}</td>
      <td>${arr ? esc(arr) : '—'}</td>
    </tr>`;
  }).join('');

  const songsSheet = `<section class="sheet">
    ${head(t('packSongs'), 3)}
    <h2 class="st">${t('packSongs')}</h2>
    <p class="st-sub">${esc(editionTitle(e))} · ${esc(dateText)}</p>
    ${songs.length ? `<table class="pack-table">
      <thead><tr>
        <th>#</th><th>${isAr() ? 'الأغنية' : 'Song'}</th><th>${isAr() ? 'تلحين' : 'Composer'}</th>
        <th>${isAr() ? 'كلمات' : 'Lyricist'}</th><th>${isAr() ? 'الأداء الأصلي' : 'Original performer'}</th>
        <th>${isAr() ? 'السنة' : 'Year'}</th><th>${isAr() ? 'توزيع الفرقة' : 'Band arrangement'}</th>
      </tr></thead><tbody>${songRows}</tbody></table>`
      : `<p class="lead">${t('packEmptySongs')}</p>`}
    ${foot(3)}
  </section>`;

  /* ---- paintings */
  const workCards = works.map((w) => {
    const title = isAr() ? (w.titleAr || w.titleEn) : (w.titleEn || w.titleAr);
    const other = isAr() ? w.titleEn : w.titleAr;
    const medium = isAr() ? (w.mediumAr || w.mediumEn) : (w.mediumEn || w.mediumAr);
    const status = { exhibited: t('exhibited'), gifted: t('gifted'), sold: t('sold') }[w.status] || '';
    const meta = [medium, w.dimensions, w.year].filter(Boolean).join(' · ');
    return `<div class="pack-work">
      <div class="pf">${w.photoId ? `<img src="${photoURL(w.photoId, true)}" alt="" />` : `<span style="font-size:8pt;color:#8a8271">${isAr() ? 'لا صورة' : 'no photograph'}</span>`}</div>
      <div class="pt">${esc(title || (isAr() ? 'بلا عنوان' : 'Untitled'))}</div>
      ${other ? `<div class="pm">${esc(other)}</div>` : ''}
      ${meta ? `<div class="pm">${esc(meta)}</div>` : ''}
      ${status ? `<div class="pm">${esc(status)}</div>` : ''}
    </div>`;
  }).join('');

  const worksSheet = works.length ? `<section class="sheet">
    ${head(t('packWorks'), 4)}
    <h2 class="st">${t('packWorks')}</h2>
    <p class="st-sub">${esc(editionTitle(e))}</p>
    ${paintingsNote ? `<p class="lead">${esc(paintingsNote)}</p>` : ''}
    <div class="pack-works">${workCards}</div>
    ${foot(4)}
  </section>` : '';

  /* ---- photographs */
  const photoSheetsHtml = photoSheets.map((chunk, idx) => `<section class="sheet">
    ${head(t('packPhotos'), 4 + (works.length ? 1 : 0) + idx)}
    <h2 class="st">${t('packPhotos')}</h2>
    <p class="st-sub">${esc(editionTitle(e))}</p>
    <div class="pack-photos">
      ${chunk.map((p) => {
        const cap = isAr() ? (p.captionAr || p.captionEn) : (p.captionEn || p.captionAr);
        return `<figure><img src="${photoURL(p.id, true)}" alt="" />${cap ? `<figcaption>${esc(cap)}</figcaption>` : ''}</figure>`;
      }).join('')}
    </div>
    ${foot(4 + (works.length ? 1 : 0) + idx)}
  </section>`).join('');

  const pageCount = 3 + (works.length ? 1 : 0) + photoSheets.length;

  return `<div class="pack-bar noprint">
    <a class="btn" href="#/edition/${e.id}">← ${t('backToArchive')}</a>
    <span class="grow"></span>
    <span class="pb-note">${t('packHint')}</span>
    <button class="btn btn-accent" data-act="print">${t('print')}</button>
  </div>
  <div class="pack">
    ${cover}
    ${programme}
    ${songsSheet}
    ${worksSheet}
    ${photoSheetsHtml}
  </div>`;
}
