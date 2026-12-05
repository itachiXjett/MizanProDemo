// Talk to the agent from the terminal.
//   node agent/cli.mjs biz_fatima "chhal sreft 3la sel3a f oktobr?"
//   node agent/cli.mjs biz_fatima --daily
//   node agent/cli.mjs biz_fatima --approve <action_id> [otp]
//   node agent/cli.mjs biz_fatima --reset
import { existsSync, readFileSync } from 'node:fs';
// load .env if present (Netlify dev does this automatically)
if (existsSync('.env')) for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*([^#\s]*)/);
  if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const { runAgent, decide } = await import('./loop.js');
const { resetMemory, loadMemory } = await import('./memory.js');
const { providerChain } = await import('./llm.js');

const [businessId, ...rest] = process.argv.slice(2);
if (!businessId) {
  console.log('Usage: node agent/cli.mjs <biz_fatima|biz_hanout|biz_cafe|biz_taxi> "message" | --daily | --approve <id> [otp] | --reset | --state');
  process.exit(1);
}
console.log(`brain chain: ${providerChain().join(' → ')}\n`);

if (rest[0] === '--reset') {
  await resetMemory(businessId);
  console.log('memory reset');
} else if (rest[0] === '--state') {
  const m = await loadMemory(businessId);
  console.log(JSON.stringify({ consents: m.consents, actions: m.actions.map(({ id, type, status }) => ({ id, type, status })), notifications: m.notifications.length, audit_entries: m.audit.length }, null, 2));
} else if (rest[0] === '--approve' || rest[0] === '--reject') {
  const r = await decide({ businessId, actionId: rest[1], decision: rest[0] === '--approve' ? 'approve' : 'reject', otp: rest[2] });
  console.log(JSON.stringify(r, null, 2));
} else {
  const trigger = rest[0] === '--daily' ? { type: 'daily_check' } : { type: 'user_message', text: rest.join(' ') };
  const r = await runAgent({ businessId, trigger });
  console.log('— trace —');
  for (const t of r.trace) console.log(`  step ${t.step}: ${t.tool}(${JSON.stringify(t.args).slice(0, 120)}) ${t.ok ? 'ok' : `ERROR ${t.error}`}`);
  if (r.proposals.length) {
    console.log('— waiting for owner approval —');
    for (const p of r.proposals) console.log(`  ${p.id}  ${p.type}  ${JSON.stringify(p.params)}${p.needs_otp ? '  (OTP required)' : ''}`);
  }
  for (const n of r.notifications) console.log(`— notification [${n.priority}] —\n  ${n.title}\n  ${n.message}`);
  console.log(`— reply (${r.brain.join(', ')}) —\n${r.reply}`);
  if (r.flags.length) console.log(`flags: ${r.flags.join(', ')}`);
  if (r.llm_errors.length) console.log(`llm errors: ${JSON.stringify(r.llm_errors)}`);
}
