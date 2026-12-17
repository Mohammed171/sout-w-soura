# أرشيف صوت وصورة · Sout w Soura archive

أرشيف ثنائي اللغة لأمسيات «صوت وصورة»: كل أمسية صانع أغنية مصري واحد، تغنّي الفرقة أغانيه، ويتحدث أفراد من عائلته عنه، وتُعلَّق لوحات محمد عبداللا لصاحب الليلة ودائرته ثم تُهدى إلى العائلة.

A bilingual archive for **Sout w Soura** («Visuals in Sounds»): concert evenings, one Egyptian songwriter at a time. The band performs that figure's songs, members of the family speak about them, and Mohamed Abdella's portraits of the figure and their circle hang in the room before going to the family as a gift.

**Live:** https://mohammed171.github.io/sout-w-soura/

![الصفحة الرئيسية](screenshots/home.png)

---

## ما في الأرشيف · What is in it

| | |
|---|---|
| **أمسيات** | صفحة لكل أمسية: العنوان، التاريخ، المكان، صاحب الليلة، الفرقة وقائدها، من تحدث من العائلة، اللوحات، الصور، والصحافة. |
| **أغانٍ** | داخل كل أمسية: العنوان، الأداء الأصلي، التلحين، الكلمات، السنة، وملاحظة عن توزيع الفرقة. |
| **أسماء** | صاحب الليلة، الملحّنون، الشعراء، أعضاء الفرقة — كل اسم كيان له صفحة تجمع كل ما يتصل به. |
| **بحث** | بحث عربي وإنجليزي يتجاهل الهمزات والتشكيل والتاء المربوطة: «ام كلثوم» تجد «أم كلثوم». |
| **وثيقة الطباعة** | وثيقة A4 لكل أمسية: غلاف، برنامج، الأغاني، اللوحات، الصور — تُطبع أو تُحفظ PDF من نافذة الطباعة. |
| **قاعات** | اللوحات مجموعة في قاعات: لكل قاعة عنوان ونص وترتيب للوحات وفيديو اختياري. واللوحة يمكن أن تقف وحدها أو تنتمي لقاعة أو لأمسية أو لهما معاً. |
| **تحرير** | إضافة وتعديل الأمسيات والأغاني والأسماء واللوحات والقاعات والصور من المتصفح، مع نسخ احتياطي JSON. |

Everything lives in the browser. There is no account, no server and no build step: open the page and work. Photographs are compressed on the device before they are stored.

![صفحة الأمسية](screenshots/edition.png)

---

## الأمسيات المسجَّلة · The evenings recorded

**١ · «روح الست» — أم كلثوم والناس حواليها**
مارس ٢٠٢٦ · مشكاة للثقافة والفن، القاهرة · فرقة حبايبنا بقيادة المايسترو ماجد سليمان.
دائرة الست: محمد القصبجي، أحمد رامي، زكريا أحمد، بيرم التونسي.
صحافة: [الأهرام أونلاين](https://english.ahram.org.eg/UI/Front/Inner.aspx?NewsContentID=564248).

**٢ · «سحر الغنا بصحبة بليغ وحمزة» — بليغ حمدي ومحمد حمزة**
٢٧ نوفمبر ٢٠٢٦ · القاهرة ٣٠، القاهرة. تحدث أفراد من عائلة بليغ حمدي وعائلة محمد حمزة.

**٣ · محمد عبد الوهاب — الليلة القادمة**
القاهرة ٣٠. العنوان والتاريخ لم يُحددا بعد.

---

## من أين جاءت البيانات · Where the data comes from

The seed in `assets/js/seed.js` holds only what Mohamed described about the two evenings that happened and the one that is coming: titles, dates, venues, the honoured figures, the band and its leader, the circle of the first evening, the families who spoke, and the Ahram Online link he supplied.

**Nothing was invented.** The setlists are not known to the archive, so every edition starts with **an empty song list**, ready to be filled. The paintings and the photographs start empty too: there are no stock images and no placeholder artwork anywhere in this repository.

If a fact is missing from a page, the page says so («لم يُسجَّل بعد» / "not recorded yet") instead of guessing.

---

## كيف تستخدمه · How to use it

1. **أمسية جديدة** — زر «+ أمسية» أعلى الصفحة. العنوان والتاريخ والمكان، ثم اختر صاحب الليلة والفرقة من قائمة الأسماء.
2. **أغنية** — داخل صفحة الأمسية، «+ أغنية»: اسم الأغنية، صاحبها الأصلي، الملحّن، الشاعر، السنة، وملاحظة عن توزيع الفرقة لها. أي اسم غير موجود في القائمة يُضاف من زر «+ شخص» داخل النموذج نفسه.
3. **لوحة** — «+ لوحة»: صورة اللوحة، الخامة، المقاس، السنة، ومصيرها (عُرضت / أُهديت / بيعت).
4. **صور** — «+ صور»: اختر عدة صور مرة واحدة، ولكل صورة تعليق.
5. **وثيقة الطباعة** — زر «وثيقة الطباعة» في صفحة الأمسية، ثم «طباعة» واختر «حفظ كـ PDF» أو الطابعة. المقاس A4.
6. **نسخة احتياطية** — صفحة «النسخ والبيانات»: تنزيل ملف JSON يحمل كل شيء بما فيه الصور، واستعادته على جهاز آخر.

### قاعات اللوحات · The rooms

اللوحات صفحة مستقلة عن الأمسيات: قاعات يجمعها هو بنفسه، ولكل قاعة نص قصير ولوحات بترتيب معلوم، وفيديو اختياري يُشغَّل عند الضغط عليه فقط (لا يُحمَّل مع الصفحة). لكل لوحة صفحتها الخاصة، ويمكن طباعة كل قاعة كوثيقة A4.

The paintings have their own side of the site: rooms as he groups them, each with a short text, its paintings in a known order, and an optional video that only loads when pressed. Every painting has its own page, and every room prints as its own A4 document.

### اللوحات · The paintings

الصور المعروضة في القاعات مصوّرة في المعرض، وفي بعضها أكثر من لوحة. لذلك كل لوحة قُصّت من الصورة إلى ملفها الخاص، ومُدَّت إلى مستطيل حين كانت مصوّرة بميل، وبقيت الصورة الأصلية كما هي. لا شيء كُبِّر ولا أُعيد رسمه، وانعكاس الزجاج والعلامة المائية تُركا كما هما.

The photographs in the rooms were taken in the exhibition, and some of them hold more than one painting. Each painting was cut out into its own file and straightened where it was photographed at an angle; the original photograph stays untouched. Nothing was upscaled or retouched, and the glass reflections and the watermark are left as they are.

- `media/works/` يحمل اللوحات المقصوصة وصورها المصغّرة (`-t.jpg`).
- تُعرض كل لوحة بعرضها الحقيقي بالبكسل، ولا تُكبَّر أبداً. الصغيرة تبقى صغيرة.
- أسماء اللوحات الآن أوصاف مؤقتة (مثل «عازف العود»)، وكل سجل لوحة يحمل `titleIsPlaceholder: true` حتى تُستبدل بالأسماء الحقيقية في مرة واحدة.
- الصور كلها تصوير **رمضان الشبيبي**، والاعتماد مكتوب على كل صورة.

- `media/works/` holds the cropped paintings and their thumbnails (`-t.jpg`).
- Every painting is shown at its own pixel width and never stretched. A small one stays small.
- The titles are temporary descriptions for now, and each work record carries `titleIsPlaceholder: true` so the real titles can be swapped in one pass.
- All these photographs are by **Ramadan El-Shebeiny**, credited on each one.

![الوثيقة](screenshots/pack.png)

---

## التشغيل محلياً · Run it locally

**العناوين · Addresses.** كل قاعة وكل لوحة وكل أمسية لها عنوان حقيقي (`/room/…`, `/work/…`, `/edition/…`) وليس `#`. على GitHub Pages يخدم `404.html` التطبيق لأي مسار، وهو نسخة من `index.html` مع `<base>`؛ بعد أي تعديل على `index.html` شغّل `./sync-404.sh` ليعاد توليده.

**Addresses.** Every room, painting and evening has a real path (`/room/…`, `/work/…`, `/edition/…`), not a `#`. On GitHub Pages `404.html` serves the app for any path; it is a copy of `index.html` with a `<base>`, so run `./sync-404.sh` after editing `index.html`.

**ملاحظات لا تُنشر · Never published.** حقل «ملاحظة داخلية» يُحفظ في بياناتك ولا يُعرض في أي صفحة. أما «سطر التواصل» فيظهر في التذييل وفي صفحة كل لوحة، ولا يظهر شيء إذا تُرك فارغاً.

No build step, no dependencies. Any static file server works:

```bash
python3 -m http.server 8080
# then open http://127.0.0.1:8080/
```

ES modules need `http://`, not `file://`.

---

## البنية · Structure

```
index.html              the shell: header, main, footer
assets/app.css          the whole design, including the A4 print rules
assets/icon.svg         the mark
assets/js/app.js        router (real paths), views, forms, IndexedDB wiring
assets/js/print.js      the evening pack and the room pack
404.html                a copy of index.html with <base>, for real paths (./sync-404.sh)
robots.txt, sitemap.xml
assets/js/db.js         IndexedDB wrapper (meta, people, editions, songs, works, photos)
assets/js/seed.js       the two evenings and the next one, as facts only
media/works/            the paintings, cropped out of the exhibition photographs
assets/js/normalize.js  Arabic normalisation for search
assets/js/i18n.js       Arabic and English copy
```

Data model, in one line each: an **edition** holds dates, venue, honoured people, band, speakers, notes, links and lists of songs, works and photographs; a **song** belongs to an edition and points at three people (composer, lyricist, original performer); a **person** carries roles (honoured, composer, lyricist, performer, band, family) and is referenced by editions and songs; a **work** is a painting with an optional photograph; a **photo** is a compressed blob with a thumbnail.

---

## ملاحظات وحدود · Notes and limits

- **جهاز واحد**: البيانات في متصفح واحد على جهاز واحد. لا مزامنة ولا حساب. النسخة الاحتياطية هي وسيلة النقل.
- **الصور**: تُضغط في الجهاز (الحد الأقصى ١٦٠٠ بكسل، JPEG) وتُحفظ في IndexedDB.
- **الطباعة**: أُعدّت الوثيقة لمقاس A4؛ استخدم «حفظ كـ PDF» في نافذة الطباعة للحصول على ملف جاهز للإرسال.
- **اللغة**: العربية افتراضياً من اليمين إلى اليسار، والإنجليزية بزر واحد. الوثيقة تُطبع بلغة الواجهة الحالية، وتحمل العنوان باللغتين على الغلاف.

---

## Licence

MIT © 2026 Mohamed Abdella — see [LICENSE](LICENSE).

## How the paintings are shown

Each work hangs in a frame with a mat on one continuous wall, the same frame
for every work so the set reads as one hang. That is CSS only, in
`assets/app.css` (`.gallery-works`, `.plate .pl-img`, `.work-frame`).

The photographs themselves are not touched: each file is the original frame
cropped down to the canvas and saved at its own pixel size. No colour grading,
no sharpening, no resizing. Small works hang small and are never scaled up.

## Where the content lives

`data/archive.json` is the one source of truth for the whole archive: the
series, people, evenings, songs, paintings, rooms and the list of photographs.
The page fetches it at boot, and when the file's bytes differ from the copy the
browser last saw, the browser's copy is replaced. So the way to change anything
is to edit that file and commit it: GitHub Pages serves it, every visitor gets
the new version on their next load, and there is no server, no account and no
token anywhere.

Edits made in the page itself are drafts. They stay in that browser until they
are exported from `#/data` and committed, and if the file changes while a draft
exists, the draft is kept and offered back on that page rather than thrown away.

A painting needs a photograph already in `media/` and an entry in the file with
`src` pointing at it. No pixel size is required: the page reads the image's own
width and never shows it larger than that.
