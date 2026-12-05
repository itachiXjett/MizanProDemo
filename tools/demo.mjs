// Quick look at what the tools return for each business.  Run: npm run demo:tools
import { executeTool } from './registry.js';

const BUSINESSES = ['biz_fatima', 'biz_hanout', 'biz_cafe', 'biz_taxi'];
for (const business_id of BUSINESSES) {
  const s = { business_id };
  const p = executeTool('get_business_profile', {}, s).data;
  const score = executeTool('get_mizan_score', {}, s).data;
  const fc = executeTool('forecast_cash', {}, s).data;
  const al = executeTool('detect_alerts', {}, s).data;
  console.log(`\n=== ${p.display_name} (${p.city}) ===`);
  console.log(`Mizan Score ${score.score}/100 (${score.band})  history: ${score.history.map((h) => h.score).join(' → ')}`);
  for (const f of score.factors) console.log(`  ${f.key.padEnd(19)} ${String(f.points).padStart(5)} / ${f.max}  ${JSON.stringify(f.value)}`);
  console.log(`  tips: ${score.tips.map((t) => `${t.factor} (+${t.potential_gain})`).join(', ')}`);
  console.log(`Forecast 30d: start ${fc.start_balance} → end ${fc.projected_end_balance}, min ${fc.projected_min.balance} on ${fc.projected_min.date}${fc.shortfall ? `, SHORTFALL from ${fc.shortfall.first_date}` : ''}`);
  console.log(`  recurring: ${fc.scheduled_payments.map((x) => `${x.date.slice(5)} ${x.counterparty} ${x.amount}`).join(' | ')}`);
  console.log('Alerts:');
  for (const a of al.alerts) console.log(`  [${a.severity}] ${a.type} ${JSON.stringify(a.data)}`);
}
