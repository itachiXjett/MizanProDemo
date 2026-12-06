// Saved scan results for the demo: what the AI reads from the demo notebook pages.
// Used when there is no GEMINI_API_KEY or the call fails, so the demo works offline.
// Kept as a module (not a data file) so the Netlify bundle always includes it.
export const DEMO_SCANS = {
  // Hanout Idder (Agadir): groceries on credit. ~1,800 MAD sleeping in the notebook.
  biz_hanout: [
    { customer_name: 'Lahcen', amount: 540, date: '2026-09-28', note: 'gaz + khodra' },
    { customer_name: 'Brahim Oubaha', amount: 320, date: '2026-10-12', note: 'atay w sokkar' },
    { customer_name: 'Khadija', amount: 410, date: '2026-10-30', note: 'zit, d9i9' },
    { customer_name: 'Mustapha', amount: 260, date: '2026-11-14', note: 'jban w bid' },
    { customer_name: 'Lalla Fadma', amount: 185, date: '2026-11-03', note: 'sabon, lessive' },
    { customer_name: 'Aicha', amount: 95, date: '2026-11-21', note: '7lib w khobz' },
  ],
  // Atelier Couture Fatima (Fès): clients who still owe the rest of their order.
  // Total 3,650 MAD: collecting it covers the forecast gap around Dec 5.
  biz_fatima: [
    { customer_name: 'Mme Bennani', amount: 1200, date: '2026-09-20', note: 'bqiya dyal caftan' },
    { customer_name: 'Salma Alaoui', amount: 850, date: '2026-10-05', note: 'takchita l3ers' },
    { customer_name: 'Houda', amount: 600, date: '2026-10-22', note: 'jellaba' },
    { customer_name: 'Nadia Tazi', amount: 450, date: '2026-11-08', note: 'tasli7 + tfsil' },
    { customer_name: 'Zineb', amount: 350, date: '2026-11-17', note: 'gandoura' },
    { customer_name: 'Rachida', amount: 200, date: '2026-11-25', note: 'tasli7' },
  ],
  // Any other business: a short generic page.
  default: [
    { customer_name: 'Youssef', amount: 300, date: '2026-10-20', note: '' },
    { customer_name: 'Samira', amount: 150, date: '2026-11-10', note: '' },
    { customer_name: 'Rachid', amount: 120, date: '2026-11-24', note: '' },
  ],
};
