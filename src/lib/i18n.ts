// Arabic interface strings. Key = the English text used in the app; missing keys fall back to English.
export type Lang = 'en' | 'ar';
export const AR: Record<string, string> = {
  'Surah': 'السورة',
  'Type a surah name or number': 'اكتب اسم السورة أو رقمها',
  'From ayah': 'من الآية',
  'How many': 'عدد الآيات',
  '1 · Background': '١ · الخلفية',
  'Darken': 'تعتيم (اختياري)',
  '2 · Recitation': '٢ · التلاوة',
  'Choose a reciter': 'اختر قارئاً',
  'Upload my voice': 'ارفع صوتي',
  'Reciter': 'القارئ',
  'Detect surah & ayah': 'تعرّف على السورة والآية',
  'First time downloads a Quran recognition model (about 150 MB), then it works from the browser cache.': 'في المرة الأولى يُنزَّل نموذج التعرّف على القرآن (حوالي ١٥٠ ميغابايت)، ثم يعمل دون إنترنت.',
  'Is this it? Tap to confirm and sync.': 'هل هذه هي؟ اضغط للتأكيد والمزامنة.',
  'ayah': 'آية',
  'Or set it yourself': 'أو حدّدها بنفسك',
  'Sync': 'مزامنة',
  'Quick sync (no AI)': 'مزامنة سريعة (بدون ذكاء اصطناعي)',
  '3 · Text': '٣ · النص',
  'Colour': 'اللون',
  'Size': 'الحجم',
  'Arabic size': 'حجم النص العربي',
  'English size': 'حجم النص الإنجليزي',
  'Position': 'الموضع',
  'Start the first ayah where the recitation begins (its English is hidden)': 'ابدأ الآية الأولى من حيث تبدأ التلاوة (تُخفى ترجمتها)',
  'Drag the text on the preview to place it. Guide lines show when it is centred.': 'اسحب النص على المعاينة لوضعه. تظهر خطوط إرشاد عند التوسيط.',
  'Centre text': 'توسيط النص',
  'Text animation': 'حركة النص',
  'Word by word · slow blur reveal': 'كلمة بكلمة · ظهور بطيء مع ضبابية',
  'Ayah by ayah · slow blur reveal': 'آية بآية · ظهور بطيء مع ضبابية',
  'Word by word · quick fade': 'كلمة بكلمة · ظهور سريع',
  'Whole ayah · plain': 'الآية كاملة · بسيط',
  'Font': 'الخط',
  'English translation': 'الترجمة الإنجليزية',
  'Tajweed colours': 'ألوان التجويد',
  'Word-by-word highlight': 'تمييز الكلمة المقروءة',
  'Verse number': 'رقم الآية',
  '4 · Export': '٤ · التصدير',
  'Format': 'الصيغة',
  'Vertical 9:16': 'عمودي ٩:١٦',
  'Landscape 16:9': 'أفقي ١٦:٩',
  'Quality': 'الجودة',
  'Output': 'الناتج',
  'Export MP4': 'تصدير MP4',
  'Export transparent PNGs (zip)': 'تصدير صور PNG شفافة (zip)',
  'Cancel': 'إلغاء',
  'Play': 'تشغيل',
  'Pause': 'إيقاف مؤقت',
  'Pick a reciter and verses; the timeline appears here.': 'اختر القارئ والآيات، وسيظهر الشريط الزمني هنا.',
  'Your recitation is loaded. Detect the surah or press Sync to place the verses.': 'تم تحميل التلاوة. حدّد السورة أو اضغط مزامنة لوضع الآيات.',
  'Upload a recitation and detect or set the verses to see the timeline.': 'ارفع التلاوة وحدّد الآيات ليظهر الشريط الزمني.',
  'Zoom': 'تكبير',
  'App backdrop': 'خلفية التطبيق',
  'Drag yellow markers to fix a verse start; red marks the end. Click to seek.': 'اسحب العلامات الصفراء لضبط بداية الآية؛ الأحمر هو النهاية. اضغط للانتقال.',
  'English': 'English',
  'العربية': 'العربية',
};
const EAST = '٠١٢٣٤٥٦٧٨٩';
export const eastern = (s: string | number) => String(s).replace(/\d/g, (d) => EAST[+d]);

// Messages (progress, errors) are produced in English by the libraries; translate them where they are shown.
type Rule = [RegExp, (m: RegExpMatchArray, tr: (s: string) => string) => string];
const RULES: Rule[] = [
  [/^Loading recitation…$/, () => 'جارٍ تحميل التلاوة…'],
  [/^Decoding audio…$/, () => 'جارٍ قراءة الملف الصوتي…'],
  [/^Preparing…$/, () => 'جارٍ التجهيز…'],
  [/^Rendering PNGs…$/, () => 'جارٍ إنشاء صور PNG…'],
  [/^Export cancelled\.$/, () => 'أُلغي التصدير.'],
  [/^Export failed: (.*)$/s, (m, tr) => `تعذّر التصدير: ${tr(m[1])}`],
  [/^Could not decode that audio file: (.*)$/s, (m, tr) => `تعذّر قراءة هذا الملف الصوتي: ${tr(m[1])}`],
  [/^Your text will appear once the surah is recognised\. If it does not, press Detect surah & ayah on the Recitation tab\.$/, () => 'سيظهر النص عند التعرّف على السورة. إن لم يظهر، اضغط «تعرّف على السورة والآية» في تبويب التلاوة.'],
  [/^Could not recognise which surah this is\. Pick it yourself below, then press Sync\.$/, () => 'لم أتعرّف على السورة. اخترها بنفسك أدناه ثم اضغط مزامنة.'],
  [/^Recognition failed \((.*)\); used pauses in the audio instead\.$/s, (m, tr) => `فشل التعرّف (${tr(m[1])})؛ استُخدمت فواصل الصوت بدلاً منه.`],
  [/^Recognition failed: (.*)$/s, (m, tr) => `فشل التعرّف: ${tr(m[1])}`],
  [/^Listening to the recitation… (\d+)\/(\d+)$/, (m) => `جارٍ الاستماع إلى التلاوة… ${eastern(m[1])}/${eastern(m[2])}`],
  [/^Downloading recognition model \(first time only\) (\d+) \/ (\d+) MB$/, (m) => `جارٍ تنزيل نموذج التعرّف (في المرة الأولى فقط) ${eastern(m[1])} / ${eastern(m[2])} ميغابايت`],
  [/^Chapters request failed \((\d+)\)$/, (m) => `تعذّر تحميل قائمة السور (${eastern(m[1])})`],
  [/^Verses request failed \((\d+)\)$/, (m) => `تعذّر تحميل الآيات (${eastern(m[1])})`],
  [/^Reciters request failed \((\d+)\)$/, (m) => `تعذّر تحميل قائمة القرّاء (${eastern(m[1])})`],
  [/^Recitation request failed \((\d+)\)$/, (m) => `تعذّر تحميل التلاوة (${eastern(m[1])})`],
  [/^Audio download failed \((\d+)\)$/, (m) => `تعذّر تنزيل الصوت (${eastern(m[1])})`],
  [/^Could not load the Quran text \((\d+)\)$/, (m) => `تعذّر تحميل نص القرآن (${eastern(m[1])})`],
  [/^This reciter has no audio for that range\.$/, () => 'لا يتوفر لهذا القارئ صوت لهذه الآيات.'],
  [/^Nothing to align$/, () => 'لا يوجد ما يُزامَن'],
  [/^Could not match the recitation to these verses$/, () => 'تعذّر مطابقة التلاوة مع هذه الآيات'],
  [/^This browser cannot encode H\.264 at (\d+)×(\d+)\. Try HD, or use Chrome\.$/, (m) => `هذا المتصفح لا يستطيع ترميز الفيديو بحجم ${eastern(m[1])}×${eastern(m[2])}. جرّب جودة HD أو استخدم Chrome.`],
  [/^(?:TypeError: )?(?:Failed to fetch|Load failed|NetworkError.*)$/, () => 'تعذّر الاتصال بالإنترنت'],
];
export function trMsg(s: string, lang: Lang): string {
  if (lang !== 'ar' || !s) return s;
  const clean = s.replace(/^(?:Error|TypeError|AbortError): /, '');
  const tr = (x: string) => trMsg(x, lang);
  for (const [re, fn] of RULES) {
    const m = clean.match(re);
    if (m) return fn(m, tr);
  }
  return clean;
}
