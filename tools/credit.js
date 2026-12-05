// CIH credit offers that match a need, with a repayment check.
// The catalog is a SANDBOX example (names, ranges and indicative rates are fictitious, to be
// replaced by CIH's real offers). Only CIH decides; this tool only says which offer fits and
// whether the monthly payment looks affordable from the owner's own cash flow.
import { r2, ToolError } from './lib.js';
import { monthlyFreeCash } from './purchase.js';

export const CREDIT_OFFERS = [
  { id: 'TPE_EQUIPEMENT', name: { fr: 'Crédit équipement TPE', en: 'Small-business equipment loan', darija_ar: 'كريدي المعدات', darija_latin: 'kridi dyal lmateriel' }, purposes: ['equipment'], min: 3000, max: 100000, durations: [12, 24, 36], indicative_rate: 8.5 },
  { id: 'TPE_STOCK', name: { fr: 'Crédit stock / saison', en: 'Stock and season loan', darija_ar: 'كريدي السلعة', darija_latin: 'kridi dyal sel3a' }, purposes: ['stock'], min: 2000, max: 50000, durations: [3, 6, 12], indicative_rate: 9.5 },
  { id: 'DECOUVERT_PRO', name: { fr: 'Découvert pro', en: 'Business overdraft', darija_ar: 'ديكوفير', darija_latin: 'découvert' }, purposes: ['rent_or_bills', 'stock', 'other'], min: 500, max: 50000, durations: [3, 6, 12], indicative_rate: 11 },
];

// Monthly payment of an amortising loan.
export function monthlyPayment(amount, annualRatePct, months) {
  const r = annualRatePct / 100 / 12;
  return r2(r === 0 ? amount / months : (amount * r) / (1 - (1 + r) ** -months));
}

export function getCreditOptions(acct, { as_of, amount, purpose = 'other' }) {
  if (!(amount > 0)) throw new ToolError('invalid_args', 'amount must be positive.');
  const free = monthlyFreeCash(acct, as_of);
  // Responsible lending rule: the monthly payment must stay under half of the money left each month.
  const maxPayment = r2(Math.max(0, free * 0.5));
  if (purpose === 'personal') {
    return { as_of, amount, purpose, monthly_free_cash: free, max_safe_monthly_payment: maxPayment, options: [], advice: 'no_credit_for_personal', note: 'MizanPro does not suggest credit for personal spending.' };
  }
  const options = [];
  for (const o of CREDIT_OFFERS.filter((x) => x.purposes.includes(purpose) && amount >= x.min && amount <= x.max)) {
    const plans = o.durations.map((m) => ({ months: m, monthly_payment: monthlyPayment(amount, o.indicative_rate, m), total_cost: r2(monthlyPayment(amount, o.indicative_rate, m) * m - amount) }));
    const fitting = plans.find((p) => p.monthly_payment <= maxPayment) || null; // shortest plan that fits
    options.push({ offer_id: o.id, name: o.name, indicative_rate: o.indicative_rate, rate_status: 'SANDBOX_EXAMPLE', best_plan: fitting, all_plans: plans, fits: Boolean(fitting) });
  }
  options.sort((a, b) => Number(b.fits) - Number(a.fits) || (a.best_plan?.total_cost ?? 1e9) - (b.best_plan?.total_cost ?? 1e9));
  const advice = !options.length ? 'no_matching_offer' : options[0].fits ? 'credit_can_fit' : 'repayment_too_heavy_save_instead';
  return {
    as_of,
    amount,
    purpose,
    monthly_free_cash: free,
    max_safe_monthly_payment: maxPayment,
    options,
    advice,
    next_step: options[0]?.fits ? 'Ask CIH (check_financing_eligibility, needs SCORING_FINANCEMENT consent). Only CIH decides.' : 'Do not push credit; suggest waiting or saving weekly.',
  };
}
