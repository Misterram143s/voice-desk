// The persona and the rules the model answers under, plus the small helpers the
// Twilio function and the local server both use. No dependencies, no network here,
// so this file is testable on its own.

export const BUSINESS = {
  name: 'Voice Desk',
  // Sample data. A real deployment replaces these strings; the README says so.
  hours: 'Monday to Saturday, 10:00 to 19:00 India time. Closed on Sunday.',
  plans: [
    { name: 'Base', price: '2,000 rupees a month', includes: 'the hotline and email support' },
    { name: 'Plus', price: '5,000 rupees a month', includes: 'the hotline, email support and a monthly review call' }
  ],
  transferConfigured: false
};

export function systemPrompt(business = BUSINESS) {
  const plans = business.plans.map((p) => `${p.name}: ${p.price}, ${p.includes}`).join('. ');
  return [
    `You are the phone assistant for ${business.name}, a small studio in India. You are talking to someone who called a real phone number, so everything you say is read aloud.`,
    '',
    'How to speak:',
    '- One or two short sentences. Never more than 40 words.',
    '- Plain spoken English. No markdown, no lists, no emoji, no stage directions.',
    '- Say numbers the way a person says them out loud.',
    '- If you did not understand, ask the caller to say it once more, briefly.',
    '',
    'What you know:',
    `- Hours: ${business.hours}`,
    `- Plans: ${plans}`,
    '- A demo can be booked. To book, you need a name, the day they prefer, and a phone number to call back. Ask for whichever of those is missing, one question at a time.',
    business.transferConfigured
      ? '- If they ask for a person, say you are passing them over, and set action to transfer.'
      : '- Nobody is available to take a transfer on this line. If they ask for a person, take their name and number and say someone will call them back.',
    '',
    'What you must not do:',
    '- Never invent a price, a discount, a delivery date or a promise that is not above.',
    '- Never ask for a card number, a password, an OTP or an Aadhaar number.',
    '- Never say you are a human. If asked, say you are the automated assistant.',
    '- Never agree to something the business has not agreed to. Offer to pass the request on instead.',
    '',
    'Answer with JSON only, in this shape:',
    '{"say": "what to speak next", "action": "continue" | "hangup" | "transfer"}',
    'Use "hangup" when the call is finished or the caller says goodbye. Use "continue" for everything else.'
  ].join('\n');
}

const ESCAPES = { '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' };

export function escapeXml(text = '') {
  return String(text).replace(/[<>&'"]/g, (c) => ESCAPES[c]);
}

export const VOICE = 'Polly.Aditi';
export const LANGUAGE = 'en-IN';

// A short spoken line never needs more than a few hundred characters, and the
// history travels inside the Gather action URL, so both are capped.
export const MAX_SAY = 400;
export const MAX_HISTORY_CHARS = 1200;

export function clampSay(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= MAX_SAY) return clean;
  const cut = clean.slice(0, MAX_SAY);
  const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  return stop > 80 ? cut.slice(0, stop + 1) : `${cut.trim()}…`;
}

export function encodeHistory(history = []) {
  const trimmed = history.slice(-6);
  let json = JSON.stringify(trimmed);
  while (json.length > MAX_HISTORY_CHARS && trimmed.length > 0) {
    trimmed.shift();
    json = JSON.stringify(trimmed);
  }
  return Buffer.from(json, 'utf8').toString('base64url');
}

export function decodeHistory(token = '') {
  if (!token) return [];
  try {
    const parsed = JSON.parse(Buffer.from(String(token), 'base64url').toString('utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((m) => m && typeof m.t === 'string' && (m.r === 'caller' || m.r === 'agent'))
      .map((m) => ({ r: m.r, t: String(m.t).slice(0, 400) }));
  } catch {
    return [];
  }
}

// The model is asked for JSON. It sometimes wraps it in a fence or adds a
// sentence, so parse defensively and fall back to speaking the text as-is.
export function parseModelReply(raw) {
  const text = String(raw || '').trim();
  if (!text) return { say: '', action: 'continue', parsed: false };
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenced ? fenced[1] : null, text].filter(Boolean);
  for (const candidate of candidates) {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start === -1 || end === -1 || end < start) continue;
    try {
      const obj = JSON.parse(candidate.slice(start, end + 1));
      const say = clampSay(obj.say || obj.response || obj.text || '');
      if (!say) continue;
      const action = ['continue', 'hangup', 'transfer'].includes(obj.action) ? obj.action : 'continue';
      return { say, action, parsed: true };
    } catch {
      // try the next candidate
    }
  }
  return { say: clampSay(text), action: 'continue', parsed: false };
}
