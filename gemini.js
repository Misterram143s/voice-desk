// Talks to Gemini, with a hard timeout and an offline fallback.
//
// Why a fallback: this number is a phone line. If the model is slow, rate-limited
// or the key is missing, the caller must still hear something sensible instead of
// silence, so we fall back to the small deterministic router in ../brain.js.

import { classify } from './brain.js';
import { systemPrompt, parseModelReply, clampSay } from './prompt.js';

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const TIMEOUT_MS = 7000;

export function offlineReply(utterance) {
  const answer = classify(utterance);
  return { say: clampSay(answer.reply), action: 'continue', source: 'offline' };
}

export async function askModel({ utterance, history = [], apiKey, model = DEFAULT_MODEL, fetchImpl = fetch, timeoutMs = TIMEOUT_MS }) {
  if (!apiKey) return offlineReply(utterance);

  const contents = history.map((m) => ({
    role: m.r === 'caller' ? 'user' : 'model',
    parts: [{ text: m.t }]
  }));
  contents.push({ role: 'user', parts: [{ text: utterance || '(the caller said nothing)' }] });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${ENDPOINT}/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt() }] },
        contents,
        generationConfig: { temperature: 0.5, maxOutputTokens: 160, topP: 0.9 }
      })
    });
    // 503 is Google saying "busy, try again"; one quick retry is worth it on a
    // phone line, then we fall back to the offline router rather than leave the
    // caller in silence.
    if (response.status >= 500) {
      await new Promise((r) => setTimeout(r, 250));
      const retry = await fetchImpl(`${ENDPOINT}/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt() }] },
          contents,
          generationConfig: { temperature: 0.5, maxOutputTokens: 160, topP: 0.9 }
        })
      });
      if (!retry.ok) return offlineReply(utterance);
      const retryData = await retry.json();
      const retryParts = retryData?.candidates?.[0]?.content?.parts || [];
      const retryParsed = parseModelReply(retryParts.map((p) => p.text || '').join(' ').trim());
      return retryParsed.say ? { say: retryParsed.say, action: retryParsed.action, source: 'model' } : offlineReply(utterance);
    }
    if (!response.ok) return offlineReply(utterance);
    const data = await response.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const raw = parts.map((p) => p.text || '').join(' ').trim();
    const parsed = parseModelReply(raw);
    if (!parsed.say) return offlineReply(utterance);
    return { say: parsed.say, action: parsed.action, source: 'model' };
  } catch {
    return offlineReply(utterance);
  } finally {
    clearTimeout(timer);
  }
}
