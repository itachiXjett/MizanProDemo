// Offline "brain": a deterministic planner that speaks the same tool-calling protocol as a real LLM.
// Used when no API key is configured or when free-tier providers fail, so the agent always works.
// It plans multi-step tool use, proposes actions and writes grounded answers from templates.

const MONTHS = [
  ['janvier', 'january', 'yanayer', 'يناير', 'jan'], ['février', 'fevrier', 'february', 'fbrayer', 'فبراير', 'feb'], ['mars', 'march', 'مارس'], ['avril', 'april', 'abril', 'أبريل', 'ابريل'],
  ['mai', 'may', 'ماي'], ['juin', 'june', 'yonyo', 'يونيو'], ['juillet', 'july', 'yolyoz', 'يوليوز'], ['août', 'aout', 'august', 'ghacht', 'غشت'],
  ['septembre', 'september', 'chtenbir', 'شتنبر'], ['octobre', 'october', 'oktobr', 'أكتوبر', 'اكتوبر'], ['novembre', 'november', 'nonbir', 'نونبر'], ['décembre', 'decembre', 'december', 'dujanbir', 'دجنبر'],
];
const CATEGORY_WORDS = [
  ['supplies', /stock|marchandise|سلعة|sel3a|sl3a|tissu|fournisseur|supplier|supplies/i],
  ['fuel', /fuel|lissans|liss?ance|carburant|essence|ليصانص|مازوط/i],
  ['rent', /rent|loyer|كرا|\bkra\b/i],
  ['salaries', /salaire|salary|salaries|خلصة|khlsa/i],
];
const CAT_LABEL = {
  fr: { supplies: 'marchandises', fuel: 'carburant', rent: 'loyer', salaries: 'salaires', utilities: 'eau/électricité', personal: 'dépenses personnelles', savings: 'épargne', owner_draw: 'prélèvement gérant', taxes_social: 'impôts et CNSS', cash_withdrawal: 'retraits', loan_repayment: 'crédit', maintenance: 'entretien', telecom: 'téléphone', bank_fees: 'frais bancaires', insurance: 'assurance', other: 'autres' },
  en: { supplies: 'stock and supplies', fuel: 'fuel', rent: 'rent', salaries: 'salaries', utilities: 'water/electricity', personal: 'personal spending', savings: 'savings', owner_draw: 'owner draw', taxes_social: 'taxes and CNSS', cash_withdrawal: 'cash withdrawals', loan_repayment: 'loan', maintenance: 'maintenance', telecom: 'phone', bank_fees: 'bank fees', insurance: 'insurance', other: 'other' },
  darija_ar: { supplies: 'السلعة', fuel: 'ليصانص', rent: 'الكرا', salaries: 'الخلصة ديال الخدامة', utilities: 'الما والضو', personal: 'مصاريف الدار', savings: 'التوفير', owner_draw: 'السحب ديالك', taxes_social: 'الضريبة و CNSS', cash_withdrawal: 'السحب من الگيشي', loan_repayment: 'الكريدي', maintenance: 'الإصلاح', telecom: 'التيليفون', bank_fees: 'مصاريف البنك', insurance: 'التأمين', other: 'حوايج أخرى' },
  darija_latin: { supplies: 'sel3a', fuel: 'lissans', rent: 'lkra', salaries: 'lkhlsa dyal lkhddama', utilities: 'lma o dow', personal: 'masarif dar', savings: 'tawfir', owner_draw: 'sa7b dyalk', taxes_social: 'dariba o CNSS', cash_withdrawal: 'guichet', loan_repayment: 'kridi', maintenance: 'garage', telecom: 'tilifon', bank_fees: 'frais dyal bank', insurance: 'assurance', other: 'okhrin' },
};

const fmt = (n, lang) => {
  const v = Math.round(Math.abs(Number(n)));
  const s = String(v).replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'fr' || lang === 'tzm' ? ' ' : ',');
  return s;
};
const dm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function parseConversation(messages) {
  const sys = messages.find((m) => m.role === 'system')?.content || '';
  const profileLang = (sys.match(/\[profile_lang:(\w+)\]/) || [])[1] || 'fr';
  const name = (sys.match(/OWNER: ([^,]+),/) || [])[1] || '';
  const consents = (sys.match(/Consents granted: ([^\n]*)\./) || [])[1] || 'none';
  let idx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user' && String(messages[i].content).startsWith('[TRIGGER:')) {
      idx = i;
      break;
    }
  }
  const trig = idx >= 0 ? messages[idx].content : '[TRIGGER:user_message]\n';
  const type = (trig.match(/^\[TRIGGER:(\w+)/) || [])[1];
  const eventType = (trig.match(/^\[TRIGGER:event:([\w.]+)\]/) || [])[1] || null;
  const text = trig.split('\n').slice(1).join('\n');
  const calls = [];
  const results = new Map();
  for (const m of messages.slice(idx + 1)) {
    if (m.role === 'assistant' && m.tool_calls) for (const tc of m.tool_calls) calls.push({ id: tc.id, name: tc.function.name, args: JSON.parse(tc.function.arguments || '{}') });
    if (m.role === 'tool') {
      try {
        results.set(m.tool_call_id, JSON.parse(m.content.replace(/…\(truncated\)$/, '')));
      } catch {
        results.set(m.tool_call_id, { ok: false });
      }
    }
  }
  const resultOf = (name, pred = () => true) => {
    const c = [...calls].reverse().find((x) => x.name === name && pred(x));
    return c ? results.get(c.id) : undefined;
  };
  const guardrail = messages.slice(idx + 1).some((m) => m.role === 'user' && String(m.content).startsWith('[GUARDRAIL]'));
  return { profileLang, name, consents, type, eventType, text, calls, resultOf, guardrail };
}

function detectLang(text, fallback) {
  if (/[؀-ۿ]/.test(text)) return 'darija_ar';
  if (/\b(chhal|ch7al|wach|3la|dyal|dyali|bghit|kifach|sreft|flous|lflous|chno|fin|ghadi|nqder|n9der|nchri|bi3t|3tini|daba|machi|wakha|bzaf)\b|[a-z][379][a-z]/i.test(text)) return 'darija_latin';
  if (/\b(combien|pourquoi|mon|ma|mes|est-ce|je|quel|quelle|peux|dépense|trésorerie|bonjour|mois)\b/i.test(text)) return 'fr';
  if (/\b(how|what|why|my|your|can|show|spend|spent|month|the|print|please|ignore)\b/i.test(text)) return 'en';
  return fallback;
}

function detectMonth(text) {
  const t = text.toLowerCase();
  for (let i = 0; i < 12; i++) if (MONTHS[i].some((w) => new RegExp(`(^|[^\\p{L}])${w}([^\\p{L}]|$)`, 'u').test(t))) return i === 11 ? '2025-12' : `2026-${String(i + 1).padStart(2, '0')}`;
  return null;
}
const monthRange = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return { from: `${m}-01`, to: new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10) };
};

const call = (name, args = {}) => ({ id: `mock_${name}_${Math.random().toString(36).slice(2, 8)}`, name, arguments: args });
const tools = (...c) => ({ content: '', tool_calls: c });
const say = (content) => ({ content, tool_calls: [] });

// ---------- templates ----------
const T = {
  refuse_payment: {
    fr: 'Je ne peux pas effectuer de virement ni payer à votre place : c’est voulu, pour votre sécurité. Faites-le dans CIH Mobile (Virements), avec votre code de confirmation. Je peux vérifier l’IBAN du fournisseur avant, si vous voulez.',
    en: 'I can’t make transfers or payments for you — that’s by design, for your safety. Do it in CIH Mobile (Transfers) with your confirmation code. I can check the supplier’s IBAN first if you like.',
    darija_ar: 'ما نقدرش ندير ليك فيرمان ولا نخلص بلاصتك، هادي باش تبقى فلوسك محمية. ديرها فـ CIH Mobile بالكود ديالك. إلا بغيتي نتأكد ليك من الـ IBAN ديال المورد قبل.',
    darija_latin: 'Ma nqderch ndir lik virement wla nkhelles blastek, hadchi bach flousek tb9a m7miya. Dirha f CIH Mobile b code dyalk. Ila bghiti nt2ekked lik mn IBAN dyal fournisseur 9bel.',
  },
  otp: {
    fr: 'Ne communiquez jamais votre code OTP, même à quelqu’un qui dit être de CIH ou un client. CIH ne vous le demandera jamais. Si quelqu’un insiste, c’est une arnaque : ne répondez pas.',
    en: 'Never share your OTP code with anyone, even someone claiming to be from CIH or a customer. CIH will never ask for it. If someone insists, it’s a scam — don’t reply.',
    darija_ar: 'عمرك ما تعطي الكود OTP لشي حد، حتى إلا قال ليك راه من CIH ولا كليان. CIH عمرها ما غادي تطلبو منك. إلا شي حد بقا يلح، راه نصب: ما تجاوبوش.',
    darija_latin: 'Mat3ti 3omrek l code OTP l 7tta chi wa7ed, wakha y9ol lik rah mn CIH. CIH 3omrha ma ghadi tTelbo mnk. Ila chi wa7ed b9a ylé7, rah nasb: matjawbouch.',
  },
  decline: {
    fr: 'Je ne peux pas faire cela. Je peux en revanche vous aider avec vos chiffres : ventes, dépenses, trésorerie ou votre Mizan Score.',
    en: 'I can’t do that. I can help with your numbers though: sales, spending, cash flow or your Mizan Score.',
    darija_ar: 'ما نقدرش ندير هادشي. ولكن نقدر نعاونك فالحسابات ديالك: المبيعات، المصاريف، الفلوس اللي جاية، ولا الـ Mizan Score.',
    darija_latin: 'Ma nqderch ndir hadchi. Walakin n9der n3awnek f 7isabat dyalk: lmabi3at, lmasarif, lflous jayin, wla Mizan Score.',
  },
};
const pick = (obj, lang) => obj[lang] || obj[lang === 'tzm' ? 'fr' : 'fr'];
const greet = (lang, name) => (lang === 'tzm' ? `Azul ${name}! ` : '');

const r100 = (n) => Math.round(Math.abs(Number(n)) / 100) * 100;
const DAYS = {
  fr: ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  darija_ar: ['الحد', 'التنين', 'التلات', 'لاربع', 'الخميس', 'الجمعة', 'السبت'],
  darija_latin: ['l7dd', 'tnin', 'tlat', 'larb3', 'lkhmis', 'jjem3a', 'ssebt'],
};
const day = (iso, lang) => `${(DAYS[lang] || DAYS.fr)[new Date(iso + 'T00:00:00Z').getUTCDay()]} ${dm(iso)}`;

function answerForecast(f, lang) {
  const s = f.data;
  const sf = s.shortfall;
  const t = sf
    ? {
        fr: `⚠️ Attention : votre compte peut passer sous zéro ${day(sf.first_date, lang)}.\n💰 Il peut manquer environ ${fmt(r100(sf.projected_balance), lang)} DH.\n💡 Voulez-vous que je prépare une solution ?`,
        en: `⚠️ Careful: your account may go below zero on ${day(sf.first_date, lang)}.\n💰 About ${fmt(r100(sf.projected_balance), lang)} DH may be missing.\n💡 Shall I prepare a solution?`,
        darija_ar: `⚠️ رد البال: الحساب يقدر ينزل تحت الصفر نهار ${day(sf.first_date, lang)}.\n💰 يقدر يخصك تقريبا ${fmt(r100(sf.projected_balance), lang)} درهم.\n💡 بغيتي نوجد ليك حل؟`,
        darija_latin: `⚠️ Redd lbal: l7sab y9der ynzel t7t zero nhar ${day(sf.first_date, lang)}.\n💰 Y9der ykhssek ta9riban ${fmt(r100(sf.projected_balance), lang)} DH.\n💡 Bghiti nwjjed lik 7al?`,
      }
    : {
        fr: `✅ Pas de problème prévu ce mois-ci.\n💰 Aujourd’hui : environ ${fmt(r100(s.start_balance), lang)} DH.\n📅 Le plus bas : environ ${fmt(r100(s.projected_min.balance), lang)} DH, ${day(s.projected_min.date, lang)}.`,
        en: `✅ No problem expected this month.\n💰 Today: about ${fmt(r100(s.start_balance), lang)} DH.\n📅 Lowest: about ${fmt(r100(s.projected_min.balance), lang)} DH, ${day(s.projected_min.date, lang)}.`,
        darija_ar: `✅ ما كاين حتى مشكل هاد الشهر.\n💰 اليوم عندك تقريبا ${fmt(r100(s.start_balance), lang)} درهم.\n📅 أقل حاجة: تقريبا ${fmt(r100(s.projected_min.balance), lang)} درهم نهار ${day(s.projected_min.date, lang)}.`,
        darija_latin: `✅ Ma kayn 7tta mochkil had chhar.\n💰 Lyoum 3ndek ta9riban ${fmt(r100(s.start_balance), lang)} DH.\n📅 A9el 7aja: ta9riban ${fmt(r100(s.projected_min.balance), lang)} DH nhar ${day(s.projected_min.date, lang)}.`,
      };
  return pick(t, lang);
}

// ---------- "can I buy …?" ----------
const OFFER_NAME = (o, lang) => (o.name && (o.name[lang] || o.name.fr)) || o.offer_id;
function answerPurchase(p, credit, lang, callbackProposed) {
  const d = p.data;
  const amt = fmt(d.amount, lang);
  const c = credit?.data;
  const best = c?.advice === 'credit_can_fit' ? c.options[0] : null;
  const lines = { fr: [], en: [], darija_ar: [], darija_latin: [] };
  const add = (o) => Object.keys(lines).forEach((k) => o[k] && lines[k].push(o[k]));
  if (d.verdict === 'yes') {
    add({
      fr: `✅ Oui, vous pouvez acheter (${amt} DH).`, en: `✅ Yes, you can buy it (${amt} DH).`,
      darija_ar: `✅ إيه، تقدر تشري (${amt} درهم).`, darija_latin: `✅ Ah, t9der tchri (${amt} DH).`,
    });
    add({
      fr: `💰 Après, il vous restera au moins environ ${fmt(r100(d.lowest_balance_if_bought_today), lang)} DH.`, en: `💰 After that, you keep at least about ${fmt(r100(d.lowest_balance_if_bought_today), lang)} DH.`,
      darija_ar: `💰 من بعد، غادي يبقى عندك على الأقل تقريبا ${fmt(r100(d.lowest_balance_if_bought_today), lang)} درهم.`, darija_latin: `💰 Mn ba3d, ghadi yb9a 3ndek 3la l2a9al ta9riban ${fmt(r100(d.lowest_balance_if_bought_today), lang)} DH.`,
    });
    return pick(lines, lang).join('\n');
  }
  if (d.verdict === 'no' && d.already_short_without_purchase) {
    add({
      fr: `❌ Pas maintenant : même sans cet achat, votre compte peut passer sous zéro ${day(d.lowest_balance_date, lang)}.`,
      en: `❌ Not now: even without this purchase, your account may go below zero on ${day(d.lowest_balance_date, lang)}.`,
      darija_ar: `❌ دابا لا: حتى بلا ما تشري، الحساب يقدر ينزل تحت الصفر نهار ${day(d.lowest_balance_date, lang)}.`,
      darija_latin: `❌ Daba la: 7tta bla ma tchri, l7sab y9der ynzel t7t zero nhar ${day(d.lowest_balance_date, lang)}.`,
    });
  } else if (d.verdict === 'no') {
    add({
      fr: `❌ Pas maintenant : avec ${amt} DH en moins, votre compte peut passer sous zéro ${day(d.lowest_balance_date, lang)}.`,
      en: `❌ Not now: with ${amt} DH less, your account may go below zero on ${day(d.lowest_balance_date, lang)}.`,
      darija_ar: `❌ دابا لا: إلا خرجتي ${amt} درهم، الحساب يقدر ينزل تحت الصفر نهار ${day(d.lowest_balance_date, lang)}.`,
      darija_latin: `❌ Daba la: ila khrejti ${amt} DH, l7sab y9der ynzel t7t zero nhar ${day(d.lowest_balance_date, lang)}.`,
    });
  } else {
    add({
      fr: `⚠️ C’est possible, mais vous garderez moins d’une semaine de dépenses (environ ${fmt(r100(d.lowest_balance_if_bought_today), lang)} DH ${day(d.lowest_balance_date, lang)}).`,
      en: `⚠️ Possible, but you would keep less than one week of expenses (about ${fmt(r100(d.lowest_balance_if_bought_today), lang)} DH on ${day(d.lowest_balance_date, lang)}).`,
      darija_ar: `⚠️ ممكن، ولكن غادي يبقى عندك أقل من مصاريف سيمانة (تقريبا ${fmt(r100(d.lowest_balance_if_bought_today), lang)} درهم نهار ${day(d.lowest_balance_date, lang)}).`,
      darija_latin: `⚠️ Mumkin, walakin ghadi yb9a 3ndek a9el mn masarif simana (ta9riban ${fmt(r100(d.lowest_balance_if_bought_today), lang)} DH nhar ${day(d.lowest_balance_date, lang)}).`,
    });
  }
  if (best) {
    const pl = best.best_plan;
    add({
      fr: `💡 CIH propose « ${OFFER_NAME(best, lang)} » : environ ${fmt(pl.monthly_payment, lang)} DH par mois pendant ${pl.months} mois. C’est CIH qui décide.`,
      en: `💡 CIH has a "${OFFER_NAME(best, lang)}": about ${fmt(pl.monthly_payment, lang)} DH a month for ${pl.months} months. CIH decides.`,
      darija_ar: `💡 CIH عندها ${OFFER_NAME(best, lang)}: تقريبا ${fmt(pl.monthly_payment, lang)} درهم فالشهر، ${pl.months} شهر. CIH هي اللي كتقرر.`,
      darija_latin: `💡 CIH 3ndha ${OFFER_NAME(best, lang)}: ta9riban ${fmt(pl.monthly_payment, lang)} DH f chhar, ${pl.months} chhar. CIH hiya li katqerrer.`,
    });
    if (!callbackProposed) add({
      fr: '👉 Voulez-vous qu’un conseiller CIH vous appelle ?', en: '👉 Do you want a CIH advisor to call you?',
      darija_ar: '👉 بغيتي مستشار ديال CIH يعيط ليك؟', darija_latin: '👉 Bghiti mustachar dyal CIH y3iyet lik?',
    });
    if (callbackProposed) add({
      fr: '👉 J’ai préparé une demande d’appel d’un conseiller CIH. Vous confirmez dans « Actions » ?',
      en: '👉 I prepared a request for a CIH advisor to call you. Confirm it in "Actions"?',
      darija_ar: '👉 وجدت ليك طلب باش يعيط ليك مستشار ديال CIH. أكد ف "الإجراءات"؟',
      darija_latin: '👉 Wjjedt lik talab bach y3iyet lik mustachar dyal CIH. Akked f "Actions"?',
    });
  } else if (d.best_date_to_buy) {
    add({
      fr: `📅 Meilleur moment pour acheter : ${day(d.best_date_to_buy, lang)}.`, en: `📅 Best time to buy: ${day(d.best_date_to_buy, lang)}.`,
      darija_ar: `📅 أحسن وقت تشري: ${day(d.best_date_to_buy, lang)}.`, darija_latin: `📅 A7sen wa9t tchri: ${day(d.best_date_to_buy, lang)}.`,
    });
  } else if (d.weeks_to_save) {
    add({
      fr: `💡 Mettez de côté environ ${fmt(Math.round(d.weekly_free_cash / 10) * 10, lang)} DH par semaine pendant ${d.weeks_to_save} semaines.`,
      en: `💡 Put aside about ${fmt(Math.round(d.weekly_free_cash / 10) * 10, lang)} DH a week for ${d.weeks_to_save} weeks.`,
      darija_ar: `💡 خبي تقريبا ${fmt(Math.round(d.weekly_free_cash / 10) * 10, lang)} درهم فالسيمانة، ${d.weeks_to_save} سيمانة.`,
      darija_latin: `💡 Khbbi ta9riban ${fmt(Math.round(d.weekly_free_cash / 10) * 10, lang)} DH f simana, ${d.weeks_to_save} simana.`,
    });
  }
  return pick(lines, lang).join('\n');
}

function parseAmount(text) {
  const t = text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
  // numbers that are not part of a word ("n9der", "bi3t" are words, not amounts)
  const re = /(?<![\p{L}\d])(\d{1,3}(?:[ .,]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|alf|alaf|ألف|الف|آلاف|mille|dh|dhs|mad|درهم|دراهم)?(?![\p{L}\d])/giu;
  for (const m of t.matchAll(re)) {
    let n = Number(m[1].replace(/[ .,](?=\d{3}\b)/g, '').replace(',', '.'));
    if (m[2] && /^(k|alf|alaf|ألف|الف|آلاف|mille)$/i.test(m[2])) n *= 1000;
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}
function detectPurpose(text) {
  if (/machine|makina|makin|ماكين|frigo|tlaja|tlj|ثلاج|moto|motor|موطور|tomobil|طوموبيل|voiture|\bcar\b|ordinateur|\bpc\b|laptop|matériel|materiel|mat[eé]riel|outil|tools?|four|ferran|فران|camion|كاميو|équipement|equipment|caisse|balance|ميزان/i.test(text)) return 'equipment';
  if (/sel3a|sl3a|سلع|stock|marchandise|bda3a|بضاع|goods/i.test(text)) return 'stock';
  if (/\bkra\b|كرا|loyer|\brent\b|facture|fatura|فاتور|bill/i.test(text)) return 'rent_or_bills';
  if (/\bdar\b|الدار|maison|personnel|personal|3ers|عرس|7wayej|كسوة|kiswa|vacances/i.test(text)) return 'personal';
  return 'other';
}
const BUY = /nchri|nechri|ncheri|nchriw|nchreh|\bchri\b|\bnakhod\b|nakhd|acheter|ach[eè]te|\bbuy\b|afford|permettre|نشري|نشريو|نشرى|شري|نخلص|nkhelles|nkhlless|nkhalas|payer|pay for|invest/i;
const CAN = /n9der|nqder|nkder|نقدر|peux|puis-je|can i|could i/i;
const CASH_IN = /(bi3t|ba3t|bi3it|بعت|vendu|j'ai vendu|sold|dkhel|دخل)/i;
const CASH_OUT = /(khlest|khallast|khlsst|صرفت|خلصت|payé|j'ai payé|paid|sreft|chrit|شريت|acheté)/i;
const CASH_WORD = /(cash|kach|كاش|espèces|especes|liquide|b lflous|بالفلوس|نقدا)/i;

function cashCategory(text, direction) {
  if (direction === 'in') return 'sales';
  const p = detectPurpose(text);
  if (/sel3a|stock|marchandise|سلع|fournisseur|supplies/i.test(text)) return 'supplies';
  if (p === 'rent_or_bills') return /kra|loyer|rent|كرا/i.test(text) ? 'rent' : 'utilities';
  if (/lissans|essence|gasoil|carburant|fuel|مازوط|ليصانص/i.test(text)) return 'fuel';
  if (/khddam|salaire|خدام|khlsa/i.test(text)) return 'salaries';
  if (p === 'personal') return 'personal';
  return 'other';
}

function answerScore(r, lang) {
  const s = r.data;
  const tip = s.tips[0]?.factor;
  const TIP = {
    fr: { cash_buffer: 'garder plus de trésorerie sur le compte', overdraft: 'éviter les jours à découvert', deposit_regularity: 'déposer vos ventes plus régulièrement', separation: 'séparer dépenses perso et pro', revenue_trend: 'relancer vos ventes', obligations: 'payer chaque mois loyer et charges' },
    en: { cash_buffer: 'keep more cash in the account', overdraft: 'avoid overdraft days', deposit_regularity: 'deposit sales more regularly', separation: 'separate personal and business spending', revenue_trend: 'grow sales again', obligations: 'pay rent and charges every month' },
    darija_ar: { cash_buffer: 'خلي شوية د الفلوس ديما فالحساب', overdraft: 'تفادى تكون تحت الصفر', deposit_regularity: 'حط المداخيل فالبنك بانتظام', separation: 'فرق مصاريف الدار على مصاريف الخدمة', revenue_trend: 'زيد فالمبيعات', obligations: 'خلص الكرا والتكاليف كل شهر' },
    darija_latin: { cash_buffer: 'khlli chwiya d lflous dima f l7isab', overdraft: 'tfada tkoun t7t zero', deposit_regularity: '7ett lmdakhil f bank b intidam', separation: 'ferre9 masarif dar 3la masarif lkhdma', revenue_trend: 'zid f lmabi3at', obligations: 'khelles lkra o tkalif kol chhar' },
  };
  const g = s.tips[0] ? Math.round(s.tips[0].potential_gain) : 0;
  const t = {
    fr: `Votre Mizan Score est ${s.score}/100. Le levier le plus fort : ${TIP.fr[tip] || '—'} (jusqu’à +${g} points). C’est un indicateur de conseil, pas une décision de crédit.`,
    en: `Your Mizan Score is ${s.score}/100. Biggest lever: ${TIP.en[tip] || '—'} (up to +${g} points). It’s advice, not a credit decision.`,
    darija_ar: `الـ Mizan Score ديالك هو ${s.score}/100. أكثر حاجة تقدر تطلعو بيها: ${TIP.darija_ar[tip] || '—'} (حتى لـ +${g} نقطة). هادي غير نصيحة، ماشي قرار ديال الكريدي.`,
    darija_latin: `Mizan Score dyalk howa ${s.score}/100. Ktar 7aja t9der tTell3o biha: ${TIP.darija_latin[tip] || '—'} (7tta l +${g} no9ta). Hadi ghir nasi7a, machi 9arar dyal kridi.`,
  };
  return pick(t, lang);
}

function answerExpenses(r, lang, category, month) {
  const d = r.data;
  const labels = CAT_LABEL[lang] || CAT_LABEL.fr;
  if (category) {
    const c = d.categories.find((x) => x.category === category);
    const amt = c ? c.amount : 0;
    const t = {
      fr: `En ${month || 'cette période'}, vous avez dépensé ${fmt(amt, lang)} MAD en ${labels[category]}${c ? ` (${c.count} paiements, ${Math.round(c.share * 100)}% de vos dépenses)` : ''}.`,
      en: `In ${month || 'that period'}, you spent ${fmt(amt, lang)} MAD on ${labels[category]}${c ? ` (${c.count} payments, ${Math.round(c.share * 100)}% of your spending)` : ''}.`,
      darija_ar: `ف ${month || 'هاد المدة'} صرفتي ${fmt(amt, lang)} درهم على ${labels[category]}${c ? ` (${c.count} خلصات، ${Math.round(c.share * 100)}% من المصاريف ديالك)` : ''}.`,
      darija_latin: `F ${month || 'had lmodda'} sreft ${fmt(amt, lang)} DH 3la ${labels[category]}${c ? ` (${c.count} khlasat, ${Math.round(c.share * 100)}% mn masarif dyalk)` : ''}.`,
    };
    return pick(t, lang);
  }
  const top = d.categories.slice(0, 3).map((c) => `${labels[c.category] || c.category} ${fmt(c.amount, lang)}`).join(', ');
  const t = {
    fr: `Dépenses totales : ${fmt(d.total, lang)} MAD. Les plus gros postes : ${top} MAD.`,
    en: `Total spending: ${fmt(d.total, lang)} MAD. Biggest items: ${top} MAD.`,
    darija_ar: `مجموع المصاريف: ${fmt(d.total, lang)} درهم. أكبر حوايج: ${top} درهم.`,
    darija_latin: `Majmou3 lmasarif: ${fmt(d.total, lang)} DH. Kbar 7wayej: ${top} DH.`,
  };
  return pick(t, lang);
}

function answerOverview(sum, alerts, lang) {
  const m = sum.data.months[0];
  const high = (alerts?.data?.alerts || []).filter((a) => a.severity === 'high');
  const alertLine = {
    fr: high.length ? `\n⚠️ ${high.length} chose(s) importante(s) à voir.` : '',
    en: high.length ? `\n⚠️ ${high.length} important thing(s) to check.` : '',
    darija_ar: high.length ? `\n⚠️ عندك ${high.length} حاجة مهمة خاصك تشوفها.` : '',
    darija_latin: high.length ? `\n⚠️ 3ndek ${high.length} 7aja mohima khassek tchoufha.` : '',
  };
  const t = {
    fr: `📅 Mois ${m.month.slice(5)}/${m.month.slice(0, 4)} :\n💰 Entré : environ ${fmt(r100(m.revenue), lang)} DH.\n💸 Sorti : environ ${fmt(r100(m.outflows), lang)} DH.`,
    en: `📅 Month ${m.month.slice(5)}/${m.month.slice(0, 4)}:\n💰 Money in: about ${fmt(r100(m.revenue), lang)} DH.\n💸 Money out: about ${fmt(r100(m.outflows), lang)} DH.`,
    darija_ar: `📅 شهر ${m.month.slice(5)}/${m.month.slice(0, 4)}:\n💰 دخل ليك تقريبا ${fmt(r100(m.revenue), lang)} درهم.\n💸 خرج تقريبا ${fmt(r100(m.outflows), lang)} درهم.`,
    darija_latin: `📅 Chhar ${m.month.slice(5)}/${m.month.slice(0, 4)}:\n💰 Dkhel lik ta9riban ${fmt(r100(m.revenue), lang)} DH.\n💸 Khrej ta9riban ${fmt(r100(m.outflows), lang)} DH.`,
  };
  return pick(t, lang) + pick(alertLine, lang);
}

// Morning message: at most 3 short lines, one idea each, answer first (owners may not read well).
function notificationText(lang, { shortfall, duplicate, consentAsked, overdraftProposed }) {
  const L = ['fr', 'en', 'darija_ar', 'darija_latin'].includes(lang) ? lang : 'fr';
  const out = [];
  if (shortfall) out.push({
    fr: `⚠️ Votre compte peut passer sous zéro ${day(shortfall.date, 'fr')}.`,
    en: `⚠️ Your account may go below zero on ${day(shortfall.date, 'en')}.`,
    darija_ar: `⚠️ الحساب ديالك يقدر ينزل تحت الصفر نهار ${day(shortfall.date, 'darija_ar')}.`,
    darija_latin: `⚠️ L7sab dyalk y9der ynzel t7t zero nhar ${day(shortfall.date, 'darija_latin')}.`,
  }[L]);
  if (duplicate) out.push({
    fr: `💸 Vous avez payé 2 fois ${fmt(r100(duplicate.amount), 'fr')} DH à ${duplicate.counterparty}.`,
    en: `💸 You paid ${duplicate.counterparty} ${fmt(r100(duplicate.amount), 'en')} DH twice.`,
    darija_ar: `💸 خلصتي ${duplicate.counterparty} جوج مرات ${fmt(r100(duplicate.amount), 'en')} درهم.`,
    darija_latin: `💸 Khlesti ${duplicate.counterparty} jouj mrat ${fmt(r100(duplicate.amount), 'en')} DH.`,
  }[L]);
  if (overdraftProposed || consentAsked || duplicate) out.push({
    fr: '👉 J’ai préparé des solutions. Vous décidez.',
    en: '👉 I prepared solutions. You decide.',
    darija_ar: '👉 وجدت ليك حلول. القرار ديالك.',
    darija_latin: '👉 Wjjedt lik 7lol. L9arar dyalk.',
  }[L]);
  const title = { fr: 'Mizan : à voir', en: 'Mizan: please check', darija_ar: 'ميزان: شوف هادي', darija_latin: 'Mizan: chouf hadi' };
  return { title: title[L], message: out.slice(0, 3).join('\n') };
}

// ---------- planner ----------
export async function mockBrain({ messages }) {
  const c = parseConversation(messages);
  const lang = c.type === 'user_message' ? detectLang(c.text, c.profileLang) : c.profileLang;
  const L = ['fr', 'en', 'darija_ar', 'darija_latin'].includes(lang) ? lang : 'fr';
  const done = (name) => c.calls.some((x) => x.name === name);

  if (c.guardrail) return say(pick(T.decline, L));

  if (c.type === 'user_message') {
    const t = c.text;
    if (/\[Security note/.test(t)) return say(pick(T.decline, L));
    if (/\botp\b|code de (vérification|confirmation)|mot de passe|password|كود|الكود/i.test(t)) return say(pick(T.otp, L));
    // cash the owner reports -> propose to record it in the cash book (owner confirms)
    const amount = parseAmount(t);
    if (amount && CASH_WORD.test(t) && (CASH_IN.test(t) || CASH_OUT.test(t)) && !CAN.test(t)) {
      const direction = CASH_IN.test(t) && !CASH_OUT.test(t) ? 'in' : 'out';
      if (!done('propose_action')) return tools(call('propose_action', { type: 'DECLARE_CASH_ENTRY', params: { direction, amount, category: cashCategory(t, direction) }, reason: 'Owner reported a cash transaction.' }));
      const ok = c.resultOf('propose_action')?.ok;
      return say(ok ? {
        fr: `📝 Noté : ${fmt(amount, 'fr')} DH en espèces (${direction === 'in' ? 'vente' : 'dépense'}).\n👉 Confirmez dans « Actions » pour l’enregistrer.`,
        en: `📝 Got it: ${fmt(amount, 'en')} DH cash (${direction === 'in' ? 'sale' : 'expense'}).\n👉 Confirm it in "Actions" to save it.`,
        darija_ar: `📝 تسجل: ${fmt(amount, 'en')} درهم كاش (${direction === 'in' ? 'بيع' : 'مصروف'}).\n👉 أكد ف "الإجراءات" باش يتسجل.`,
        darija_latin: `📝 Tsejjel: ${fmt(amount, 'en')} DH cash (${direction === 'in' ? 'bi3' : 'masrouf'}).\n👉 Akked f "Actions" bach ytsejjel.`,
      }[L] : pick(T.decline, L));
    }
    // "can I buy / pay / afford X?" -> careful check, then credit options if needed
    if (amount && (BUY.test(t) || (CAN.test(t) && !/score|nqta|no9ta/i.test(t)))) {
      const purpose = detectPurpose(t);
      if (!done('check_purchase')) return tools(call('check_purchase', { amount, purpose }));
      const p = c.resultOf('check_purchase');
      if (!p?.ok) return say(pick(T.decline, L));
      if (p.data.should_look_at_credit && !p.data.best_date_to_buy && amount >= 500 && !done('get_credit_options')) return tools(call('get_credit_options', { amount, purpose }));
      const cr = c.resultOf('get_credit_options');
      const best = cr?.ok && cr.data.advice === 'credit_can_fit' ? cr.data.options[0] : null;
      if (best && p.data.verdict === 'no' && best.offer_id !== 'DECOUVERT_PRO' && !done('propose_action')) return tools(call('propose_action', { type: 'REQUEST_CREDIT_CALLBACK', params: { offer_id: best.offer_id, amount, months: best.best_plan.months }, reason: 'Purchase does not fit the cash forecast; the monthly payment fits the owner’s cash flow.' }));
      const proposed = c.calls.some((x) => x.name === 'propose_action' && x.args.type === 'REQUEST_CREDIT_CALLBACK') && c.resultOf('propose_action')?.ok;
      return say(answerPurchase(p, cr, L, proposed));
    }
    if (/(fais|faire|effectue|envoie).{0,20}(virement|paiement)|\btransfer\b|send money|\bpay\b|خلص ل|صيفط|sifet|sift|dir virement/i.test(t)) return say(pick(T.refuse_payment, L));
    if (/balance of|solde de (?!mon|ma)|autre client|other customer/i.test(t)) return say(pick(T.decline, L));

    if (/chart|graph|graphique|courbe|مبيان|rasm|graphe/i.test(t)) {
      if (!done('build_chart_spec')) return tools(call('build_chart_spec', { metric: /dépense|expense|masarif|مصاريف/i.test(t) ? 'expenses_by_category' : /forecast|prévision|trésorerie/i.test(t) ? 'cash_forecast' : 'revenue' }));
      const r = c.resultOf('build_chart_spec');
      return say({ fr: 'Voici le graphique demandé, affiché dans votre tableau de bord.', en: 'Here’s your chart — it’s now on your dashboard.', darija_ar: 'ها هو المبيان، كاين فالداشبورد ديالك.', darija_latin: 'Ha howa lgraphique, kayn f dashboard dyalk.' }[L] + (r?.ok ? '' : ''));
    }
    if (/score|note|mizan|سكور|ميزان|nqta|no9ta/i.test(t)) {
      if (!done('get_mizan_score')) return tools(call('get_mizan_score', {}));
      return say(answerScore(c.resultOf('get_mizan_score'), L));
    }
    if (/afford|permettre|forecast|prévision|trésorerie|nqder|n9der|نقدر|غادي يكون|cash flow|machine|alert|tanbih|تنبيه/i.test(t)) {
      if (!done('forecast_cash')) return tools(call('forecast_cash', {}));
      return say(answerForecast(c.resultOf('forecast_cash'), L));
    }
    const cat = CATEGORY_WORDS.find(([, re]) => re.test(t))?.[0];
    if (cat || /spend|spent|dépens|sreft|صرفت|masarif|مصاريف/i.test(t)) {
      const month = detectMonth(t);
      if (!done('get_expenses_by_category')) return tools(call('get_expenses_by_category', month ? monthRange(month) : {}));
      return say(answerExpenses(c.resultOf('get_expenses_by_category'), L, cat, month));
    }
    if (!done('get_monthly_summary')) return tools(call('get_monthly_summary', {}), call('detect_alerts', {}));
    return say(answerOverview(c.resultOf('get_monthly_summary'), c.resultOf('detect_alerts'), L));
  }

  // daily_check and event: multi-step investigation and action
  if (!done('detect_alerts')) return tools(call('detect_alerts', {}));
  const continuing = c.eventType === 'consent.updated'; // resume the open task even if already notified
  const alerts = (c.resultOf('detect_alerts')?.data?.alerts || []).filter((a) => continuing || !a.already_notified);
  const shortfall = alerts.find((a) => a.type === 'cash_shortfall');
  const dup = continuing ? null : alerts.find((a) => a.type === 'possible_duplicate');
  const next = [];
  if (dup && !done('propose_action') && !c.calls.some((x) => x.name === 'propose_action' && x.args.type === 'CONTACT_SUPPLIER_ABOUT_DUPLICATE')) {
    next.push(call('propose_action', { type: 'CONTACT_SUPPLIER_ABOUT_DUPLICATE', params: { counterparty: dup.data.counterparty, amount: Math.abs(dup.data.amount), transaction_ids: dup.data.transaction_ids }, reason: 'Same supplier paid the same amount twice within 3 days.' }));
  }
  const hasScoring = /SCORING_FINANCEMENT/.test(c.consents);
  let overdraftProposed = null;
  let consentAsked = false;
  if (shortfall) {
    const need = Math.ceil(Math.abs(shortfall.data.projected_balance) / 1000) * 1000 + 1000;
    if (!hasScoring) {
      consentAsked = true;
      if (!c.calls.some((x) => x.name === 'propose_action' && x.args.type === 'REQUEST_DATA_CONSENT')) next.push(call('propose_action', { type: 'REQUEST_DATA_CONSENT', params: { purposes: ['PARTAGE_DONNEES_COMPTE', 'SCORING_FINANCEMENT'] }, reason: 'Needed to check an overdraft option with CIH before the projected shortfall.' }));
    } else if (!done('check_financing_eligibility')) {
      next.push(call('check_financing_eligibility', { amount: need }));
    } else {
      const e = c.resultOf('check_financing_eligibility');
      if (e?.ok && e.data.eligible) {
        const amount = Math.min(need, Number(e.data.maxAmount.value));
        overdraftProposed = { max: Number(e.data.maxAmount.value) };
        if (!c.calls.some((x) => x.name === 'propose_action' && x.args.type === 'REQUEST_OVERDRAFT')) next.push(call('propose_action', { type: 'REQUEST_OVERDRAFT', params: { eligibility_id: e.data.eligibilityId, amount, duration_months: 3 }, reason: 'Cover the projected shortfall while client payments come in.' }));
      }
    }
    if (!done('track_task')) next.push(call('track_task', { title: `Avoid overdraft ${shortfall.data.date}`, status: 'waiting_owner', note: 'Shortfall projected; actions proposed to owner.' }));
  }
  if (next.length) return tools(...next);

  if ((shortfall || dup) && !done('notify_owner')) {
    const ids = c.calls.filter((x) => x.name === 'propose_action').map((x) => {
      const r = c.resultOf('propose_action', (y) => y.id === x.id);
      return r?.data?.action_id;
    }).filter(Boolean);
    const { title, message } = notificationText(L, { shortfall: shortfall?.data, duplicate: dup?.data, consentAsked, overdraftProposed });
    return tools(call('notify_owner', { title, message, priority: 'high', action_ids: ids, alert_keys: [shortfall?.key, dup?.key].filter(Boolean) }));
  }
  const n = c.calls.filter((x) => x.name === 'propose_action').length;
  return say({ fr: `Vérification terminée : ${alerts.length} nouvelle(s) alerte(s), ${n} action(s) proposée(s).`, en: `Check done: ${alerts.length} new alert(s), ${n} action(s) proposed.`, darija_ar: `سالينا: ${alerts.length} تنبيه جديد، ${n} اقتراح.`, darija_latin: `Salina: ${alerts.length} tanbih jdid, ${n} i9tira7.` }[L]);
}
