// LLM client for any OpenAI-compatible chat-completions API with tool calling.
// Providers are picked from environment variables; on errors or rate limits it falls back
// to the next provider, and finally to the offline mock brain so the demo never dies.
import { mockBrain } from './mockBrain.js';

export const PROVIDERS = {
  gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyEnv: 'GEMINI_API_KEY', model: process.env.GEMINI_MODEL || 'gemini-3.8-flash' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY', model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', keyEnv: 'OPENROUTER_API_KEY', model: process.env.OPENROUTER_MODEL || '' },
  // any other OpenAI-compatible endpoint (e.g. a local Ollama: LLM_BASE_URL=http://localhost:11434/v1)
  custom: { baseUrl: process.env.LLM_BASE_URL || '', keyEnv: 'LLM_API_KEY', model: process.env.LLM_MODEL || '' },
};

export class LlmError extends Error {
  constructor(provider, status, message) {
    super(`${provider}: ${message}`);
    this.provider = provider;
    this.status = status;
  }
}

// Order of providers to try. LLM_PROVIDER=mock forces the offline brain.
export function providerChain() {
  const forced = process.env.LLM_PROVIDER;
  if (forced === 'mock') return ['mock'];
  const available = Object.keys(PROVIDERS).filter((p) => process.env[PROVIDERS[p].keyEnv] && PROVIDERS[p].model && PROVIDERS[p].baseUrl);
  const ordered = forced && available.includes(forced) ? [forced, ...available.filter((p) => p !== forced)] : available;
  return [...ordered, 'mock'];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callProvider(name, { messages, tools, temperature = 0.2 }) {
  const p = PROVIDERS[name];
  const body = { model: p.model, messages, temperature };
  if (tools?.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    let res;
    try {
      res = await fetch(`${p.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env[p.keyEnv]}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(25000),
      });
    } catch (e) {
      throw new LlmError(name, 0, `network error: ${e.message}`);
    }
    if (res.status === 429 && attempt === 0) {
      const wait = Math.min(Number(res.headers.get('retry-after')) * 1000 || 2000, 6000);
      await sleep(wait);
      continue;
    }
    if (!res.ok) {
      const text = (await res.text()).slice(0, 300);
      throw new LlmError(name, res.status, text);
    }
    const j = await res.json();
    const msg = j.choices?.[0]?.message || {};
    return {
      provider: name,
      model: p.model,
      content: msg.content || '',
      tool_calls: (msg.tool_calls || []).map((tc) => {
        let args = {};
        try {
          args = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          args = { __unparseable__: String(tc.function?.arguments).slice(0, 200) };
        }
        return { id: tc.id || `call_${Math.random().toString(36).slice(2, 10)}`, name: tc.function?.name, arguments: args };
      }),
      usage: j.usage || null,
    };
  }
  throw new LlmError(name, 429, 'rate limited');
}

/**
 * chat({ messages, tools }) -> { provider, model, content, tool_calls: [{ id, name, arguments }] }
 * `state.failed` remembers providers that failed during this agent run so we don't retry them every step.
 */
export async function chat(req, state = { failed: new Set(), errors: [] }) {
  for (const name of providerChain()) {
    if (state.failed.has(name)) continue;
    if (name === 'mock') return { ...(await mockBrain(req)), provider: 'mock', model: 'mizanpro-mock-brain' };
    try {
      return await callProvider(name, req);
    } catch (e) {
      state.failed.add(name);
      state.errors.push({ provider: name, status: e.status, message: String(e.message).slice(0, 200) });
    }
  }
  throw new Error('No LLM available');
}
