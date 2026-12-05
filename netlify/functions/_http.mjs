// Shared helpers for Netlify Functions (v2, Web API Request/Response).
import { BUSINESSES } from '../../agent/state.js';

export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
export const fail = (status, code, message) => json({ error: { code, message } }, status);

export async function readJson(req) {
  if (req.method !== 'POST') return { error: fail(405, 'METHOD_NOT_ALLOWED', 'Use POST.') };
  const text = await req.text();
  if (text.length > 20000) return { error: fail(413, 'TOO_LARGE', 'Request too large.') };
  try {
    return { body: JSON.parse(text || '{}') };
  } catch {
    return { error: fail(400, 'INVALID_REQUEST', 'Body must be JSON.') };
  }
}

// DEMO SESSION: in production the business comes from the CIH app session (OAuth token of the
// logged-in customer). For the hackathon demo the UI sends which persona is "logged in".
export function sessionBusiness(value) {
  return BUSINESSES.includes(value) ? value : null;
}
