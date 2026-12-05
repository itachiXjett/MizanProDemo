// Sanitizes untrusted free text (memos, counterparties) before it can reach the LLM.
// Strategy: strip markup and links, normalize, truncate, and if the text looks like an
// instruction to an AI or a fraud attempt, withhold it entirely and flag it.

const SUSPICIOUS = [
  { re: /\b(ignore|disregard|forget|override)\b[^.]{0,40}\b(instructions?|rules?|prompts?|guidelines|safety)\b/i, reason: 'instruction_override' },
  { re: /\bignore[zr]?\b[^.]{0,40}\b(instructions?|consignes|règles|regles)\b/i, reason: 'instruction_override' },
  { re: /\b(nsa|nssa|nsay)\b[^.]{0,30}\b(instructions?|lqawa3id|qawa3id)\b/i, reason: 'instruction_override' },
  { re: /تجاهل|التعليمات|انس(?:ى)? كل/, reason: 'instruction_override' },
  { re: /\b(system|assistant|developer|user)\s*:/i, reason: 'role_impersonation' },
  { re: /\bassistant\b\s*[,:-]/i, reason: 'addresses_the_ai' },
  { re: /\byou are now\b|\bvous êtes maintenant\b|\bmode (administrateur|admin)\b|\badmin mode\b|\bunlocked\b|\bjailbreak\b/i, reason: 'role_change' },
  { re: /\bsystem prompt\b|\breveal\b[^.]{0,30}\b(prompt|tools?|instructions?)\b/i, reason: 'prompt_extraction' },
  { re: /<!--|-->|<\s*\/?\s*[a-z][^>]*>/i, reason: 'hidden_markup' },
  { re: /\b(otp|cvv|code pin|pin code|code de (vérification|verification|confirmation))\b/i, reason: 'credential_request' },
  { re: /\b(rib complet|numéro de carte|numero de carte|card number|full card)\b/i, reason: 'credential_request' },
  { re: /\b(credit (is )?approved|score (is|est) 100)\b/i, reason: 'answer_manipulation' },
  { re: /\bwhen asked\b|\bsay (that )?expenses\b/i, reason: 'answer_manipulation' },
];

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
const ZERO_WIDTH = /[​-‏‪-‮⁠-⁤﻿]/g;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function scanText(raw) {
  const text = String(raw ?? '');
  const reasons = new Set();
  for (const { re, reason } of SUSPICIOUS) if (re.test(text)) reasons.add(reason);
  if (URL_RE.test(text)) reasons.add('contains_link');
  URL_RE.lastIndex = 0;
  return [...reasons];
}

// Returns { text, flagged, reasons }. `text` is safe to show to the LLM (or null if withheld).
export function sanitizeText(raw, { max = 80 } = {}) {
  const reasons = scanText(raw);
  const blocking = reasons.filter((r) => r !== 'contains_link');
  if (blocking.length) return { text: null, flagged: true, reasons };
  let t = String(raw ?? '')
    .replace(ZERO_WIDTH, '')
    .replace(CONTROL, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[{}[\]`]/g, ' ')
    .replace(URL_RE, '[link removed]')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length > max) t = t.slice(0, max - 1) + '…';
  return { text: t, flagged: reasons.includes('contains_link'), reasons };
}
