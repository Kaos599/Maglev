/**
 * UI chrome strings for the docs site.
 *
 * Starlight translates its own UI, but the strings rendered by Maglev's
 * component overrides (footer links, copy-as-Markdown controls, site title)
 * are ours. `getUiStrings` picks the dictionary for the page's locale and
 * falls back to English for anything unknown, so English pages never change.
 */

export type DocsLocale =
  | 'en'
  | 'fa'
  | 'hi'
  | 'ur'
  | 'bn'
  | 'ar'
  | 'pt'
  | 'es'
  | 'fr'
  | 'zh'
  | 'ja'
  | 'de'
  | 'ko'
  | 'ru';

export interface DocsUiStrings {
  /** Accessible name of the footer link list. */
  footerLinks: string;
  footerWebsite: string;
  footerDownload: string;
  footerPrivacy: string;
  footerSponsor: string;
  /** Accessible name of the site title link. */
  siteHome: string;
  copyPage: string;
  copyPrompt: string;
  copied: string;
  copyFailed: string;
  sectionCopied: string;
  pageCopied: string;
  promptCopied: string;
  /** `{heading}` is replaced with the heading text. */
  copySection: string;
  /** `{url}` is replaced with the page's Markdown URL. */
  copyPromptIntro: string;
  promptBoxCopy: string;
  /** `{label}` is replaced with the prompt box label. */
  promptBoxCopyLabel: string;
  /** `{label}` is replaced with the prompt box label. */
  promptBoxRegionLabel: string;
  promptBoxCopied: string;
  promptBoxFailed: string;
}

const en: DocsUiStrings = {
  footerLinks: 'Maglev links',
  footerWebsite: 'Website',
  footerDownload: 'Download',
  footerPrivacy: 'Privacy',
  footerSponsor: 'Sponsor',
  siteHome: 'Maglev Docs home',
  copyPage: 'Copy page',
  copyPrompt: 'Copy prompt',
  copied: 'Copied',
  copyFailed: 'Could not copy',
  sectionCopied: 'Section copied as Markdown',
  pageCopied: 'Page copied as Markdown',
  promptCopied: 'Prompt copied',
  copySection: 'Copy {heading} as Markdown',
  copyPromptIntro:
    'You are helping me use Maglev, the Android downloader. Read {url} and use it to answer my questions about Maglev. Keep answers short and practical. My question: ',
  promptBoxCopy: 'Copy',
  promptBoxCopyLabel: 'Copy the {label} prompt',
  promptBoxRegionLabel: '{label} prompt',
  promptBoxCopied: 'Copied',
  promptBoxFailed: 'Copy failed. Select the text and copy it.',
};

const byLocale: Record<Exclude<DocsLocale, 'en'>, DocsUiStrings> = {
  fa: {
    footerLinks: 'پیوندهای Maglev',
    footerWebsite: 'وبسایت',
    footerDownload: 'دانلود',
    footerPrivacy: 'حریم خصوصی',
    footerSponsor: 'حمایت مالی',
    siteHome: 'صفحه اصلی مستندات Maglev',
    copyPage: 'کپی صفحه',
    copyPrompt: 'کپی پرامپت',
    copied: 'کپی شد',
    copyFailed: 'کپی نشد',
    sectionCopied: 'بخش به‌صورت Markdown کپی شد',
    pageCopied: 'صفحه به‌صورت Markdown کپی شد',
    promptCopied: 'پرامپت کپی شد',
    copySection: 'کپی «{heading}» به‌صورت Markdown',
    copyPromptIntro:
      'شما در استفاده از Maglev، دانلودر اندروید، به من کمک می‌کنید. {url} را بخوانید و از آن برای پاسخ به پرسش‌های من درباره Maglev استفاده کنید. پاسخ‌ها را کوتاه و کاربردی نگه دارید. پرسش من: ',
    promptBoxCopy: 'کپی',
    promptBoxCopyLabel: 'کپی پرامپت {label}',
    promptBoxRegionLabel: 'پرامپت {label}',
    promptBoxCopied: 'کپی شد',
    promptBoxFailed: 'کپی نشد. متن را انتخاب و کپی کنید.',
  },
  hi: {
    footerLinks: 'Maglev के लिंक',
    footerWebsite: 'वेबसाइट',
    footerDownload: 'डाउनलोड',
    footerPrivacy: 'गोपनीयता',
    footerSponsor: 'स्पॉन्सर करें',
    siteHome: 'Maglev Docs होम',
    copyPage: 'पेज कॉपी करें',
    copyPrompt: 'प्रॉम्प्ट कॉपी करें',
    copied: 'कॉपी हो गया',
    copyFailed: 'कॉपी नहीं हो सका',
    sectionCopied: 'सेक्शन Markdown के रूप में कॉपी हो गया',
    pageCopied: 'पेज Markdown के रूप में कॉपी हो गया',
    promptCopied: 'प्रॉम्प्ट कॉपी हो गया',
    copySection: '{heading} को Markdown के रूप में कॉपी करें',
    copyPromptIntro:
      'आप मुझे Maglev, Android डाउनलोडर, का उपयोग करने में मदद कर रहे हैं। {url} पढ़ें और इसका उपयोग Maglev के बारे में मेरे सवालों के जवाब देने के लिए करें। जवाब छोटे और व्यावहारिक रखें। मेरा सवाल: ',
    promptBoxCopy: 'कॉपी करें',
    promptBoxCopyLabel: '{label} प्रॉम्प्ट कॉपी करें',
    promptBoxRegionLabel: '{label} प्रॉम्प्ट',
    promptBoxCopied: 'कॉपी हो गया',
    promptBoxFailed: 'कॉपी नहीं हो सका। टेक्स्ट चुनें और कॉपी करें।',
  },
  ur: {
    footerLinks: 'Maglev کے لنکس',
    footerWebsite: 'ویب سائٹ',
    footerDownload: 'ڈاؤن لوڈ',
    footerPrivacy: 'رازداری',
    footerSponsor: 'مالی تعاون',
    siteHome: 'Maglev Docs کا صفحہ اول',
    copyPage: 'صفحہ کاپی کریں',
    copyPrompt: 'پرامپٹ کاپی کریں',
    copied: 'کاپی ہو گیا',
    copyFailed: 'کاپی نہیں ہو سکا',
    sectionCopied: 'سیکشن Markdown کے طور پر کاپی ہو گیا',
    pageCopied: 'صفحہ Markdown کے طور پر کاپی ہو گیا',
    promptCopied: 'پرامپٹ کاپی ہو گیا',
    copySection: '{heading} کو Markdown کے طور پر کاپی کریں',
    copyPromptIntro:
      'آپ مجھے Maglev، اینڈرائیڈ ڈاؤن لوڈر، استعمال کرنے میں مدد کر رہے ہیں۔ {url} پڑھیں اور اسے Maglev کے بارے میں میرے سوالات کے جواب دینے کے لیے استعمال کریں۔ جوابات مختصر اور عملی رکھیں۔ میرا سوال: ',
    promptBoxCopy: 'کاپی کریں',
    promptBoxCopyLabel: '{label} پرامپٹ کاپی کریں',
    promptBoxRegionLabel: '{label} پرامپٹ',
    promptBoxCopied: 'کاپی ہو گیا',
    promptBoxFailed: 'کاپی نہیں ہو سکا۔ متن منتخب کریں اور کاپی کریں۔',
  },
  bn: {
    footerLinks: 'Maglev লিংক',
    footerWebsite: 'ওয়েবসাইট',
    footerDownload: 'ডাউনলোড',
    footerPrivacy: 'গোপনীয়তা',
    footerSponsor: 'স্পনসর',
    siteHome: 'Maglev Docs হোম',
    copyPage: 'পেজ কপি করুন',
    copyPrompt: 'প্রম্পট কপি করুন',
    copied: 'কপি হয়েছে',
    copyFailed: 'কপি করা যায়নি',
    sectionCopied: 'সেকশন Markdown হিসেবে কপি হয়েছে',
    pageCopied: 'পেজ Markdown হিসেবে কপি হয়েছে',
    promptCopied: 'প্রম্পট কপি হয়েছে',
    copySection: '{heading} Markdown হিসেবে কপি করুন',
    copyPromptIntro:
      'আপনি আমাকে Maglev, Android ডাউনলোডার, ব্যবহারে সাহায্য করছেন। {url} পড়ুন এবং Maglev সম্পর্কে আমার প্রশ্নের উত্তর দিতে এটি ব্যবহার করুন। উত্তর সংক্ষিপ্ত ও ব্যবহারিক রাখুন। আমার প্রশ্ন: ',
    promptBoxCopy: 'কপি করুন',
    promptBoxCopyLabel: '{label} প্রম্পট কপি করুন',
    promptBoxRegionLabel: '{label} প্রম্পট',
    promptBoxCopied: 'কপি হয়েছে',
    promptBoxFailed: 'কপি করা যায়নি। টেক্সট নির্বাচন করে কপি করুন।',
  },
  ar: {
    footerLinks: 'روابط Maglev',
    footerWebsite: 'الموقع',
    footerDownload: 'تنزيل',
    footerPrivacy: 'الخصوصية',
    footerSponsor: 'الدعم',
    siteHome: 'الصفحة الرئيسية لتوثيق Maglev',
    copyPage: 'نسخ الصفحة',
    copyPrompt: 'نسخ المطالبة',
    copied: 'تم النسخ',
    copyFailed: 'تعذّر النسخ',
    sectionCopied: 'تم نسخ القسم بتنسيق Markdown',
    pageCopied: 'تم نسخ الصفحة بتنسيق Markdown',
    promptCopied: 'تم نسخ المطالبة',
    copySection: 'نسخ {heading} بتنسيق Markdown',
    copyPromptIntro:
      'أنت تساعدني في استخدام Maglev، تطبيق التنزيل لنظام Android. اقرأ {url} واستخدمه للإجابة عن أسئلتي حول Maglev. اجعل الإجابات قصيرة وعملية. سؤالي: ',
    promptBoxCopy: 'نسخ',
    promptBoxCopyLabel: 'نسخ مطالبة {label}',
    promptBoxRegionLabel: 'مطالبة {label}',
    promptBoxCopied: 'تم النسخ',
    promptBoxFailed: 'تعذّر النسخ. حدّد النص وانسخه.',
  },
  pt: {
    footerLinks: 'Links do Maglev',
    footerWebsite: 'Site',
    footerDownload: 'Baixar',
    footerPrivacy: 'Privacidade',
    footerSponsor: 'Apoiar',
    siteHome: 'Página inicial do Maglev Docs',
    copyPage: 'Copiar página',
    copyPrompt: 'Copiar prompt',
    copied: 'Copiado',
    copyFailed: 'Não foi possível copiar',
    sectionCopied: 'Seção copiada como Markdown',
    pageCopied: 'Página copiada como Markdown',
    promptCopied: 'Prompt copiado',
    copySection: 'Copiar {heading} como Markdown',
    copyPromptIntro:
      'Você está me ajudando a usar o Maglev, o aplicativo de downloads para Android. Leia {url} e use o conteúdo para responder às minhas perguntas sobre o Maglev. Mantenha as respostas curtas e práticas. Minha pergunta: ',
    promptBoxCopy: 'Copiar',
    promptBoxCopyLabel: 'Copiar o prompt {label}',
    promptBoxRegionLabel: 'Prompt {label}',
    promptBoxCopied: 'Copiado',
    promptBoxFailed: 'Falha ao copiar. Selecione o texto e copie.',
  },
  es: {
    footerLinks: 'Enlaces de Maglev',
    footerWebsite: 'Sitio web',
    footerDownload: 'Descargar',
    footerPrivacy: 'Privacidad',
    footerSponsor: 'Apoyar',
    siteHome: 'Inicio de Maglev Docs',
    copyPage: 'Copiar página',
    copyPrompt: 'Copiar prompt',
    copied: 'Copiado',
    copyFailed: 'No se pudo copiar',
    sectionCopied: 'Sección copiada como Markdown',
    pageCopied: 'Página copiada como Markdown',
    promptCopied: 'Prompt copiado',
    copySection: 'Copiar {heading} como Markdown',
    copyPromptIntro:
      'Me estás ayudando a usar Maglev, la app de descargas para Android. Lee {url} y úsalo para responder mis preguntas sobre Maglev. Mantén las respuestas breves y prácticas. Mi pregunta: ',
    promptBoxCopy: 'Copiar',
    promptBoxCopyLabel: 'Copiar el prompt {label}',
    promptBoxRegionLabel: 'Prompt {label}',
    promptBoxCopied: 'Copiado',
    promptBoxFailed: 'No se pudo copiar. Selecciona el texto y cópialo.',
  },
  fr: {
    footerLinks: 'Liens Maglev',
    footerWebsite: 'Site web',
    footerDownload: 'Télécharger',
    footerPrivacy: 'Confidentialité',
    footerSponsor: 'Soutenir',
    siteHome: 'Accueil de Maglev Docs',
    copyPage: 'Copier la page',
    copyPrompt: 'Copier le prompt',
    copied: 'Copié',
    copyFailed: 'Impossible de copier',
    sectionCopied: 'Section copiée en Markdown',
    pageCopied: 'Page copiée en Markdown',
    promptCopied: 'Prompt copié',
    copySection: 'Copier {heading} en Markdown',
    copyPromptIntro:
      "Vous m'aidez à utiliser Maglev, le téléchargeur Android. Lisez {url} et servez-vous-en pour répondre à mes questions sur Maglev. Gardez des réponses courtes et pratiques. Ma question : ",
    promptBoxCopy: 'Copier',
    promptBoxCopyLabel: 'Copier le prompt {label}',
    promptBoxRegionLabel: 'Prompt {label}',
    promptBoxCopied: 'Copié',
    promptBoxFailed: 'Échec de la copie. Sélectionnez le texte et copiez-le.',
  },
  zh: {
    footerLinks: 'Maglev 链接',
    footerWebsite: '网站',
    footerDownload: '下载',
    footerPrivacy: '隐私',
    footerSponsor: '赞助',
    siteHome: 'Maglev Docs 首页',
    copyPage: '复制页面',
    copyPrompt: '复制提示词',
    copied: '已复制',
    copyFailed: '无法复制',
    sectionCopied: '已将该节复制为 Markdown',
    pageCopied: '已将页面复制为 Markdown',
    promptCopied: '提示词已复制',
    copySection: '将“{heading}”复制为 Markdown',
    copyPromptIntro:
      '你正在帮助我使用 Maglev，这款 Android 下载工具。请阅读 {url}，并用它回答我关于 Maglev 的问题。回答要简短、实用。我的问题：',
    promptBoxCopy: '复制',
    promptBoxCopyLabel: '复制 {label} 提示词',
    promptBoxRegionLabel: '{label} 提示词',
    promptBoxCopied: '已复制',
    promptBoxFailed: '复制失败。请选择文本并复制。',
  },
  ja: {
    footerLinks: 'Maglev のリンク',
    footerWebsite: 'ウェブサイト',
    footerDownload: 'ダウンロード',
    footerPrivacy: 'プライバシー',
    footerSponsor: 'スポンサー',
    siteHome: 'Maglev Docs ホーム',
    copyPage: 'ページをコピー',
    copyPrompt: 'プロンプトをコピー',
    copied: 'コピーしました',
    copyFailed: 'コピーできませんでした',
    sectionCopied: 'セクションを Markdown としてコピーしました',
    pageCopied: 'ページを Markdown としてコピーしました',
    promptCopied: 'プロンプトをコピーしました',
    copySection: '{heading}を Markdown としてコピー',
    copyPromptIntro:
      'あなたは私が Maglev（Android のダウンローダー）を使うのを手伝っています。{url} を読み、Maglev に関する私の質問への回答に使ってください。回答は短く実用的にしてください。私の質問：',
    promptBoxCopy: 'コピー',
    promptBoxCopyLabel: '{label} プロンプトをコピー',
    promptBoxRegionLabel: '{label} プロンプト',
    promptBoxCopied: 'コピーしました',
    promptBoxFailed: 'コピーできませんでした。テキストを選択してコピーしてください。',
  },
  de: {
    footerLinks: 'Maglev-Links',
    footerWebsite: 'Website',
    footerDownload: 'Herunterladen',
    footerPrivacy: 'Datenschutz',
    footerSponsor: 'Unterstützen',
    siteHome: 'Maglev Docs Startseite',
    copyPage: 'Seite kopieren',
    copyPrompt: 'Prompt kopieren',
    copied: 'Kopiert',
    copyFailed: 'Kopieren fehlgeschlagen',
    sectionCopied: 'Abschnitt als Markdown kopiert',
    pageCopied: 'Seite als Markdown kopiert',
    promptCopied: 'Prompt kopiert',
    copySection: '{heading} als Markdown kopieren',
    copyPromptIntro:
      'Du hilfst mir bei der Nutzung von Maglev, dem Android-Downloader. Lies {url} und beantworte damit meine Fragen zu Maglev. Halte die Antworten kurz und praktisch. Meine Frage: ',
    promptBoxCopy: 'Kopieren',
    promptBoxCopyLabel: 'Den Prompt {label} kopieren',
    promptBoxRegionLabel: 'Prompt {label}',
    promptBoxCopied: 'Kopiert',
    promptBoxFailed: 'Kopieren fehlgeschlagen. Text markieren und kopieren.',
  },
  ko: {
    footerLinks: 'Maglev 링크',
    footerWebsite: '웹사이트',
    footerDownload: '다운로드',
    footerPrivacy: '개인정보',
    footerSponsor: '후원',
    siteHome: 'Maglev Docs 홈',
    copyPage: '페이지 복사',
    copyPrompt: '프롬프트 복사',
    copied: '복사됨',
    copyFailed: '복사하지 못했습니다',
    sectionCopied: '섹션을 Markdown으로 복사했습니다',
    pageCopied: '페이지를 Markdown으로 복사했습니다',
    promptCopied: '프롬프트를 복사했습니다',
    copySection: '{heading}을(를) Markdown으로 복사',
    copyPromptIntro:
      '지금 Maglev(Android 다운로더) 사용을 돕고 있습니다. {url}을(를) 읽고 Maglev에 관한 제 질문에 답하는 데 사용하세요. 답변은 짧고 실용적으로 유지하세요. 제 질문: ',
    promptBoxCopy: '복사',
    promptBoxCopyLabel: '{label} 프롬프트 복사',
    promptBoxRegionLabel: '{label} 프롬프트',
    promptBoxCopied: '복사됨',
    promptBoxFailed: '복사하지 못했습니다. 텍스트를 선택해 복사하세요.',
  },
  ru: {
    footerLinks: 'Ссылки Maglev',
    footerWebsite: 'Сайт',
    footerDownload: 'Скачать',
    footerPrivacy: 'Конфиденциальность',
    footerSponsor: 'Поддержать',
    siteHome: 'Главная Maglev Docs',
    copyPage: 'Скопировать страницу',
    copyPrompt: 'Скопировать запрос',
    copied: 'Скопировано',
    copyFailed: 'Не удалось скопировать',
    sectionCopied: 'Раздел скопирован как Markdown',
    pageCopied: 'Страница скопирована как Markdown',
    promptCopied: 'Запрос скопирован',
    copySection: 'Скопировать «{heading}» как Markdown',
    copyPromptIntro:
      'Вы помогаете мне пользоваться Maglev, загрузчиком для Android. Прочитайте {url} и используйте это, чтобы отвечать на мои вопросы о Maglev. Ответы должны быть короткими и практичными. Мой вопрос: ',
    promptBoxCopy: 'Скопировать',
    promptBoxCopyLabel: 'Скопировать запрос «{label}»',
    promptBoxRegionLabel: 'Запрос «{label}»',
    promptBoxCopied: 'Скопировано',
    promptBoxFailed: 'Не удалось скопировать. Выделите текст и скопируйте его.',
  },
};

const knownLocales = new Set<DocsLocale>([
  'fa',
  'hi',
  'ur',
  'bn',
  'ar',
  'pt',
  'es',
  'fr',
  'zh',
  'ja',
  'de',
  'ko',
  'ru',
]);

/**
 * Maps a BCP-47 language tag from the route (`pt-BR`, `zh-Hans`, ...) to one of
 * the docs locales. The docs locale keys are the base language, so region and
 * script subtags are dropped; unknown languages read as English.
 */
export function uiLocale(lang?: string): DocsLocale {
  if (!lang) return 'en';
  const tag = lang.toLowerCase();
  if (tag === 'en' || tag.startsWith('en-')) return 'en';
  const base = tag.split('-')[0] as DocsLocale;
  return knownLocales.has(base) ? base : 'en';
}

/** The UI strings for a page's language, with English as the fallback. */
export function getUiStrings(lang?: string): DocsUiStrings {
  const locale = uiLocale(lang);
  return locale === 'en' ? en : byLocale[locale];
}

/** Replaces `{name}` placeholders with the matching value. */
export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}
