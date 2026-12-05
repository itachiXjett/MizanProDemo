// UI strings. Agent replies come from the agent in the owner's language; these are the app's own words.
// Tamazight: only verified words are in Tifinagh; the rest falls back to French until reviewed by a native speaker.

const fr = {
  lang_name: 'Français', locale: 'fr-MA', dir: 'ltr',
  tab_home: 'Accueil', tab_agent: 'Mizan', tab_actions: 'À valider', tab_insights: 'Chiffres',
  greeting: 'Bonjour {name}',
  balance_today: 'Solde aujourd’hui',
  last_month: 'Le mois dernier',
  sales: 'Ventes', spending: 'Dépenses', net: 'Reste',
  vs_prev: '{pct} vs mois précédent',
  overdraft_days: '{n} jours à découvert',
  all_good: 'Rien d’urgent aujourd’hui. Je surveille votre compte.',
  see_actions: 'Voir ce que je propose',
  score_title: 'Mizan Score',
  score_note: 'Un conseil pour progresser, pas une décision de crédit.',
  score_tip: 'Pour gagner des points : {tip}',
  bands: { strong: 'Solide', healthy: 'En bonne santé', building: 'En construction', fragile: 'Fragile' },
  factors: { cash_buffer: 'Réserve de trésorerie', overdraft: 'Jours sans découvert', deposit_regularity: 'Dépôts réguliers', separation: 'Perso séparé du pro', revenue_trend: 'Évolution des ventes', obligations: 'Charges payées à temps' },
  tips: { cash_buffer: 'garder plus d’argent sur le compte', overdraft: 'éviter les jours à découvert', deposit_regularity: 'déposer vos ventes plus souvent', separation: 'séparer dépenses perso et pro', revenue_trend: 'relancer vos ventes', obligations: 'payer loyer et charges chaque mois' },
  ask_placeholder: 'Posez votre question à Mizan…',
  send: 'Envoyer', speak: 'Parler', listen: 'Écouter',
  listening: 'Je vous écoute…',
  suggestions: ['Combien j’ai dépensé en marchandises le mois dernier ?', 'Est-ce que je peux me permettre une machine à 6 000 MAD ?', 'Quel est mon score ?'],
  agent_intro: 'Je suis Mizan, votre agent financier. Je surveille votre compte, je vous préviens avant les problèmes et je prépare les solutions. Rien ne se fait sans votre accord.',
  thinking: 'Mizan vérifie vos comptes…',
  waiting: 'En attente de votre décision',
  nothing_waiting: 'Rien à valider. Quand Mizan prépare quelque chose, vous le décidez ici.',
  approve: 'Valider', reject: 'Refuser', decided: 'Déjà décidé',
  why: 'Pourquoi',
  otp_title: 'Confirmez avec votre code',
  otp_hint: 'Code reçu par SMS. Démo sandbox : 123456.',
  otp_confirm: 'Confirmer', cancel: 'Annuler',
  otp_wrong: 'Code incorrect. Réessayez.',
  consent_title: 'Autoriser l’analyse de vos données',
  consent_body: 'Mizan a besoin de votre accord pour demander à CIH une prévision de trésorerie et vérifier une solution de financement. Accord valable 180 jours, révocable à tout moment.',
  consent_purposes: { PARTAGE_DONNEES_COMPTE: 'Partager mes opérations avec l’analyse CIH', SCORING_FINANCEMENT: 'Vérifier mon éligibilité à un financement' },
  consent_accept: 'J’accepte', consent_granted: 'Accord donné',
  history: 'Déjà décidé',
  action_types: {
    REQUEST_DATA_CONSENT: 'Donner mon accord à CIH',
    SEND_PAYMENT_LINK: 'Envoyer un lien de paiement',
    CREATE_QR_CODE: 'Créer un QR code de paiement',
    REQUEST_OVERDRAFT: 'Demander un découvert',
    CONTACT_SUPPLIER_ABOUT_DUPLICATE: 'Récupérer un double paiement',
    SET_CASH_RESERVE_GOAL: 'Mettre de côté chaque semaine',
  },
  action_why: {
    REQUEST_DATA_CONSENT: 'sans votre accord, CIH ne peut pas vérifier de solution de financement.',
    SEND_PAYMENT_LINK: 'être payé plus vite par votre client, par carte ou virement.',
    CREATE_QR_CODE: 'permettre à vos clients de payer avec leur téléphone.',
    REQUEST_OVERDRAFT: 'couvrir le passage sous zéro prévu, le temps que vos clients paient.',
    CONTACT_SUPPLIER_ABOUT_DUPLICATE: 'le même fournisseur a été payé deux fois le même montant.',
    SET_CASH_RESERVE_GOAL: 'construire une réserve pour les mois creux.',
  },
  status: { executed: 'Fait', rejected: 'Refusé', failed: 'Échec', pending: 'En attente' },
  result_link: 'Lien créé', share_whatsapp: 'Partager sur WhatsApp',
  result_draft: 'Message prêt à envoyer', copy: 'Copier', copied: 'Copié',
  result_overdraft: 'Découvert activé : {amount} MAD jusqu’au {date}.',
  result_consent: 'Accord enregistré chez CIH.',
  result_goal: 'Objectif enregistré.',
  revenue_12m: 'Ventes par mois', expenses_30d: 'Où part l’argent (30 jours)', forecast_30d: 'Solde prévu (30 jours)', score_history: 'Mizan Score',
  forecast_range: 'Zone probable', below_zero: 'Sous zéro',
  categories: { sales: 'Ventes', supplies: 'Marchandises', rent: 'Loyer', salaries: 'Salaires', utilities: 'Eau et électricité', telecom: 'Téléphone et internet', taxes_social: 'Impôts et CNSS', fuel: 'Carburant', insurance: 'Assurance', maintenance: 'Entretien', loan_repayment: 'Crédit', bank_fees: 'Frais bancaires', personal: 'Dépenses perso', owner_draw: 'Prélèvement gérant', savings: 'Épargne', cash_withdrawal: 'Retraits', other: 'Autres' },
  alerts: {
    overdraft_now: 'Votre compte est à découvert ({balance} MAD).',
    cash_shortfall: 'Votre solde risque de passer sous zéro le {date}, dans {days} jours{trigger}.',
    cash_shortfall_trigger: ', au paiement à {who}',
    low_cash_ahead: 'Votre solde descendra à {balance} MAD le {date}.',
    possible_duplicate: 'Double paiement possible : {amount} MAD à {who}, le {d1} et le {d2}.',
    spending_spike: '{category} : {amount} MAD le mois dernier, +{pct} % par rapport à d’habitude.',
    seasonal_event: '{event} commence dans {days} jours. La dernière fois, vos ventes ont changé de {pct} %.',
    score_milestone: 'Bravo : votre Mizan Score a passé {threshold} ({score}/100).',
    mixed_spending: '{pct} % de vos dépenses du mois sont personnelles ou non classées.',
  },
  events: { ramadan: 'Le Ramadan', eid_al_fitr: 'L’Aïd el-Fitr', eid_al_adha: 'L’Aïd el-Adha', back_to_school: 'La rentrée' },
  demo_check: 'Lancer la vérification du matin', demo_event: 'Simuler un événement CIH', demo_reset: 'Réinitialiser la démo',
  persona: 'Commerce',
  error_network: 'Mizan ne répond pas. Vérifiez la connexion puis réessayez.',
  prototype: 'Prototype hackathon. Données fictives.',
};

const en = {
  ...fr,
  lang_name: 'English', locale: 'en-GB', dir: 'ltr',
  tab_home: 'Home', tab_agent: 'Mizan', tab_actions: 'To approve', tab_insights: 'Numbers',
  greeting: 'Hello {name}',
  balance_today: 'Balance today', last_month: 'Last month', sales: 'Sales', spending: 'Spending', net: 'Left over',
  vs_prev: '{pct} vs previous month', overdraft_days: '{n} days overdrawn',
  all_good: 'Nothing urgent today. I’m keeping an eye on your account.',
  see_actions: 'See what I’m proposing',
  score_note: 'Advice to help you improve, not a credit decision.',
  score_tip: 'To gain points: {tip}',
  bands: { strong: 'Strong', healthy: 'Healthy', building: 'Building', fragile: 'Fragile' },
  factors: { cash_buffer: 'Cash cushion', overdraft: 'Days without overdraft', deposit_regularity: 'Regular deposits', separation: 'Personal kept separate', revenue_trend: 'Sales trend', obligations: 'Bills paid on time' },
  tips: { cash_buffer: 'keep more money in the account', overdraft: 'avoid overdraft days', deposit_regularity: 'deposit sales more often', separation: 'separate personal and business spending', revenue_trend: 'grow your sales', obligations: 'pay rent and charges every month' },
  ask_placeholder: 'Ask Mizan anything…', send: 'Send', speak: 'Speak', listen: 'Listen', listening: 'Listening…',
  suggestions: ['How much did I spend on stock last month?', 'Can I afford a 6,000 MAD machine?', 'What’s my score?'],
  agent_intro: 'I’m Mizan, your financial agent. I watch your account, warn you before problems and prepare solutions. Nothing happens without your approval.',
  thinking: 'Mizan is checking your accounts…',
  waiting: 'Waiting for your decision', nothing_waiting: 'Nothing to approve. When Mizan prepares something, you decide here.',
  approve: 'Approve', reject: 'Decline', decided: 'Already decided', why: 'Why',
  otp_title: 'Confirm with your code', otp_hint: 'Code sent by SMS. Sandbox demo: 123456.', otp_confirm: 'Confirm', cancel: 'Cancel', otp_wrong: 'Wrong code. Try again.',
  consent_title: 'Allow analysis of your data',
  consent_body: 'Mizan needs your permission to ask CIH for a cash forecast and to check a financing option. Valid for 180 days, and you can withdraw it anytime.',
  consent_purposes: { PARTAGE_DONNEES_COMPTE: 'Share my transactions with CIH analysis', SCORING_FINANCEMENT: 'Check my eligibility for financing' },
  consent_accept: 'I agree', consent_granted: 'Permission given', history: 'Already decided',
  action_types: { REQUEST_DATA_CONSENT: 'Give my permission to CIH', SEND_PAYMENT_LINK: 'Send a payment link', CREATE_QR_CODE: 'Create a payment QR code', REQUEST_OVERDRAFT: 'Request an overdraft', CONTACT_SUPPLIER_ABOUT_DUPLICATE: 'Recover a double payment', SET_CASH_RESERVE_GOAL: 'Set money aside each week' },
  action_why: {
    REQUEST_DATA_CONSENT: 'without your permission, CIH can’t check a financing option.',
    SEND_PAYMENT_LINK: 'get paid faster by your client, by card or transfer.',
    CREATE_QR_CODE: 'let customers pay with their phone.',
    REQUEST_OVERDRAFT: 'cover the expected dip below zero while clients pay.',
    CONTACT_SUPPLIER_ABOUT_DUPLICATE: 'the same supplier was paid the same amount twice.',
    SET_CASH_RESERVE_GOAL: 'build a cushion for slow months.',
  },
  status: { executed: 'Done', rejected: 'Declined', failed: 'Failed', pending: 'Waiting' },
  result_link: 'Link created', share_whatsapp: 'Share on WhatsApp', result_draft: 'Message ready to send', copy: 'Copy', copied: 'Copied',
  result_overdraft: 'Overdraft active: {amount} MAD until {date}.', result_consent: 'Permission recorded at CIH.', result_goal: 'Goal saved.',
  revenue_12m: 'Sales by month', expenses_30d: 'Where the money goes (30 days)', forecast_30d: 'Expected balance (30 days)', score_history: 'Mizan Score',
  forecast_range: 'Likely range', below_zero: 'Below zero',
  categories: { sales: 'Sales', supplies: 'Stock and supplies', rent: 'Rent', salaries: 'Salaries', utilities: 'Water and power', telecom: 'Phone and internet', taxes_social: 'Taxes and CNSS', fuel: 'Fuel', insurance: 'Insurance', maintenance: 'Repairs', loan_repayment: 'Loan', bank_fees: 'Bank fees', personal: 'Personal', owner_draw: 'Owner draw', savings: 'Savings', cash_withdrawal: 'Cash withdrawals', other: 'Other' },
  alerts: {
    overdraft_now: 'Your account is overdrawn ({balance} MAD).',
    cash_shortfall: 'Your balance may drop below zero on {date}, in {days} days{trigger}.',
    cash_shortfall_trigger: ', when {who} is paid',
    low_cash_ahead: 'Your balance will fall to {balance} MAD on {date}.',
    possible_duplicate: 'Possible double payment: {amount} MAD to {who}, on {d1} and {d2}.',
    spending_spike: '{category}: {amount} MAD last month, +{pct}% above usual.',
    seasonal_event: '{event} starts in {days} days. Last time, your sales changed by {pct}%.',
    score_milestone: 'Well done: your Mizan Score passed {threshold} ({score}/100).',
    mixed_spending: '{pct}% of this month’s spending is personal or unclassified.',
  },
  events: { ramadan: 'Ramadan', eid_al_fitr: 'Eid al-Fitr', eid_al_adha: 'Eid al-Adha', back_to_school: 'Back to school' },
  demo_check: 'Run the morning check', demo_event: 'Simulate a CIH event', demo_reset: 'Reset the demo',
  persona: 'Business', error_network: 'Mizan isn’t responding. Check the connection and try again.', prototype: 'Hackathon prototype. Fictitious data.',
};

const ar = {
  ...fr,
  lang_name: 'الدارجة', locale: 'ar-MA-u-nu-latn', dir: 'rtl',
  tab_home: 'الرئيسية', tab_agent: 'ميزان', tab_actions: 'للموافقة', tab_insights: 'الأرقام',
  greeting: 'السلام {name}',
  balance_today: 'الرصيد اليوم', last_month: 'الشهر اللي فات', sales: 'المبيعات', spending: 'المصاريف', net: 'اللي بقا',
  vs_prev: '{pct} مقارنة مع الشهر اللي قبل', overdraft_days: '{n} أيام تحت الصفر',
  all_good: 'ما كاين حتى حاجة مستعجلة اليوم. أنا كنراقب ليك الحساب.',
  see_actions: 'شوف شنو كنقترح عليك',
  score_note: 'نصيحة باش تتحسن، ماشي قرار ديال الكريدي.',
  score_tip: 'باش تزيد النقط: {tip}',
  bands: { strong: 'قوي', healthy: 'مزيان', building: 'فالطريق', fragile: 'ضعيف' },
  factors: { cash_buffer: 'الفلوس الاحتياطية', overdraft: 'أيام بلا ما تكون تحت الصفر', deposit_regularity: 'الإيداع بانتظام', separation: 'فرق مصاريف الدار على الخدمة', revenue_trend: 'تطور المبيعات', obligations: 'التكاليف مخلصة فوقتها' },
  tips: { cash_buffer: 'خلي فلوس أكثر فالحساب', overdraft: 'تفادى تكون تحت الصفر', deposit_regularity: 'حط المداخيل فالبنك كثر', separation: 'فرق مصاريف الدار على مصاريف الخدمة', revenue_trend: 'زيد فالمبيعات', obligations: 'خلص الكرا والتكاليف كل شهر' },
  ask_placeholder: 'سول ميزان…', send: 'صيفط', speak: 'هضر', listen: 'سمع', listening: 'كنسمع ليك…',
  suggestions: ['شحال صرفت على السلعة الشهر اللي فات؟', 'واش نقدر نشري ماكينة ب 6000 درهم؟', 'شحال السكور ديالي؟'],
  agent_intro: 'أنا ميزان، الوكيل المالي ديالك. كنراقب الحساب ديالك، كنحذرك قبل ما يوقع المشكل وكنوجد ليك الحلول. حتى حاجة ما كتدار بلا الموافقة ديالك.',
  thinking: 'ميزان كيشوف الحسابات ديالك…',
  waiting: 'كيتسناو القرار ديالك', nothing_waiting: 'ما كاين والو باش توافق عليه. ملي ميزان يوجد شي حاجة، كتقرر هنا.',
  approve: 'وافق', reject: 'رفض', decided: 'تقرر', why: 'علاش',
  otp_title: 'أكد بالكود ديالك', otp_hint: 'الكود جاك فـ SMS. ديمو: 123456.', otp_confirm: 'أكد', cancel: 'رجع', otp_wrong: 'الكود غالط. عاود.',
  consent_title: 'وافق على تحليل المعطيات ديالك',
  consent_body: 'ميزان محتاج الموافقة ديالك باش يطلب من CIH توقعات ديال الفلوس ويشوف واش يمكن ليك تمويل. صالحة 180 يوم، وتقدر تحيدها فأي وقت.',
  consent_purposes: { PARTAGE_DONNEES_COMPTE: 'نشارك العمليات ديالي مع التحليل ديال CIH', SCORING_FINANCEMENT: 'نشوف واش نقدر ناخد تمويل' },
  consent_accept: 'موافق', consent_granted: 'عطيتي الموافقة', history: 'تقرر',
  action_types: { REQUEST_DATA_CONSENT: 'عطي الموافقة لـ CIH', SEND_PAYMENT_LINK: 'صيفط لينك ديال الخلاص', CREATE_QR_CODE: 'دير QR code للخلاص', REQUEST_OVERDRAFT: 'طلب ديكوفير', CONTACT_SUPPLIER_ABOUT_DUPLICATE: 'رجع خلصة مكررة', SET_CASH_RESERVE_GOAL: 'حيد شوية كل سيمانة' },
  action_why: {
    REQUEST_DATA_CONSENT: 'بلا الموافقة ديالك، CIH ما تقدرش تشوف واش يمكن ليك تمويل.',
    SEND_PAYMENT_LINK: 'باش الكليان يخلصك بالزربة، بالكارطة ولا بالفيرمان.',
    CREATE_QR_CODE: 'باش الكليان يخلصو بالتيليفون.',
    REQUEST_OVERDRAFT: 'باش تغطي النقص اللي جاي حتى يخلصوك الكليان.',
    CONTACT_SUPPLIER_ABOUT_DUPLICATE: 'نفس المورد تخلص جوج مرات بنفس المبلغ.',
    SET_CASH_RESERVE_GOAL: 'باش توجد احتياط للشهور الناقصة.',
  },
  status: { executed: 'تدار', rejected: 'ترفض', failed: 'ما تداراش', pending: 'كيتسنى' },
  result_link: 'اللينك واجد', share_whatsapp: 'صيفطو فواتساب', result_draft: 'الميساج واجد', copy: 'نسخ', copied: 'تنسخ',
  result_overdraft: 'الديكوفير خدام: {amount} درهم حتى {date}.', result_consent: 'الموافقة تسجلات عند CIH.', result_goal: 'الهدف تسجل.',
  revenue_12m: 'المبيعات كل شهر', expenses_30d: 'فين كتمشي الفلوس (30 يوم)', forecast_30d: 'الرصيد المتوقع (30 يوم)', score_history: 'Mizan Score',
  forecast_range: 'المجال المتوقع', below_zero: 'تحت الصفر',
  categories: { sales: 'المبيعات', supplies: 'السلعة', rent: 'الكرا', salaries: 'الخلصة', utilities: 'الما والضو', telecom: 'التيليفون والأنترنيت', taxes_social: 'الضريبة و CNSS', fuel: 'ليصانص', insurance: 'التأمين', maintenance: 'الإصلاح', loan_repayment: 'الكريدي', bank_fees: 'مصاريف البنك', personal: 'مصاريف الدار', owner_draw: 'السحب ديالك', savings: 'التوفير', cash_withdrawal: 'السحب', other: 'أخرى' },
  alerts: {
    overdraft_now: 'الحساب ديالك تحت الصفر ({balance} درهم).',
    cash_shortfall: 'الرصيد ديالك يقدر ينزل تحت الصفر نهار {date}، من هنا {days} أيام{trigger}.',
    cash_shortfall_trigger: '، ملي تخلص {who}',
    low_cash_ahead: 'الرصيد غادي ينزل لـ {balance} درهم نهار {date}.',
    possible_duplicate: 'يمكن خلصتي جوج مرات: {amount} درهم لـ {who}، نهار {d1} و {d2}.',
    spending_spike: '{category}: {amount} درهم الشهر اللي فات، +{pct}% على العادة.',
    seasonal_event: '{event} غادي يبدا من هنا {days} يوم. المرة اللي فاتت المبيعات ديالك تبدلو بـ {pct}%.',
    score_milestone: 'مبروك: الـ Mizan Score ديالك فات {threshold} ({score}/100).',
    mixed_spending: '{pct}% من مصاريف الشهر ديال الدار ولا ما مصنفينش.',
  },
  events: { ramadan: 'رمضان', eid_al_fitr: 'عيد الفطر', eid_al_adha: 'العيد الكبير', back_to_school: 'الدخول المدرسي' },
  demo_check: 'دير التشييك ديال الصباح', demo_event: 'سيمولي حدث من CIH', demo_reset: 'عاود الديمو',
  persona: 'المحل', error_network: 'ميزان ما كيجاوبش. شوف الكونيكسيون وعاود.', prototype: 'نموذج هاكاثون. معطيات وهمية.',
};

const tzm = {
  ...fr,
  lang_name: 'ⵜⴰⵎⴰⵣⵉⵖⵜ', locale: 'fr-MA', dir: 'ltr', script: 'tfng',
  greeting: 'ⴰⵣⵓⵍ {name}',
  needs_review: true,
};


// ---------- additions: purchase check, cash book, more suggestions, voice, freshness ----------
const EXTRA = {
  fr: {
    updated_on: 'Mis à jour le {date} à {time}', data_until: 'Opérations jusqu’au {date}',
    listen: '🔊 Écouter', auto_read: 'Lire les réponses à voix haute', no_voice: 'Pas de voix sur cet appareil.',
    maybe: 'Peut-être : ',
    suggestions: ['Est-ce que je peux acheter une machine à 6 000 DH ?', 'J’ai vendu pour 300 DH en espèces', 'Combien j’ai dépensé en marchandises le mois dernier ?', 'Quel est mon score ?'],
    cash: {
      open: '💵 Déclarer du cash', title: 'Déclarer du cash', in: '⬇️ Argent reçu', out: '⬆️ Argent payé', amount: 'Montant (DH)', category: 'Pour quoi ?', date: 'Date',
      save: 'Enregistrer', saved: 'Enregistré ✓', book: 'Cash déclaré (30 jours)', received: 'Reçu', paid: 'Payé', empty: 'Rien déclaré. Ajoutez vos ventes et dépenses en espèces.', delete: 'Supprimer',
      note: 'Le cash déclaré reste dans votre carnet. Il ne change pas le solde de votre compte.', error: 'Vérifiez le montant (entre 1 et 200 000 DH).',
    },
    cash_categories: { sales: '🛒 Vente', other_income: '➕ Autre entrée', supplies: '📦 Marchandises', rent: '🏠 Loyer', salaries: '👷 Salaires', fuel: '⛽ Carburant', transport: '🚕 Transport', utilities: '💡 Eau, électricité', maintenance: '🔧 Réparation', personal: '👪 Maison', other: '… Autre' },
    alerts: {
      sales_drop: 'Vos ventes de ce mois sont plus basses que d’habitude (environ {pct} % de moins).',
      upcoming_payment: 'Paiement à venir le {date} : {who}, {amount} DH.{ok}', upcoming_ok: ' Vous avez assez.',
      idle_cash: 'Votre compte reste bien rempli. Vous pourriez mettre de côté {weekly} DH par semaine.',
      high_bank_fees: 'Frais bancaires du mois : {amount} DH.',
      many_cash_withdrawals: '{count} retraits d’espèces ce mois ({amount} DH). Cet argent n’est plus suivi.',
      mostly_cash_sales: '{pct} % de vos ventes arrivent en espèces.',
      no_recent_deposit: 'Pas de dépôt de ventes depuis {days} jours.',
      declare_cash_reminder: 'Rien déclaré en cash depuis {days} jours.',
      best_month: 'Bravo : {month} est votre meilleur mois de ventes.',
    },
    advice: {
      deposit_cash_or_collect: 'Déposez vos espèces ou demandez à un client de payer.', collect_or_overdraft: 'Je peux préparer des liens de paiement ou vérifier un découvert.',
      delay_non_urgent_spending: 'Repoussez les achats qui peuvent attendre.', ask_refund: 'Demandez un remboursement au fournisseur.',
      check_prices_or_supplier: 'Vérifiez les prix ou comparez les fournisseurs.', plan_stock_and_cash: 'Préparez le stock et l’argent à l’avance.',
      celebrate_keep_going: 'Continuez comme ça.', separate_home_and_shop: 'Séparez l’argent de la maison et du commerce.',
      call_regular_clients_send_links: 'Appelez vos clients fidèles ou envoyez des liens de paiement.', keep_money_ready: 'Gardez cet argent sur le compte.',
      set_aside_savings: 'Mettez un peu de côté chaque semaine.', ask_advisor_about_fees: 'Demandez à votre conseiller une offre moins chère.',
      pay_suppliers_by_transfer: 'Payez vos fournisseurs par virement : c’est plus sûr.', offer_qr_payment: 'Proposez le paiement par QR code.',
      deposit_cash_sales: 'Déposez vos ventes en espèces à la banque.', declare_cash_in_app: 'Ajoutez votre cash dans Mizan.',
    },
    action_types: { DECLARE_CASH_ENTRY: 'Enregistrer du cash', REQUEST_CREDIT_CALLBACK: 'Être appelé par un conseiller CIH' },
    action_why: { DECLARE_CASH_ENTRY: 'vous m’avez parlé d’un paiement en espèces.', REQUEST_CREDIT_CALLBACK: 'l’achat ne passe pas maintenant ; un conseiller CIH peut vous expliquer le crédit. C’est CIH qui décide.' },
    result_cash: 'Enregistré dans votre carnet de cash.', result_callback: 'Demande envoyée : un conseiller CIH vous appellera.',
  },
  en: {
    updated_on: 'Updated on {date} at {time}', data_until: 'Transactions up to {date}',
    listen: '🔊 Listen', auto_read: 'Read answers aloud', no_voice: 'No voice on this device.',
    maybe: 'Maybe: ',
    suggestions: ['Can I buy a 6,000 DH machine?', 'I sold 300 DH in cash', 'How much did I spend on stock last month?', 'What’s my score?'],
    cash: {
      open: '💵 Add cash', title: 'Add cash', in: '⬇️ Money in', out: '⬆️ Money out', amount: 'Amount (DH)', category: 'What for?', date: 'Date',
      save: 'Save', saved: 'Saved ✓', book: 'Declared cash (30 days)', received: 'In', paid: 'Out', empty: 'Nothing yet. Add your cash sales and cash expenses.', delete: 'Delete',
      note: 'Declared cash stays in your notebook. It does not change your bank balance.', error: 'Check the amount (1 to 200,000 DH).',
    },
    cash_categories: { sales: '🛒 Sale', other_income: '➕ Other income', supplies: '📦 Stock', rent: '🏠 Rent', salaries: '👷 Wages', fuel: '⛽ Fuel', transport: '🚕 Transport', utilities: '💡 Water, power', maintenance: '🔧 Repairs', personal: '👪 Home', other: '… Other' },
    alerts: {
      sales_drop: 'Your sales this month are lower than usual (about {pct}% less).',
      upcoming_payment: 'Payment coming on {date}: {who}, {amount} DH.{ok}', upcoming_ok: ' You have enough.',
      idle_cash: 'Your account stays well filled. You could set aside {weekly} DH a week.',
      high_bank_fees: 'Bank fees this month: {amount} DH.',
      many_cash_withdrawals: '{count} cash withdrawals this month ({amount} DH). That money is no longer tracked.',
      mostly_cash_sales: '{pct}% of your sales come in cash.',
      no_recent_deposit: 'No sales deposit for {days} days.',
      declare_cash_reminder: 'No cash added for {days} days.',
      best_month: 'Well done: {month} is your best sales month.',
    },
    advice: {
      deposit_cash_or_collect: 'Deposit your cash or ask a client to pay.', collect_or_overdraft: 'I can prepare payment links or check an overdraft.',
      delay_non_urgent_spending: 'Wait with purchases that can wait.', ask_refund: 'Ask the supplier for a refund.',
      check_prices_or_supplier: 'Check prices or compare suppliers.', plan_stock_and_cash: 'Prepare stock and money early.',
      celebrate_keep_going: 'Keep it up.', separate_home_and_shop: 'Keep home money and shop money apart.',
      call_regular_clients_send_links: 'Call your regular clients or send payment links.', keep_money_ready: 'Keep this money on the account.',
      set_aside_savings: 'Put a little aside each week.', ask_advisor_about_fees: 'Ask your advisor for a cheaper package.',
      pay_suppliers_by_transfer: 'Pay suppliers by transfer: it is safer.', offer_qr_payment: 'Offer payment by QR code.',
      deposit_cash_sales: 'Deposit your cash sales at the bank.', declare_cash_in_app: 'Add your cash in Mizan.',
    },
    action_types: { DECLARE_CASH_ENTRY: 'Save cash', REQUEST_CREDIT_CALLBACK: 'Get a call from a CIH advisor' },
    action_why: { DECLARE_CASH_ENTRY: 'you told me about a cash payment.', REQUEST_CREDIT_CALLBACK: 'the purchase does not fit now; a CIH advisor can explain the loan. CIH decides.' },
    result_cash: 'Saved in your cash notebook.', result_callback: 'Request sent: a CIH advisor will call you.',
  },
  ar: {
    updated_on: 'تحدّث نهار {date} مع {time}', data_until: 'العمليات حتى {date}',
    listen: '🔊 سمع', auto_read: 'قرا ليا الأجوبة بالصوت', no_voice: 'ما كاينش الصوت فهاد التيليفون.',
    maybe: 'يمكن: ',
    suggestions: ['واش نقدر نشري ماكينة ب 6000 درهم؟', 'بعت ب 300 درهم كاش', 'شحال صرفت على السلعة الشهر اللي فات؟', 'شحال السكور ديالي؟'],
    cash: {
      open: '💵 سجل الكاش', title: 'سجل الكاش', in: '⬇️ دخلو ليا فلوس', out: '⬆️ خلصت فلوس', amount: 'شحال (درهم)', category: 'على ياش؟', date: 'النهار',
      save: 'سجل', saved: 'تسجل ✓', book: 'الكاش المسجل (30 يوم)', received: 'دخل', paid: 'خرج', empty: 'ما مسجل والو. زيد البيع والمصاريف بالكاش.', delete: 'مسح',
      note: 'الكاش المسجل كيبقى فالكارني ديالك. ما كيبدلش الحساب ديال البنك.', error: 'شوف المبلغ (من 1 حتى 200000 درهم).',
    },
    cash_categories: { sales: '🛒 بيع', other_income: '➕ دخل آخر', supplies: '📦 السلعة', rent: '🏠 الكرا', salaries: '👷 الخلصة', fuel: '⛽ ليصانص', transport: '🚕 النقل', utilities: '💡 الما والضو', maintenance: '🔧 الإصلاح', personal: '👪 الدار', other: '… أخرى' },
    alerts: {
      sales_drop: 'المبيعات ديال هاد الشهر قل من العادة (تقريبا {pct}% قل).',
      upcoming_payment: 'خلصة جاية نهار {date}: {who}، {amount} درهم.{ok}', upcoming_ok: ' عندك اللي يكفي.',
      idle_cash: 'الحساب ديالك عامر مزيان. تقدر تخبي {weekly} درهم فالسيمانة.',
      high_bank_fees: 'مصاريف البنك هاد الشهر: {amount} درهم.',
      many_cash_withdrawals: '{count} ديال المرات سحبتي الكاش هاد الشهر ({amount} درهم). هاد الفلوس ما بقاتش متبعة.',
      mostly_cash_sales: '{pct}% من المبيعات ديالك كتجي كاش.',
      no_recent_deposit: 'ما حطيتي حتى مبيعات فالبنك هادي {days} يوم.',
      declare_cash_reminder: 'ما سجلتي حتى كاش هادي {days} يوم.',
      best_month: 'برافو: {month} هو أحسن شهر ديال المبيعات.',
    },
    advice: {
      deposit_cash_or_collect: 'حط الكاش فالبنك ولا طلب من شي كليان يخلص.', collect_or_overdraft: 'نقدر نوجد ليك لينكات ديال الخلاص ولا نشوف ديكوفير.',
      delay_non_urgent_spending: 'أخر الشريات اللي تقدر تتسنى.', ask_refund: 'طلب من المورد يرجع ليك الفلوس.',
      check_prices_or_supplier: 'شوف الأثمنة ولا قارن بين الموردين.', plan_stock_and_cash: 'وجد السلعة والفلوس من دابا.',
      celebrate_keep_going: 'زيد هكا.', separate_home_and_shop: 'فرق فلوس الدار على فلوس الحانوت.',
      call_regular_clients_send_links: 'عيط على الكليان ديالك ولا صيفط لينكات ديال الخلاص.', keep_money_ready: 'خلي هاد الفلوس فالحساب.',
      set_aside_savings: 'خبي شوية كل سيمانة.', ask_advisor_about_fees: 'سول المستشار على عرض أرخص.',
      pay_suppliers_by_transfer: 'خلص الموردين بالفيرمان: أحسن وآمن.', offer_qr_payment: 'خلي الكليان يخلصو بـ QR.',
      deposit_cash_sales: 'حط مبيعات الكاش فالبنك.', declare_cash_in_app: 'سجل الكاش ديالك ف ميزان.',
    },
    action_types: { DECLARE_CASH_ENTRY: 'سجل الكاش', REQUEST_CREDIT_CALLBACK: 'مستشار CIH يعيط ليك' },
    action_why: { DECLARE_CASH_ENTRY: 'قلتي ليا على خلصة بالكاش.', REQUEST_CREDIT_CALLBACK: 'الشرية ما دازتش دابا؛ مستشار CIH يقدر يشرح ليك الكريدي. CIH هي اللي كتقرر.' },
    result_cash: 'تسجل فالكارني ديال الكاش.', result_callback: 'الطلب تصيفط: مستشار CIH غادي يعيط ليك.',
  },
};
const deepMerge = (target, src) => {
  for (const [k, v] of Object.entries(src)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) target[k] = deepMerge({ ...(target[k] || {}) }, v);
    else target[k] = v;
  }
  return target;
};
deepMerge(fr, EXTRA.fr);
deepMerge(en, EXTRA.en);
deepMerge(ar, EXTRA.ar);
deepMerge(tzm, EXTRA.fr);
deepMerge(tzm, { listen: '🔊 ⵙⵍ', cash: { open: '💵 Cash' } });

export const STRINGS = { ar, fr, en, tzm };
export const UI_LANGS = ['ar', 'fr', 'en', 'tzm'];

export function t(lang, key, vars = {}) {
  const parts = key.split('.');
  let v = STRINGS[lang];
  for (const p of parts) v = v?.[p];
  if (v === undefined) {
    v = STRINGS.fr;
    for (const p of parts) v = v?.[p];
  }
  if (typeof v !== 'string') return v ?? key;
  return v.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}

// Business preferred language -> default UI language
export const UI_LANG_FOR = { darija_ar: 'ar', darija_latin: 'ar', ar: 'ar', fr: 'fr', en: 'en', tzm: 'tzm' };
