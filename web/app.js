import { STRINGS, UI_LANGS, UI_LANG_FOR, t } from './i18n.js';
import { barChart, hbarChart, lineChart, balanceBeam } from './charts.js';

// ---------- state ----------
const S = {
  biz: localStorage.getItem('mz_biz') || 'biz_fatima',
  lang: localStorage.getItem('mz_lang') || null,
  tab: 'home',
  data: null,
  chats: {}, // biz -> [{role, content, charts, proposals}]
  lastRun: null,
  pendingDecision: null,
  carnet: null, // { carnet: [...debts], receivables }
  debts: null, // { suppliers, loans, summary, credit_factor } — what the shop owes
  payPart: null, // id of the supplier debt whose partial-payment box is open
  scan: null, // { rows, source, dropped, photo } while the owner checks a scanned page
  toast: null,
  autoRead: localStorage.getItem('mz_autoread') !== '0', // on by default: owners may not read well
};
const $ = (id) => document.getElementById(id);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) e.append(kid instanceof Node ? kid : String(kid));
  return e;
};
const fill = (node, ...kids) => { if (!node) return; node.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false)); };
const L = () => S.lang;
const tr = (key, vars) => t(L(), key, vars);

// ---------- formatting ----------
const nf = () => new Intl.NumberFormat(L() === 'en' ? 'en-GB' : 'fr-FR', { maximumFractionDigits: 0 });
const money = (v) => nf().format(Math.round(Number(v)));
const dm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const monthShort = (ym) => new Intl.DateTimeFormat(STRINGS[L()].locale, { month: 'short', timeZone: 'UTC' }).format(new Date(`${ym}-15T00:00:00Z`));
const pct = (x) => `${x > 0 ? '+' : ''}${Math.round(x)}%`;

// ---------- API ----------
async function api(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await res.json().catch(() => ({}));
  if (!res.ok && !j.error && !('ok' in j)) throw new Error(`HTTP ${res.status}`);
  return j;
}
const loadState = async () => {
  const q = `business_id=${encodeURIComponent(S.biz)}`;
  const [data, carnet, debts] = await Promise.all([api(`/api/state?${q}`), api(`/api/carnet?${q}`).catch(() => null), api(`/api/payables?${q}`).catch(() => null)]);
  S.data = data;
  S.carnet = carnet && !carnet.error ? carnet : null;
  S.debts = debts && !debts.error ? debts : null;
  return S.data;
};

// ---------- language ----------
function applyLang() {
  const s = STRINGS[L()];
  document.documentElement.lang = L() === 'ar' ? 'ar' : L() === 'tzm' ? 'zgh' : L();
  document.documentElement.dir = s.dir;
  document.body.classList.toggle('tfng', L() === 'tzm');
  for (const n of document.querySelectorAll('[data-i18n]')) n.textContent = tr(n.dataset.i18n);
  $('ask').placeholder = tr('ask_placeholder');
  $('mic').setAttribute('aria-label', tr('speak'));
  $('send').setAttribute('aria-label', tr('send'));
  const langs = $('langs');
  fill(langs, ...UI_LANGS.map((code) => h('button', { type: 'button', 'aria-pressed': String(code === L()), class: code === 'tzm' ? 'tf' : null, on: { click: () => setLang(code) } }, STRINGS[code].lang_name)));
}
function setLang(code) {
  S.lang = code;
  localStorage.setItem('mz_lang', code);
  applyLang();
  renderAll();
}

// ---------- tabs ----------
function setTab(tab) {
  S.tab = tab;
  for (const b of document.querySelectorAll('.tabbar button')) {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  for (const v of ['home', 'agent', 'actions', 'insights', 'carnet', 'debts']) $(`view-${v}`).hidden = v !== tab;
  if (tab === 'agent') setTimeout(() => $('ask').focus(), 50);
}

// ---------- alerts as sentences ----------
function alertSentence(a) {
  const d = a.data || {};
  const cat = (c) => tr(`categories.${c}`);
  switch (a.type) {
    case 'overdraft_now': return tr('alerts.overdraft_now', { balance: money(d.balance) });
    case 'cash_shortfall': return tr('alerts.cash_shortfall', { date: dm(d.date), days: d.days_away, trigger: d.likely_trigger ? tr('alerts.cash_shortfall_trigger', { who: d.likely_trigger.counterparty }) : '' });
    case 'low_cash_ahead': return tr('alerts.low_cash_ahead', { balance: money(d.balance), date: dm(d.date) });
    case 'possible_duplicate': return tr('alerts.possible_duplicate', { amount: money(Math.abs(d.amount)), who: d.counterparty, d1: dm(d.dates[0]), d2: dm(d.dates[1]) });
    case 'spending_spike': return tr('alerts.spending_spike', { category: cat(d.category), amount: money(d.amount), pct: d.increase_pct });
    case 'seasonal_event': return tr('alerts.seasonal_event', { event: tr(`events.${d.event}`), days: d.days_away, pct: d.last_time ? d.last_time.revenue_change_pct : 0 });
    case 'score_milestone': return tr('alerts.score_milestone', { threshold: d.threshold, score: d.score });
    case 'mixed_spending': return tr('alerts.mixed_spending', { pct: Math.round(d.personal_or_unclassified_share * 100) });
    case 'sales_drop': return tr('alerts.sales_drop', { pct: d.drop_pct });
    case 'upcoming_payment': return tr('alerts.upcoming_payment', { date: dm(d.date), who: d.counterparty, amount: money(d.amount), ok: d.enough_money ? tr('alerts.upcoming_ok') : '' });
    case 'idle_cash': return tr('alerts.idle_cash', { weekly: money(d.suggested_weekly_saving) });
    case 'high_bank_fees': return tr('alerts.high_bank_fees', { amount: money(d.amount) });
    case 'many_cash_withdrawals': return tr('alerts.many_cash_withdrawals', { count: d.count, amount: money(d.total) });
    case 'mostly_cash_sales': return tr('alerts.mostly_cash_sales', { pct: Math.round(d.cash_share * 100) });
    case 'no_recent_deposit': return tr('alerts.no_recent_deposit', { days: d.days_since });
    case 'declare_cash_reminder': return tr('alerts.declare_cash_reminder', { days: d.days_since });
    case 'best_month': return tr('alerts.best_month', { month: monthShort(d.month) });
    case 'supplier_overdue': return tr('alerts.supplier_overdue', { count: d.count, amount: money(d.amount), name: d.oldest?.supplier_name || '' });
    case 'supplier_due_soon': return tr('alerts.supplier_due_soon', { when: d.days <= 0 ? tr('debts.due_today') : tr('debts.due_in', { n: d.days }), name: d.supplier_name, amount: money(d.amount), ok: d.enough_money === false ? tr('alerts.supplier_short') : d.enough_money ? tr('alerts.supplier_ok') : '' });
    case 'money_owed': return tr('alerts.money_owed', { amount: money(d.total_open), name: d.oldest.customer_name, days: d.oldest.age_days, cover: d.covers_shortfall ? tr('alerts.money_owed_cover') : '' });
    default: return a.type;
  }
}
// Careful wording: "maybe" when the agent is not sure, plus one simple thing to do.
function alertText(a) {
  const base = (a.confidence === 'medium' ? tr('maybe') : '') + alertSentence(a);
  const adv = a.suggestion?.advice ? tr(`advice.${a.suggestion.advice}`) : '';
  return { base, adv: adv && !adv.startsWith('advice.') ? `💡 ${adv}` : '' };
}
function alertBlock(a) {
  const { base, adv } = alertText(a);
  return h('div', { class: `alert ${a.severity}` }, h('p', {}, base), adv ? h('p', { class: 'advice' }, adv) : null, speakBtn(`${base} ${adv}`));
}

// ---------- freshness: "last updated on …" ----------
function updatedLine(ts, until) {
  if (!ts) return null;
  const d = new Date(ts);
  const loc = STRINGS[L()].locale;
  const date = new Intl.DateTimeFormat(loc, { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
  const time = new Intl.DateTimeFormat(loc, { hour: '2-digit', minute: '2-digit' }).format(d);
  const title = until ? tr('data_until', { date: `${until.slice(8, 10)}/${until.slice(5, 7)}/${until.slice(0, 4)}` }) : '';
  return h('p', { class: 'updated', title }, `🕒 ${tr('updated_on', { date, time })}`);
}

// ---------- HOME ----------
function renderHome() {
  const d = S.data;
  if (!d) return;
  const v = $('view-home');
  const pending = d.agent.pending_actions;
  const latest = d.agent.notifications[0];
  const top = d.alerts.find((a) => a.severity === 'high');
  let voice;
  if (latest && pending.length) {
    voice = h('article', { class: 'voice arrive' },
      h('p', { class: 'voice-who' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), 'Mizan'),
      h('p', { class: 'voice-text', dir: 'auto' }, latest.message),
      h('div', { class: 'voice-actions' }, h('button', { type: 'button', class: 'btn btn-primary', on: { click: () => setTab('actions') } }, `${tr('see_actions')} (${pending.length})`), speakBtn(latest.message)));
  } else if (top) {
    voice = h('article', { class: 'voice' },
      h('p', { class: 'voice-who' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), 'Mizan'),
      h('p', { class: 'voice-text' }, alertText(top).base),
      alertText(top).adv ? h('p', { class: 'voice-advice' }, alertText(top).adv) : null,
      h('div', { class: 'voice-actions' }, h('button', { type: 'button', class: 'btn btn-primary', on: { click: () => runDaily() } }, tr('demo_check')), speakBtn(`${alertText(top).base} ${alertText(top).adv}`)));
  } else {
    voice = h('article', { class: 'voice calm' }, h('p', { class: 'voice-who' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), 'Mizan'), h('p', { class: 'voice-text' }, tr('all_good')), h('div', { class: 'voice-actions' }, speakBtn(tr('all_good'))));
  }

  const bal = d.forecast.start_balance;
  const lm = d.kpis.last_month;
  const pm = d.kpis.previous_month;
  const revDelta = pm && pm.revenue ? ((lm.revenue / pm.revenue) - 1) * 100 : null;

  const sc = d.score;
  const tip = sc.tips[0]?.factor;
  const scoreCard = h('button', { type: 'button', class: 'score', on: { click: () => setTab('insights') }, 'aria-label': `${tr('score_title')} ${sc.score}/100` },
    balanceBeam(sc.score, tr('score_title')),
    h('div', {},
      h('p', { class: 'score-num', dir: 'ltr' }, String(sc.score), h('small', {}, ' /100')),
      h('p', { class: 'score-band' }, `${tr('score_title')} · ${tr(`bands.${sc.band}`)}`),
      tip ? h('p', { class: 'score-tip' }, tr('score_tip', { tip: tr(`tips.${tip}`) })) : null));

  const others = d.alerts.filter((a) => a !== top || latest);
  fill(v, 
    voice,
    h('div', { class: 'balance' }, h('p', { class: 'balance-label' }, tr('balance_today')), h('p', { class: `balance-value ${bal < 0 ? 'neg' : ''}` }, money(bal), h('small', {}, 'MAD')), updatedLine(d.kpis.balance?.updated_at, d.freshness?.bank_data_until), speakBtn(`${tr('balance_today')} : ${money(bal)} DH`)),
    h('button', { type: 'button', class: 'btn btn-cash', on: { click: () => openCash() } }, tr('cash.open')),
    S.carnet?.receivables?.total_open
      ? h('button', { type: 'button', class: 'home-carnet', on: { click: () => setTab('carnet') } }, h('strong', {}, tr('carnet.home_line', { amount: money(S.carnet.receivables.total_open) })), h('span', {}, `${tr('carnet.customers', { n: S.carnet.receivables.customers_open })} · ${tr('carnet.open_carnet')} →`))
      : null,
    S.debts?.summary?.suppliers?.total_owed
      ? h('button', { type: 'button', class: `home-carnet home-debts ${S.debts.summary.suppliers.overdue.length ? 'late' : ''}`, on: { click: () => setTab('debts') } }, h('strong', {}, tr('debts.home_line', { amount: money(S.debts.summary.suppliers.total_owed) })), h('span', {}, `${S.debts.summary.suppliers.overdue.length ? tr('debts.overdue_n', { n: S.debts.summary.suppliers.overdue.length }) : S.debts.summary.suppliers.next_due ? tr('debts.next', { name: S.debts.summary.suppliers.next_due.supplier_name, amount: money(S.debts.summary.suppliers.next_due.left), date: dm(S.debts.summary.suppliers.next_due.due_date) }) : ''} →`))
      : null,
    h('section', { class: 'month' },
      h('h3', {}, `${tr('last_month')} · ${monthShort(lm.month)}`),
      h('div', { class: 'month-grid' },
        h('div', {}, h('p', { class: 'k' }, tr('sales')), h('p', { class: 'v' }, money(lm.revenue))),
        h('div', {}, h('p', { class: 'k' }, tr('spending')), h('p', { class: 'v' }, money(lm.outflows))),
        h('div', {}, h('p', { class: 'k' }, tr('net')), h('p', { class: `v ${lm.net < 0 ? 'neg' : ''}` }, money(lm.net)))),
      h('p', { class: 'delta' }, [revDelta !== null ? `${tr('sales')} ${tr('vs_prev', { pct: pct(revDelta) })}` : '', lm.overdraft_days ? ` · ${tr('overdraft_days', { n: lm.overdraft_days })}` : ''].join('')),
      updatedLine(lm.updated_at, d.freshness?.bank_data_until),
      speakBtn(`${tr('last_month')}. ${tr('sales')} : ${money(lm.revenue)} DH. ${tr('spending')} : ${money(lm.outflows)} DH. ${tr('net')} : ${money(lm.net)} DH.`)),
    scoreCard,
    updatedLine(sc.updated_at, d.freshness?.bank_data_until),
    others.length ? h('section', { class: 'list' }, ...others.slice(0, 6).map(alertBlock), updatedLine(d.alerts_updated_at, d.freshness?.bank_data_until)) : null,
  );
}

// ---------- AGENT (chat) ----------
const chat = () => (S.chats[S.biz] ||= []);
function renderChat() {
  const c = $('chat');
  const msgs = [
    h('label', { class: 'autoread' }, h('input', { type: 'checkbox', ...(S.autoRead ? { checked: '' } : {}), on: { change: (e) => { S.autoRead = e.target.checked; localStorage.setItem('mz_autoread', S.autoRead ? '1' : '0'); if (!S.autoRead) stopSpeaking(); } } }), ` 🔊 ${tr('auto_read')}`),
    h('div', { class: 'msg agent' }, tr('agent_intro'), h('div', { class: 'msg-tools' }, speakBtn(tr('agent_intro')))),
  ];
  for (const m of chat()) {
    if (m.role === 'user') msgs.push(h('div', { class: 'msg me', dir: 'auto' }, m.content));
    else if (m.role === 'thinking') msgs.push(h('div', { class: 'msg agent thinking' }, tr('thinking')));
    else {
      const box = h('div', { class: 'msg agent', dir: 'auto' }, m.content);
      for (const spec of m.charts || []) box.append(chartFromSpec(spec));
      if (m.proposals?.length) box.append(h('div', { class: 'prepared' }, m.proposals.map((p) => tr(`action_types.${p.type}`)).join(' · '), ' — ', h('button', { type: 'button', class: 'link-btn', on: { click: () => setTab('actions') } }, tr('tab_actions'))));
      box.append(h('div', { class: 'msg-tools' }, speakBtn(m.content)));
      msgs.push(box);
    }
  }
  fill(c, ...msgs);
  c.scrollTop = c.scrollHeight;
  fill($('chips'), ...tr('suggestions').map((s) => h('button', { type: 'button', dir: 'auto', on: { click: () => ask(s) } }, s)));
}

async function ask(text) {
  text = String(text || '').trim();
  if (!text || S.busy) return;
  S.busy = true;
  const history = chat().filter((m) => m.role === 'user' || m.role === 'agent').slice(-6).map((m) => ({ role: m.role === 'agent' ? 'assistant' : 'user', content: m.content }));
  chat().push({ role: 'user', content: text }, { role: 'thinking' });
  renderChat();
  try {
    const r = await api('/api/agent', { business_id: S.biz, message: text, history });
    chat().pop();
    if (r.error) throw new Error(r.error.message);
    chat().push({ role: 'agent', content: r.reply, charts: r.charts, proposals: r.proposals });
    if (S.autoRead) speak(r.reply);
    showRun(r, 'Question du client');
    await refresh();
  } catch {
    chat().pop();
    chat().push({ role: 'agent', content: tr('error_network') });
  } finally {
    S.busy = false;
    renderChat();
  }
}

// voice in / voice out
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const speechLang = () => ({ ar: 'ar-MA', fr: 'fr-FR', en: 'en-US', tzm: 'fr-FR' })[L()];
let rec = null;
function toggleMic() {
  if (!SR) return;
  if (rec) {
    rec.stop();
    return;
  }
  rec = new SR();
  rec.lang = speechLang();
  rec.interimResults = false;
  rec.onresult = (e) => {
    const text = e.results[0][0].transcript;
    $('ask').value = text;
    ask(text);
    $('ask').value = '';
  };
  rec.onend = () => {
    rec = null;
    $('mic').classList.remove('recording');
    $('ask').placeholder = tr('ask_placeholder');
  };
  $('mic').classList.add('recording');
  $('ask').placeholder = tr('listening');
  rec.start();
}
const canSpeak = 'speechSynthesis' in window;
let voices = [];
if (canSpeak) {
  voices = speechSynthesis.getVoices();
  speechSynthesis.addEventListener?.('voiceschanged', () => { voices = speechSynthesis.getVoices(); });
}
// Language of a text: Arabic script -> Arabic voice; Darija in Latin letters -> French voice reads it best.
function voiceFor(text) {
  const isAr = /[؀-ۿ]/.test(text);
  const want = isAr ? ['ar-MA', 'ar-SA', 'ar'] : L() === 'en' && !/\b(wach|dyal|daba|ghadi|3ndek)\b/i.test(text) ? ['en-GB', 'en-US', 'en'] : ['fr-FR', 'fr-MA', 'fr'];
  for (const w of want) {
    const v = voices.find((x) => x.lang?.toLowerCase().replace('_', '-') === w.toLowerCase()) || voices.find((x) => x.lang?.toLowerCase().startsWith(w.toLowerCase()));
    if (v) return { voice: v, lang: v.lang };
  }
  return { voice: null, lang: want[0] };
}
function cleanForSpeech(text) {
  return String(text)
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\u{FE0F}]/gu, '')
    .replace(/\bDH\b/g, L() === 'en' ? 'dirhams' : 'dirhams')
    .replace(/\bMAD\b/g, 'dirhams')
    .replace(/(\d{2})\/(\d{2})/g, '$1 / $2')
    .replace(/\s+/g, ' ')
    .trim();
}
function stopSpeaking() {
  if (canSpeak) speechSynthesis.cancel();
  document.querySelectorAll('.speak.on').forEach((b) => b.classList.remove('on'));
}
function speak(text, btn) {
  if (!canSpeak) {
    consoleNote(tr('no_voice'));
    return;
  }
  stopSpeaking();
  const clean = cleanForSpeech(text);
  if (!clean) return;
  const { voice, lang } = voiceFor(text);
  // Short chunks: some browsers stop reading long texts.
  const chunks = clean.match(/[^.!?؟\n]+[.!?؟]?/g) || [clean];
  chunks.forEach((c, i) => {
    const u = new SpeechSynthesisUtterance(c.trim());
    u.lang = lang;
    if (voice) u.voice = voice;
    u.rate = 0.92; // a little slower: easier to follow
    if (btn && i === chunks.length - 1) u.onend = () => btn.classList.remove('on');
    speechSynthesis.speak(u);
  });
  btn?.classList.add('on');
}
// A "listen" button for any text the AI produced.
function speakBtn(text) {
  if (!canSpeak || !text) return null;
  const b = h('button', { type: 'button', class: 'speak', 'aria-label': tr('listen') }, tr('listen'));
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    if (b.classList.contains('on')) return stopSpeaking();
    speak(text, b);
  });
  return b;
}

// ---------- CASH (the owner declares cash sales and expenses) ----------
const CASH = { direction: 'in', category: 'sales', categories: { in: ['sales', 'other_income'], out: ['supplies', 'rent', 'salaries', 'fuel', 'transport', 'utilities', 'maintenance', 'personal', 'other'] } };
function renderCashForm() {
  fill($('cash-dir'), ...['in', 'out'].map((dir) => h('button', { type: 'button', class: `big-choice ${CASH.direction === dir ? 'on' : ''}`, 'aria-pressed': String(CASH.direction === dir), on: { click: () => { CASH.direction = dir; CASH.category = CASH.categories[dir][0]; renderCashForm(); } } }, tr(`cash.${dir}`))));
  fill($('cash-cats'), ...CASH.categories[CASH.direction].map((c) => h('button', { type: 'button', class: `cat-choice ${CASH.category === c ? 'on' : ''}`, 'aria-pressed': String(CASH.category === c), on: { click: () => { CASH.category = c; renderCashForm(); } } }, tr(`cash_categories.${c}`))));
  $('cash-title').textContent = tr('cash.title');
  $('cash-amount-label').textContent = tr('cash.amount');
  $('cash-cat-label').textContent = tr('cash.category');
  $('cash-note').textContent = tr('cash.note');
  $('cash-save').textContent = tr('cash.save');
  $('cash-cancel').textContent = tr('cancel');
}
function openCash() {
  CASH.direction = 'in';
  CASH.category = 'sales';
  $('cash-amount').value = '';
  $('cash-error').hidden = true;
  renderCashForm();
  $('cash-dialog').showModal();
  if (S.autoRead) speak(`${tr('cash.title')}. ${tr('cash.note')}`);
  setTimeout(() => $('cash-amount').focus(), 50);
}
async function saveCash(e) {
  e.preventDefault();
  const amount = Number(String($('cash-amount').value).replace(/[\s,]/g, '').replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660));
  if (!(amount >= 1 && amount <= 200000)) {
    $('cash-error').textContent = tr('cash.error');
    $('cash-error').hidden = false;
    return;
  }
  const r = await api('/api/cash', { business_id: S.biz, direction: CASH.direction, amount, category: CASH.category });
  if (r.error) {
    $('cash-error').textContent = tr('cash.error');
    $('cash-error').hidden = false;
    return;
  }
  $('cash-dialog').close();
  consoleNote(`Cash déclaré : ${CASH.direction === 'in' ? '+' : '-'}${amount} MAD (${CASH.category}) — stocké sous l’identifiant haché du client`);
  if (S.autoRead) speak(tr('cash.saved'));
  await refresh();
}
async function deleteCash(id) {
  await api('/api/cash', { business_id: S.biz, delete_id: id });
  await refresh();
}
function cashBookCard(d) {
  const b = d.cash_book;
  if (!b) return null;
  return h('section', { class: 'chart-card' },
    h('h3', {}, tr('cash.book')),
    b.entries_count
      ? h('div', {},
        h('div', { class: 'month-grid' },
          h('div', {}, h('p', { class: 'k' }, tr('cash.received')), h('p', { class: 'v' }, money(b.cash_in))),
          h('div', {}, h('p', { class: 'k' }, tr('cash.paid')), h('p', { class: 'v' }, money(b.cash_out))),
          h('div', {}, h('p', { class: 'k' }, tr('net')), h('p', { class: `v ${b.net < 0 ? 'neg' : ''}` }, money(b.net)))),
        h('ul', { class: 'cash-list' }, ...b.recent.map((e) => h('li', {}, h('span', {}, `${dm(e.date)} · ${tr(`cash_categories.${e.category}`)}`), h('span', { class: e.direction === 'in' ? 'pos' : 'neg' }, `${e.direction === 'in' ? '+' : '−'}${money(e.amount)}`), h('button', { type: 'button', class: 'link-btn', on: { click: () => deleteCash(e.id) } }, tr('cash.delete'))))))
      : h('p', { class: 'empty' }, tr('cash.empty')),
    h('p', { class: 'hint' }, tr('cash.note')),
    h('button', { type: 'button', class: 'btn btn-cash', on: { click: () => openCash() } }, tr('cash.open')),
    updatedLine(b.updated_at));
}

// ---------- ACTIONS (approval queue) ----------
function paramsLine(a) {
  const p = a.params;
  switch (a.type) {
    case 'REQUEST_DATA_CONSENT': return p.purposes.map((x) => tr(`consent_purposes.${x}`)).join(' + ');
    case 'SEND_PAYMENT_LINK': return `${money(p.amount)} MAD · ${p.description}${p.customer_name ? ` · ${p.customer_name}` : ''}`;
    case 'CREATE_QR_CODE': return `${p.type}${p.amount ? ` · ${money(p.amount)} MAD` : ''}`;
    case 'REQUEST_OVERDRAFT': return `${money(p.amount)} MAD · ${p.duration_months} ${L() === 'ar' ? 'شهور' : L() === 'en' ? 'months' : 'mois'}`;
    case 'CONTACT_SUPPLIER_ABOUT_DUPLICATE': return `${money(p.amount)} MAD · ${p.counterparty}`;
    case 'SET_CASH_RESERVE_GOAL': return `${money(p.weekly_amount)} MAD / ${L() === 'ar' ? 'سيمانة' : L() === 'en' ? 'week' : 'semaine'} → ${money(p.target_amount)} MAD`;
    case 'DECLARE_SUPPLIER_DEBT': return `${p.supplier_name} · ${money(p.amount)} MAD${p.due_date ? ` · ${dm(p.due_date)}` : ''}`;
    case 'DECLARE_CASH_ENTRY': return `${p.direction === 'in' ? '+' : '−'}${money(p.amount)} MAD · ${tr(`cash_categories.${p.category}`)}`;
    case 'REQUEST_CREDIT_CALLBACK': return `${money(p.amount)} MAD${p.months ? ` · ${p.months} ${L() === 'ar' ? 'شهر' : L() === 'en' ? 'months' : 'mois'}` : ''}`;
    default: return '';
  }
}

function resultBlock(a) {
  const r = a.result;
  if (!r) return a.error ? h('p', { class: 'result' }, a.error.message) : null;
  switch (a.type) {
    case 'SEND_PAYMENT_LINK':
      return h('div', { class: 'result' }, `${tr('result_link')} : `, h('a', { href: r.url, target: '_blank', rel: 'noopener' }, r.url), ' ', h('a', { href: r.share_url, target: '_blank', rel: 'noopener' }, tr('share_whatsapp')),
        r.debt_id && r.message ? h('div', {}, h('p', { class: 'hint' }, `${tr('result_reminder')} :`), h('p', { class: 'draft', dir: 'auto' }, r.message), speakBtn(r.message)) : null);
    case 'CONTACT_SUPPLIER_ABOUT_DUPLICATE': {
      const btn = h('button', { type: 'button', class: 'link-btn' }, tr('copy'));
      btn.addEventListener('click', async () => {
        await navigator.clipboard?.writeText(r.draft_message);
        btn.textContent = tr('copied');
      });
      return h('div', { class: 'result' }, tr('result_draft'), h('p', { class: 'draft', dir: 'ltr' }, r.draft_message), btn);
    }
    case 'REQUEST_OVERDRAFT': return h('p', { class: 'result' }, tr('result_overdraft', { amount: money(r.authorizedAmount.value), date: r.endDate }));
    case 'REQUEST_DATA_CONSENT': return h('p', { class: 'result' }, tr('result_consent'));
    case 'SET_CASH_RESERVE_GOAL': return h('p', { class: 'result' }, tr('result_goal'));
    case 'CREATE_QR_CODE': return h('p', { class: 'result' }, 'QR ✓');
    case 'DECLARE_CASH_ENTRY': return h('p', { class: 'result' }, tr('result_cash'));
    case 'DECLARE_SUPPLIER_DEBT': return h('p', { class: 'result' }, tr('result_supplier'));
    case 'REQUEST_CREDIT_CALLBACK': return h('p', { class: 'result' }, tr('result_callback'));
    default: return null;
  }
}

function renderActions() {
  const d = S.data;
  if (!d) return;
  const pending = d.agent.pending_actions;
  const badge = $('badge');
  badge.hidden = !pending.length;
  badge.textContent = String(pending.length);
  const v = $('view-actions');
  const kids = [h('h3', { class: 'section-title' }, tr('waiting'))];
  if (!pending.length) kids.push(h('p', { class: 'empty' }, tr('nothing_waiting')));
  for (const a of pending) {
    kids.push(h('article', { class: 'card pending' },
      h('h4', {}, tr(`action_types.${a.type}`)),
      h('p', { class: 'params', dir: 'auto' }, paramsLine(a)),
      h('p', { class: 'reason' }, `${tr('why')} : ${tr(`action_why.${a.type}`)}`),
      speakBtn(`${tr(`action_types.${a.type}`)}. ${paramsLine(a).replace(/MAD/g, 'DH')}. ${tr('why')} : ${tr(`action_why.${a.type}`)}`),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-primary', on: { click: () => startDecision(a, 'approve') } }, tr('approve')),
        h('button', { type: 'button', class: 'btn', on: { click: () => startDecision(a, 'reject') } }, tr('reject'))),
      a.needs_otp ? h('p', { class: 'lock' }, '🔒 OTP') : null));
  }
  const done = d.agent.recent_actions;
  if (done.length) {
    kids.push(h('h3', { class: 'section-title' }, tr('history')));
    for (const a of done) kids.push(h('article', { class: 'card' }, h('h4', {}, tr(`action_types.${a.type}`), ' ', h('span', { class: `status ${a.status}` }, tr(`status.${a.status}`))), h('p', { class: 'params', dir: 'auto' }, paramsLine(a)), resultBlock(a)));
  }
  fill(v, ...kids);
}

function startDecision(a, decision) {
  S.pendingDecision = { action: a, decision };
  if (decision === 'reject') return decide();
  if (a.type === 'REQUEST_DATA_CONSENT') {
    fill($('consent-purposes'), ...a.params.purposes.map((p) => h('li', {}, tr(`consent_purposes.${p}`))));
    $('consent-dialog').showModal();
    return;
  }
  if (a.needs_otp) {
    $('otp').value = '';
    $('otp-error').hidden = true;
    $('otp-what').textContent = `${tr(`action_types.${a.type}`)} · ${paramsLine(a)}`;
    $('otp-dialog').showModal();
    setTimeout(() => $('otp').focus(), 50);
    return;
  }
  decide();
}

async function decide(otp) {
  const { action, decision } = S.pendingDecision;
  const r = await api('/api/approve', { business_id: S.biz, action_id: action.id, decision, otp });
  if (!r.ok && r.error?.code === 'OTP_INVALID') {
    $('otp-error').textContent = tr('otp_wrong');
    $('otp-error').hidden = false;
    if (!$('otp-dialog').open) $('otp-dialog').showModal();
    return false;
  }
  S.pendingDecision = null;
  if (r.follow_up) showRun(r.follow_up, 'Accord du client → l’agent reprend sa tâche');
  else consoleNote(decision === 'approve' ? `Action exécutée par le client : ${action.type}` : `Action refusée par le client : ${action.type}`);
  await refresh();
  return true;
}

// ---------- INSIGHTS ----------
function chartFromSpec(spec) {
  const fmt = (v) => money(v);
  if (spec.metric === 'expenses_by_category') return hbarChart({ labels: spec.x.map((k) => tr(`categories.${k.replace('category.', '')}`)), values: spec.series[0].values, label: tr('expenses_30d'), fmt });
  if (spec.metric === 'cash_forecast') return lineChart({ labels: spec.x.map(dm), values: spec.series[0].values, low: spec.series[1]?.values, high: spec.series[2]?.values, label: tr('forecast_30d'), fmt, annotate: spec.annotations?.[0] ? { x: dm(spec.annotations[0].x), label: tr('below_zero') } : null });
  if (spec.metric === 'score_history') return lineChart({ labels: spec.x.map((x) => monthShort(x.slice(0, 7))), values: spec.series[0].values, label: tr('score_history'), fmt: (v) => String(v), zeroLine: false, yRange: [0, 100] });
  return barChart({ labels: spec.x.map(monthShort), values: spec.series[0].values, label: tr('revenue_12m'), fmt });
}
function renderInsights() {
  const d = S.data;
  if (!d) return;
  const c = d.charts;
  const card = (title, spec, legend) => h('section', { class: 'chart-card' }, h('h3', {}, title), chartFromSpec(spec), legend || null, updatedLine(spec.updated_at, d.freshness?.bank_data_until));
  const sc = d.score;
  fill($('view-insights'), 
    card(tr('forecast_30d'), c.cash_forecast, h('p', { class: 'legend' }, h('span', {}, h('i', { style: 'background:rgba(30,139,195,.3)' }), tr('forecast_range')), h('span', {}, h('i', { style: 'background:#B42318' }), tr('below_zero')))),
    card(tr('revenue_12m'), c.revenue),
    card(tr('expenses_30d'), c.expenses),
    h('section', { class: 'chart-card' }, h('h3', {}, `${tr('score_title')} · ${sc.score}/100`), chartFromSpec(c.score_history),
      h('ul', { class: 'purposes' }, ...sc.factors.map((f) => h('li', {}, `${tr(`factors.${f.key}`)} : ${Math.round(f.points)}/${f.max}`))),
      h('p', { class: 'hint' }, tr('score_note')),
      updatedLine(sc.updated_at, d.freshness?.bank_data_until),
      speakBtn(`${tr('score_title')} : ${sc.score} / 100. ${tr('score_note')}`)),
    cashBookCard(d),
  );
}

// ---------- CARNET (money customers owe the shop: the paper "kridi" notebook) ----------
function toast(text) {
  S.toast = text;
  renderCarnet();
  if (S.autoRead) speak(text);
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { S.toast = null; renderCarnet(); }, 6000);
}
const ageDays = (iso) => {
  const today = S.carnet?.receivables?.as_of;
  return today ? Math.max(0, Math.round((Date.parse(today) - Date.parse(iso)) / 86400000)) : 0;
};

// Photo -> smaller JPEG in the browser (max 1280 px, quality 0.8) before it leaves the phone.
async function shrinkPhoto(file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = dataUrl;
  });
  const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}

async function scanPhoto(file) {
  if (!file) return;
  S.scanning = true;
  renderCarnet();
  try {
    const photo = await shrinkPhoto(file);
    const r = await api('/api/carnet', { business_id: S.biz, scan: { mime: 'image/jpeg', image_base64: photo.split(',')[1] } });
    if (r.error) throw new Error(r.error.message);
    S.scan = { rows: r.extracted.map((x) => ({ ...x })), source: r.source, dropped: r.dropped, photo };
    consoleNote(`Carnet scanné : ${r.extracted.length} ligne(s) · source ${r.source === 'gemini' ? 'Gemini (vision)' : 'démo hors ligne'} · rien n’est enregistré avant confirmation`);
    if (S.autoRead) speak(tr('carnet.check'));
  } catch {
    S.scan = null;
    toast(tr('carnet.error_photo'));
  } finally {
    S.scanning = false;
    $('carnet-file').value = '';
    renderCarnet();
  }
}

async function confirmScan() {
  const rows = S.scan.rows.filter((r) => r.customer_name && Number(r.amount) > 0).map((r) => ({ customer_name: r.customer_name, amount: Number(r.amount), date: r.date || undefined, note: r.note || undefined, source: 'scan' }));
  if (!rows.length) return toast(tr('carnet.error'));
  const r = await api('/api/carnet', { business_id: S.biz, add: rows });
  if (r.error) return toast(tr('carnet.error'));
  S.scan = null;
  S.carnet = r;
  consoleNote(`Carnet : ${rows.length - (r.errors?.length || 0)} dette(s) enregistrée(s), stockées sous l’identifiant haché du client · hors solde bancaire`);
  await refresh();
  toast(tr('carnet.saved'));
}

async function addByHand(e) {
  e.preventDefault();
  const f = e.target;
  const amount = Number(String(f.amount.value).replace(/[\s,]/g, '').replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660));
  const r = await api('/api/carnet', { business_id: S.biz, add: { customer_name: f.who.value.trim(), amount } });
  if (r.error) return toast(tr('carnet.error'));
  S.carnet = r;
  await refresh();
}

async function remindDebt(d, btn) {
  btn.disabled = true;
  const r = await api('/api/carnet', { business_id: S.biz, remind_id: d.id });
  btn.disabled = false;
  if (r.error) return toast(r.error.message);
  consoleNote(`Mizan a préparé un lien de paiement CIH pour ${d.customer_name} (${money(d.amount)} MAD) · en attente de l’accord du client`);
  await refresh();
  toast(tr('carnet.reminder_ready'));
  setTimeout(() => setTab('actions'), 900);
}

async function simulatePaid(d, btn) {
  btn.disabled = true;
  try {
    const r = await api('/api/simulate-event', { business_id: S.biz, type: 'payment_link.paid', payment_link_id: d.payment_link_id });
    showRun(r.response?.agent || { trace: [], proposals: [], flags: [], brain: [] }, `Webhook CIH payment_link.paid · signature HMAC ${r.signature_verified ? 'vérifiée' : 'REJETÉE'} · dette marquée payée`);
    await refresh();
    toast(tr('carnet.paid_now', { name: d.customer_name, amount: money(d.amount) }));
  } finally {
    btn.disabled = false;
  }
}

async function deleteDebt(id) {
  await api('/api/carnet', { business_id: S.biz, delete_id: id });
  await refresh();
}

function scanReview() {
  const s = S.scan;
  const rowInput = (row, key, attrs = {}) => h('input', { value: row[key] ?? '', 'aria-label': tr(`carnet.${key === 'customer_name' ? 'name' : key}`), dir: key === 'customer_name' ? 'auto' : 'ltr', ...attrs, on: { input: (e) => { row[key] = e.target.value; } } });
  return h('section', { class: 'scan-review' },
    s.photo ? h('img', { src: s.photo, alt: '' }) : null,
    h('span', { class: 'scan-src' }, s.source === 'gemini' ? tr('carnet.from_ai') : tr('carnet.from_demo')),
    h('p', { class: 'hint' }, tr('carnet.check'), s.dropped ? ` ${tr('carnet.dropped', { n: s.dropped })}` : ''),
    h('div', { class: 'scan-labels' }, h('span', {}, tr('carnet.name')), h('span', {}, tr('carnet.amount')), h('span', {}, tr('carnet.date')), h('span', {})),
    ...s.rows.map((row, i) => h('div', { class: 'scan-row' },
      rowInput(row, 'customer_name', { maxlength: '60' }),
      rowInput(row, 'amount', { inputmode: 'decimal', maxlength: '8' }),
      rowInput(row, 'date', { type: 'date' }),
      h('button', { type: 'button', class: 'x', 'aria-label': tr('carnet.remove_row'), on: { click: () => { s.rows.splice(i, 1); renderCarnet(); } } }, '✕'))),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn btn-primary', on: { click: confirmScan } }, `${tr('carnet.confirm')} (${s.rows.length})`),
      h('button', { type: 'button', class: 'btn btn-quiet', on: { click: () => { S.scan = null; renderCarnet(); } } }, tr('carnet.discard'))));
}

function debtItem(d) {
  const remind = h('button', { type: 'button', class: 'btn', on: { click: (e) => remindDebt(d, e.currentTarget) } }, tr('carnet.remind'));
  const pay = h('button', { type: 'button', class: 'btn btn-quiet', on: { click: (e) => simulatePaid(d, e.currentTarget) } }, tr('carnet.simulate_pay'));
  return h('li', { class: `debt ${d.status}` },
    h('span', { class: 'who', dir: 'auto' }, d.customer_name, h('span', { class: `tag ${d.status}` }, tr(`carnet.status.${d.status}`))),
    h('span', { class: 'amt', dir: 'ltr' }, `${money(d.amount)} DH`),
    h('span', { class: 'meta', dir: 'auto' }, [dm(d.date), tr('carnet.age', { n: ageDays(d.date) }), d.note].filter(Boolean).join(' · ')),
    h('span', {}),
    d.status === 'paid' ? null : h('div', { class: 'row' },
      d.status === 'open' ? remind : null,
      d.status === 'reminded' && d.payment_link_id ? pay : null,
      h('button', { type: 'button', class: 'link-btn', on: { click: () => deleteDebt(d.id) } }, tr('carnet.delete'))));
}

function renderCarnet() {
  const v = $('view-carnet');
  if (!v) return;
  const c = S.carnet;
  const rcv = c?.receivables;
  const kids = [];
  if (rcv) {
    const cs = rcv.covers_shortfall;
    const old = rcv.oldest[0];
    const headText = rcv.count_open ? `${tr('carnet.owed')} ${money(rcv.total_open)} DH. ${tr('carnet.customers', { n: rcv.customers_open })}.` : tr('carnet.empty');
    kids.push(h('section', { class: 'carnet-head' },
      h('h3', {}, tr('carnet.title')),
      rcv.count_open
        ? [h('p', { class: 'carnet-sub' }, tr('carnet.owed')),
          h('p', { class: 'carnet-total', dir: 'ltr' }, money(rcv.total_open), h('small', {}, 'DH')),
          h('p', { class: 'carnet-sub' }, `${tr('carnet.customers', { n: rcv.customers_open })}${old ? ` · ${tr('carnet.oldest', { name: old.customer_name, days: old.age_days })}` : ''}`),
          cs ? h('p', { class: `carnet-cover ${cs.covers ? '' : 'partly'}` }, tr(cs.covers ? 'carnet.covers' : 'carnet.partly', { date: dm(cs.shortfall_date) })) : null]
        : h('p', { class: 'carnet-sub' }, tr('carnet.empty')),
      updatedLine(rcv.updated_at),
      speakBtn(`${headText} ${cs ? tr(cs.covers ? 'carnet.covers' : 'carnet.partly', { date: dm(cs.shortfall_date) }) : ''}`)));
  }
  kids.push(h('button', { type: 'button', class: 'btn btn-scan', disabled: S.scanning || null, on: { click: () => $('carnet-file').click() } }, S.scanning ? tr('carnet.scanning') : tr('carnet.scan')));
  if (S.scan) kids.push(scanReview());
  if (S.toast) kids.push(h('p', { class: 'toast', role: 'status' }, S.toast));
  const debts = c?.carnet || [];
  const open = debts.filter((d) => d.status !== 'paid');
  const paid = debts.filter((d) => d.status === 'paid');
  if (open.length) kids.push(h('h3', { class: 'section-title' }, tr('carnet.list')), h('ul', { class: 'debt-list' }, ...open.map(debtItem)));
  kids.push(h('form', { class: 'add-debt', on: { submit: addByHand } },
    h('input', { name: 'who', placeholder: tr('carnet.name'), maxlength: '60', required: true, dir: 'auto', 'aria-label': tr('carnet.name') }),
    h('input', { name: 'amount', placeholder: 'DH', inputmode: 'decimal', maxlength: '8', required: true, dir: 'ltr', 'aria-label': tr('carnet.amount') }),
    h('button', { type: 'submit', class: 'btn' }, tr('carnet.add'))));
  if (paid.length) kids.push(h('h3', { class: 'section-title' }, tr('carnet.history')), h('ul', { class: 'debt-list' }, ...paid.slice(0, 10).map(debtItem)));
  kids.push(h('p', { class: 'hint' }, tr('carnet.note')));
  fill(v, ...kids);
}

// ---------- console (behind the scenes) ----------
function showRun(r, label) {
  S.lastRun = { r, label };
  renderConsole();
}
function consoleNote(text) {
  S.lastRun = { r: null, label: text };
  renderConsole();
}
function renderConsole() {
  const run = $('run');
  if (S.lastRun) {
    const { r, label } = S.lastRun;
    if (!r) fill(run, h('p', {}, label));
    else {
      const brain = (r.brain || []).join(', ') || '—';
      const security = r.flags?.length ? r.flags.map((f) => h('span', { class: 'pill warn' }, f.split(':').slice(0, 2).join(': '))) : [h('span', { class: 'pill ok' }, 'aucun signal de sécurité')];
      fill(run, 
        h('p', {}, h('strong', {}, label)),
        h('div', { class: 'run-meta' }, h('span', { class: 'pill' }, `cerveau : ${brain}`), h('span', { class: 'pill' }, `${r.trace.length} appels d’outils`), h('span', { class: 'pill' }, `${r.proposals.length} action(s) proposée(s)`), ...security),
        h('ol', { class: 'steps' }, ...r.trace.map((s) => h('li', {}, h('span', { class: 'n' }, `#${s.step}`), h('span', {}, h('code', {}, s.tool), h('span', { class: 'args', dir: 'auto' }, JSON.stringify(s.args).slice(0, 220))), h('span', { class: `pill ${s.ok ? 'ok' : 'bad'}` }, s.ok ? 'ok' : s.error || 'refusé')))),
        r.llm_errors?.length ? h('p', { class: 'muted' }, `Repli automatique : ${r.llm_errors.map((e) => `${e.provider} ${e.status || ''}`).join(', ')}`) : null,
      );
    }
  }
  const d = S.data;
  if (!d) return;
  const statusPill = (s) => h('span', { class: `pill ${s.startsWith('functional') ? 'ok' : s.startsWith('excluded') ? 'bad' : s.startsWith('future') ? '' : 'warn'}` }, s.startsWith('functional') ? 'fonctionnel' : s.startsWith('simulated') ? 'simulé (contrat CIH)' : s.startsWith('future') ? 'futur' : 'exclu volontairement');
  fill($('cih'), h('p', { class: 'muted' }, `Mode : ${d.cih.mode === 'mock' ? 'sandbox CIH simulée (contrat BaaS Pro v1.0)' : 'serveur sandbox CIH'} · cerveau : ${d.agent.brain_chain.join(' → ')}`),
    h('table', { class: 'cih-table' }, h('tbody', {}, ...d.cih.integration.map((row) => h('tr', {}, h('td', {}, h('code', {}, row.service), h('div', { class: 'use' }, row.use)), h('td', {}, statusPill(row.status)))))));
  fill($('audit'), ...(d.agent.audit.length ? d.agent.audit.map((a) => h('li', {}, h('span', { class: 'who' }, a.actor), h('span', {}, h('code', {}, a.action)), h('span', { class: 'hash', title: 'Empreinte chaînée' }, a.hash))) : [h('li', {}, h('span', { class: 'muted' }, 'Aucune entrée.'))]));
}

// ---------- header ----------
function renderHead() {
  const p = S.data?.profile;
  if (!p) return;
  $('hello').textContent = tr('greeting', { name: p.owner_first_name });
  $('hello').classList.toggle('tf', L() === 'tzm');
  $('biz').textContent = `${p.display_name} · ${p.city}`;
  $('avatar').textContent = p.owner_first_name.slice(0, 1);
}

// ---------- "JE DOIS": what the shop owes suppliers and lenders ----------
async function debtsCall(body, okText) {
  const r = await api('/api/payables', { business_id: S.biz, ...body });
  if (r.error) {
    S.debtsToast = r.error.message && /left to pay|between|after the purchase/.test(r.error.message) ? `${tr('debts.error')} (${r.error.message})` : tr('debts.error');
    renderDebts();
    return false;
  }
  S.debts = r;
  S.payPart = null;
  S.debtsToast = okText || null;
  await refresh(); // the forecast and the score change too
  if (okText && S.autoRead) speak(okText);
  return true;
}
function supplierItem(d) {
  const today = S.debts.summary.as_of;
  const left = Math.round((d.amount - (d.paid || 0)) * 100) / 100;
  const days = Math.round((Date.parse(d.due_date) - Date.parse(today)) / 86400000);
  const st = d.status === 'paid' ? 'paid' : days < 0 ? 'late' : days <= 7 ? 'soon' : 'open';
  const when = d.status === 'paid' ? `${tr('debts.status.paid')} · ${dm(d.paid_at.slice(0, 10))}` : days < 0 ? tr('debts.late', { n: -days }) : days === 0 ? tr('debts.due_today') : tr('debts.due_in', { n: days });
  const part = S.payPart === d.id
    ? h('form', { class: 'add-debt pay-part', on: { submit: (e) => { e.preventDefault(); debtsCall({ pay: { id: d.id, amount: Number(String(e.target.amt.value).replace(/[\s,]/g, '')) } }, tr('debts.paid_ok')); } } },
      h('input', { name: 'amt', placeholder: tr('debts.part_amount'), inputmode: 'decimal', maxlength: '9', required: true, dir: 'ltr', 'aria-label': tr('debts.part_amount') }),
      h('button', { type: 'submit', class: 'btn' }, '✓'))
    : null;
  return h('li', { class: `debt sup ${st}` },
    h('span', { class: 'who', dir: 'auto' }, d.supplier_name, h('span', { class: `tag ${st}` }, tr(`debts.status.${st}`))),
    h('span', { class: 'amt', dir: 'ltr' }, `${money(d.status === 'paid' ? d.amount : left)} DH`),
    h('span', { class: 'meta', dir: 'auto' }, [`${tr('debts.due')} ${dm(d.due_date)}`, when, d.paid > 0 && d.status !== 'paid' ? tr('debts.left', { amount: money(left) }) : null, d.note].filter(Boolean).join(' · ')),
    h('span', {}),
    d.status === 'paid' ? null : h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn', on: { click: () => debtsCall({ pay: { id: d.id } }, tr('debts.paid_ok')) } }, tr('debts.pay_all')),
      h('button', { type: 'button', class: 'btn btn-quiet', on: { click: () => { S.payPart = S.payPart === d.id ? null : d.id; renderDebts(); } } }, tr('debts.pay_part')),
      h('button', { type: 'button', class: 'link-btn', on: { click: () => debtsCall({ delete_id: d.id }) } }, tr('debts.delete'))),
    part);
}
function loanItem(l, cih) {
  return h('li', { class: 'debt loan' },
    h('span', { class: 'who', dir: 'auto' }, cih ? `${l.lender} · ${tr('debts.loan_cih')}` : l.lender),
    h('span', { class: 'amt', dir: 'ltr' }, `${money(l.monthly_payment)} DH`),
    h('span', { class: 'meta', dir: 'auto' }, [tr('debts.loan_month', { amount: money(l.monthly_payment), day: l.day_of_month }), cih ? null : tr('debts.loan_left', { amount: money(l.remaining_amount) })].filter(Boolean).join(' · ')),
    h('span', {}),
    cih ? null : h('div', { class: 'row' }, h('button', { type: 'button', class: 'link-btn', on: { click: () => debtsCall({ delete_loan_id: l.loan_id }) } }, tr('debts.delete'))));
}
function renderDebts() {
  const v = $('view-debts');
  if (!v) return;
  const D = S.debts;
  if (!D) return fill(v, h('p', { class: 'hint' }, tr('debts.error')));
  const s = D.summary.suppliers;
  const loans = D.summary.loans;
  const kids = [];
  const nx = s.next_due;
  const headText = s.count_open ? `${tr('debts.owe')} ${money(s.total_owed)} DH. ${s.overdue.length ? tr('debts.overdue_n', { n: s.overdue.length }) : nx ? tr('debts.next', { name: nx.supplier_name, amount: money(nx.left), date: dm(nx.due_date) }) : ''}` : tr('debts.empty');
  kids.push(h('section', { class: `carnet-head debts-head ${s.overdue.length ? 'late' : ''}` },
    h('h3', {}, tr('debts.title')),
    s.count_open
      ? [h('p', { class: 'carnet-sub' }, tr('debts.owe')),
        h('p', { class: 'carnet-total', dir: 'ltr' }, money(s.total_owed), h('small', {}, 'DH')),
        h('p', { class: `carnet-sub ${s.overdue.length ? 'late-text' : ''}` }, s.overdue.length ? tr('debts.overdue_n', { n: s.overdue.length }) : nx ? tr('debts.next', { name: nx.supplier_name, amount: money(nx.left), date: dm(nx.due_date) }) : '')]
      : h('p', { class: 'carnet-sub' }, tr('debts.empty')),
    updatedLine(D.summary.updated_at),
    speakBtn(headText)));
  // score effect
  const cf = D.credit_factor;
  if (cf) {
    const pct = Math.round((cf.points / cf.max) * 100);
    const scoreText = `${tr('debts.score_line', { points: Math.round(cf.points) })}. ${cf.value.no_credit_history ? tr('debts.score_none') : tr('debts.score_hint')}`;
    kids.push(h('section', { class: 'credit-score' },
      h('p', { class: 'k' }, tr('debts.score_title')),
      h('p', { class: 'v' }, tr('debts.score_line', { points: Math.round(cf.points) })),
      h('div', { class: 'bar', role: 'img', 'aria-label': `${Math.round(cf.points)} / 15` }, h('span', { style: `width:${pct}%` })),
      h('p', { class: 'hint' }, cf.value.no_credit_history ? tr('debts.score_none') : tr('debts.score_hint')),
      speakBtn(scoreText)));
  }
  if (S.debtsToast) kids.push(h('p', { class: 'toast', role: 'status' }, S.debtsToast));
  const open = D.suppliers.filter((d) => d.status !== 'paid');
  const paid = D.suppliers.filter((d) => d.status === 'paid');
  kids.push(h('h3', { class: 'section-title' }, tr('debts.suppliers')));
  if (open.length) kids.push(h('ul', { class: 'debt-list' }, ...open.map(supplierItem)));
  const due0 = (() => { const d = new Date(Date.parse(D.summary.as_of) + 29 * 86400000); return d.toISOString().slice(0, 10); })();
  kids.push(h('p', { class: 'field-label' }, tr('debts.add_title')),
    h('form', { class: 'add-debt add-sup', on: { submit: (e) => { e.preventDefault(); const f = e.target; debtsCall({ add_supplier: { supplier_name: f.who.value.trim(), amount: Number(String(f.amount.value).replace(/[\s,]/g, '')), due_date: f.due.value || undefined } }); } } },
      h('input', { name: 'who', placeholder: tr('debts.supplier'), maxlength: '60', required: true, dir: 'auto', 'aria-label': tr('debts.supplier') }),
      h('input', { name: 'amount', placeholder: 'DH', inputmode: 'decimal', maxlength: '9', required: true, dir: 'ltr', 'aria-label': tr('debts.amount') }),
      h('input', { name: 'due', type: 'date', value: due0, min: D.summary.as_of, 'aria-label': tr('debts.due') }),
      h('button', { type: 'submit', class: 'btn' }, tr('debts.add'))));
  kids.push(h('h3', { class: 'section-title' }, tr('debts.loans')));
  const loanRows = [...loans.cih_detected.map((l) => loanItem(l, true)), ...loans.declared.map((l) => loanItem(l, false))];
  kids.push(loanRows.length ? h('ul', { class: 'debt-list' }, ...loanRows) : h('p', { class: 'hint' }, tr('debts.loan_none')));
  kids.push(h('p', { class: 'field-label' }, tr('debts.loan_add_title')),
    h('form', { class: 'add-debt add-loan', on: { submit: (e) => { e.preventDefault(); const f = e.target; debtsCall({ add_loan: { lender: f.lender.value.trim(), remaining_amount: Number(String(f.rem.value).replace(/[\s,]/g, '')), monthly_payment: Number(String(f.mon.value).replace(/[\s,]/g, '')), day_of_month: f.day.value ? Number(f.day.value) : undefined } }); } } },
      h('input', { name: 'lender', placeholder: tr('debts.lender'), maxlength: '60', required: true, dir: 'auto', 'aria-label': tr('debts.lender') }),
      h('input', { name: 'rem', placeholder: tr('debts.remaining'), inputmode: 'decimal', maxlength: '9', required: true, dir: 'ltr', 'aria-label': tr('debts.remaining') }),
      h('input', { name: 'mon', placeholder: tr('debts.monthly'), inputmode: 'decimal', maxlength: '8', required: true, dir: 'ltr', 'aria-label': tr('debts.monthly') }),
      h('input', { name: 'day', placeholder: tr('debts.day'), inputmode: 'numeric', maxlength: '2', dir: 'ltr', 'aria-label': tr('debts.day') }),
      h('button', { type: 'submit', class: 'btn' }, tr('debts.add'))));
  if (paid.length) kids.push(h('h3', { class: 'section-title' }, tr('debts.history')), h('ul', { class: 'debt-list' }, ...paid.slice(-10).reverse().map(supplierItem)));
  kids.push(h('p', { class: 'hint' }, tr('debts.note')));
  fill(v, ...kids);
}

function renderAll() {
  renderHead();
  renderHome();
  renderChat();
  renderActions();
  renderInsights();
  renderCarnet();
  renderDebts();
  renderConsole();
}

async function refresh() {
  await loadState();
  renderAll();
}

// ---------- demo controls ----------
async function withBusy(btn, fn) {
  btn.disabled = true;
  try {
    await fn();
  } catch {
    consoleNote(tr('error_network'));
  } finally {
    btn.disabled = false;
  }
}
async function runDaily() {
  await withBusy($('demo-check'), async () => {
    const r = await api('/api/agent', { business_id: S.biz, trigger: 'daily_check' });
    showRun(r, 'Vérification du matin (déclenchée automatiquement à 8h)');
    await refresh();
    setTab('home');
  });
}

// ---------- boot ----------
async function boot() {
  $('persona').value = S.biz;
  for (const b of document.querySelectorAll('.tabbar button')) b.addEventListener('click', () => setTab(b.dataset.tab));
  $('composer').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('ask').value;
    $('ask').value = '';
    ask(text);
  });
  $('cash-form').addEventListener('submit', saveCash);
  $('carnet-file').addEventListener('change', (e) => scanPhoto(e.target.files?.[0]));
  $('cash-cancel').addEventListener('click', () => $('cash-dialog').close());
  if (SR) $('mic').addEventListener('click', toggleMic);
  else $('mic').hidden = true;
  $('demo-check').addEventListener('click', runDaily);
  $('demo-event').addEventListener('click', () => withBusy($('demo-event'), async () => {
    const r = await api('/api/simulate-event', { business_id: S.biz, type: 'transaction.created' });
    showRun(r.response?.agent || { trace: [], proposals: [], flags: [], brain: [] }, `Webhook CIH ${r.sent?.type} · signature HMAC ${r.signature_verified ? 'vérifiée' : 'REJETÉE'}`);
    await refresh();
  }));
  $('demo-reset').addEventListener('click', () => withBusy($('demo-reset'), async () => {
    await api('/api/state', { business_id: S.biz, reset: true });
    S.scan = null;
    await loadState();
    S.chats[S.biz] = [];
    S.lastRun = null;
    fill($('run'), h('p', { class: 'muted' }, 'Démo réinitialisée.'));
    renderAll();
    setTab('home');
  }));
  $('persona').addEventListener('change', async (e) => {
    S.biz = e.target.value;
    localStorage.setItem('mz_biz', S.biz);
    S.lastRun = null;
    S.scan = null;
    await loadState();
    S.lang = UI_LANG_FOR[S.data.profile.preferred_language] || 'fr';
    localStorage.setItem('mz_lang', S.lang);
    applyLang();
    renderAll();
    setTab('home');
  });
  // dialogs
  $('otp-cancel').addEventListener('click', () => $('otp-dialog').close());
  $('otp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ok = await decide($('otp').value.trim());
    if (ok) $('otp-dialog').close();
  });
  $('consent-cancel').addEventListener('click', () => $('consent-dialog').close());
  $('consent-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('consent-dialog').close();
    await decide();
  });

  await loadState();
  if (!S.lang || !STRINGS[S.lang]) S.lang = UI_LANG_FOR[S.data.profile.preferred_language] || 'fr';
  applyLang();
  renderAll();
  setTab('home');
}

boot().catch(() => {
  document.body.append(h('p', { class: 'error', style: 'padding:24px' }, 'MizanPro ne peut pas joindre son API (/api/state). Lancez « netlify dev » ou vérifiez le déploiement.'));
});
