// Voice Desk — the deployed Twilio Function.
//
// This is the copy that runs on Twilio's serverless runtime, so the phone number
// has a public webhook with no separate host to pay for. It is deliberately one
// file and CommonJS: Twilio Functions load a single handler per path.
//
// The same logic lives in the ES modules beside this file (prompt.js, twiml.js,
// gemini.js) for the local server and the tests.
// If you change the persona or the rules, change both (lib/prompt.js and here).
//
// Environment variables to set on the function (Twilio console -> Service ->
// Environment Variables):
//   GEMINI_API_KEY  the model key. With no key the agent still answers, using the
//                   small offline router at the bottom of this file.
//   GEMINI_MODEL    optional, defaults to gemini-3.5-flash-lite
//   TRANSFER_NUMBER optional, an E.164 number to dial when the caller asks for a person

const VOICE = 'Polly.Aditi';
const LANGUAGE = 'en-IN';
const MAX_SAY = 400;
const MAX_HISTORY_CHARS = 1200;
const MODEL_TIMEOUT_MS = 7000;

const BUSINESS = {
  name: 'Voice Desk',
  hours: 'Monday to Saturday, 10:00 to 19:00 India time. Closed on Sunday.',
  plans: [
    { name: 'Base', price: '2,000 rupees a month', includes: 'the hotline and email support' },
    { name: 'Plus', price: '5,000 rupees a month', includes: 'the hotline, email support and a monthly review call' }
  ]
};

function systemPrompt(transferConfigured) {
  const plans = BUSINESS.plans.map((p) => `${p.name}: ${p.price}, ${p.includes}`).join('. ');
  return [
    `You are the phone assistant for ${BUSINESS.name}, a small studio in India. You are talking to someone who called a real phone number, so everything you say is read aloud.`,
    '',
    'How to speak:',
    '- One or two short sentences. Never more than 40 words.',
    '- Plain spoken English. No markdown, no lists, no emoji, no stage directions.',
    '- Say numbers the way a person says them out loud.',
    '- If you did not understand, ask the caller to say it once more, briefly.',
    '',
    'What you know:',
    `- Hours: ${BUSINESS.hours}`,
    `- Plans: ${plans}`,
    '- A demo can be booked. To book, you need a name, the day they prefer, and a phone number to call back. Ask for whichever of those is missing, one question at a time.',
    transferConfigured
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
const escapeXml = (text = '') => String(text).replace(/[<>&'"]/g, (c) => ESCAPES[c]);

function clampSay(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= MAX_SAY) return clean;
  const cut = clean.slice(0, MAX_SAY);
  const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  return stop > 80 ? cut.slice(0, stop + 1) : `${cut.trim()}...`;
}

function encodeHistory(history) {
  const trimmed = history.slice(-6);
  let json = JSON.stringify(trimmed);
  while (json.length > MAX_HISTORY_CHARS && trimmed.length > 0) {
    trimmed.shift();
    json = JSON.stringify(trimmed);
  }
  return Buffer.from(json, 'utf8').toString('base64url');
}

function decodeHistory(token) {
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

function parseModelReply(raw) {
  const text = String(raw || '').trim();
  if (!text) return { say: '', action: 'continue' };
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
      return { say, action };
    } catch {
      // try the next candidate
    }
  }
  return { say: clampSay(text), action: 'continue' };
}

// Offline router: used when there is no key, the model errors, or it times out.
const OFFLINE = [
  { pattern: /\b(open|close|closing|opening|hours|timing|timings|late)\b/i, reply: 'We are open Monday to Saturday, ten in the morning to seven in the evening, India time. On Sunday we are closed.' },
  { pattern: /\b(prices?|pricing|costs?|charges?|charging|fees?|rates?|how much)\b/i, reply: 'The base plan is two thousand rupees a month, and the plus plan is five thousand. Which one would you like to hear about?' },
  { pattern: /\b(book|booking|appointments?|schedule|slots?|reserve|demo)\b/i, reply: 'I can note a booking request. Tell me your name and the day you prefer, and someone will confirm within one working day.' },
  { pattern: /\b(human|person|agent|talk to someone|manager|support|complaint)\b/i, reply: 'I will note your name and number and someone will call you back.' },
  { pattern: /^\s*(hi|hello|hey|namaste|good morning|good evening)\b/i, reply: 'Hello. This is the Voice Desk. You can ask about hours, pricing, or booking a demo.' }
];

function offlineReply(utterance) {
  const said = String(utterance || '').trim();
  if (!said) return { say: 'Sorry, I did not catch that. You can ask about hours, pricing, or booking a demo.', action: 'continue' };
  for (const entry of OFFLINE) {
    if (entry.pattern.test(said)) return { say: entry.reply, action: 'continue' };
  }
  return { say: 'I can help with hours, pricing, or booking a demo. Which one do you need?', action: 'continue' };
}

async function askModel(utterance, history, apiKey, model, retried = false) {
  if (!apiKey) return offlineReply(utterance);
  const contents = history.map((m) => ({ role: m.r === 'caller' ? 'user' : 'model', parts: [{ text: m.t }] }));
  contents.push({ role: 'user', parts: [{ text: utterance || '(the caller said nothing)' }] });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS);
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt(Boolean(process.env.TRANSFER_NUMBER)) }] },
        contents,
        generationConfig: { temperature: 0.5, maxOutputTokens: 160, topP: 0.9 }
      })
    });
    if (response.status >= 500 && !retried) {
      await new Promise((r) => setTimeout(r, 250));
      clearTimeout(timer);
      return askModel(utterance, history, apiKey, model, true);
    }
    if (!response.ok) return offlineReply(utterance);
    const data = await response.json();
    const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    const raw = parts.map((p) => p.text || '').join(' ').trim();
    const parsed = parseModelReply(raw);
    return parsed.say ? parsed : offlineReply(utterance);
  } catch {
    return offlineReply(utterance);
  } finally {
    clearTimeout(timer);
  }
}

function buildAction(base, params) {
  const query = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&');
  return query ? `${base}?${query}` : base;
}

function sayAndListen(say, actionUrl) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" language="${LANGUAGE}" speechTimeout="auto" timeout="6" action="${escapeXml(actionUrl)}" method="POST">
    <Say voice="${VOICE}" language="${LANGUAGE}">${escapeXml(say)}</Say>
  </Gather>
  <Say voice="${VOICE}" language="${LANGUAGE}">I did not hear anything, so I will end the call here. Call again any time.</Say>
  <Hangup/>
</Response>`;
}

function sayAndHangup(say) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${VOICE}" language="${LANGUAGE}">${escapeXml(say)}</Say>
  <Hangup/>
</Response>`;
}

function sayAndDial(say, number) {
  if (!number) return sayAndHangup(`${say} Nobody is free to take the call right now, so I will end here.`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${VOICE}" language="${LANGUAGE}">${escapeXml(say)}</Say>
  <Dial timeout="25">${escapeXml(number)}</Dial>
  <Say voice="${VOICE}" language="${LANGUAGE}">Nobody picked up. Please call again later.</Say>
  <Hangup/>
</Response>`;
}

exports.handler = async function (context, event, callback) {
  const twilioResponse = new Twilio.Response();
  twilioResponse.appendHeader('content-type', 'text/xml; charset=utf-8');

  const apiKey = (typeof context.GEMINI_API_KEY !== 'undefined' && context.GEMINI_API_KEY) || process.env.GEMINI_API_KEY || '';
  const model = (typeof context.GEMINI_MODEL !== 'undefined' && context.GEMINI_MODEL) || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const transferNumber = (typeof context.TRANSFER_NUMBER !== 'undefined' && context.TRANSFER_NUMBER) || process.env.TRANSFER_NUMBER || '';

  const serviceUrl = `https://${context.DOMAIN_NAME}${context.PATH.replace(/\/voice$/, '')}`;
  const actionPath = `${serviceUrl}/turn`;
  const turn = Number(event.turn || 0);
  const history = decodeHistory(event.h || event.history);
  const utterance = event.SpeechResult || '';
  const isFirstTurn = !utterance;

  if (isFirstTurn) {
    const greeting = 'Voice Desk here. Ask me about our hours, our pricing, or booking a demo.';
    twilioResponse.setBody(sayAndListen(greeting, buildAction(actionPath, { turn: 1 })));
    return callback(null, twilioResponse);
  }

  // A hard stop so a confused caller never gets stuck in a loop of questions.
  if (turn >= 8) {
    twilioResponse.setBody(sayAndHangup('I will stop here and pass this on. Thank you for calling.'));
    return callback(null, twilioResponse);
  }

  const answer = await askModel(utterance, history, apiKey, model);
  const nextHistory = encodeHistory([...history, { r: 'caller', t: utterance.slice(0, 400) }, { r: 'agent', t: answer.say }]);

  if (answer.action === 'transfer' && transferNumber) {
    twilioResponse.setBody(sayAndDial(answer.say, transferNumber));
    return callback(null, twilioResponse);
  }
  if (answer.action === 'hangup') {
    twilioResponse.setBody(sayAndHangup(answer.say));
    return callback(null, twilioResponse);
  }

  const nextAction = buildAction(actionPath, { turn: turn + 1, h: nextHistory });
  twilioResponse.setBody(sayAndListen(answer.say, nextAction));
  return callback(null, twilioResponse);
};
