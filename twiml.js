// TwiML builders for a turn-taking voice agent: say one line, then listen.
// Plain strings, so the same shapes run in the local server and inside a
// Twilio-hosted function, and the tests can assert on the XML directly.

import { escapeXml, VOICE, LANGUAGE } from './prompt.js';

export function buildAction(base, params = {}) {
  const query = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&');
  return query ? `${base}?${query}` : base;
}

export function sayAndListen({ say, actionUrl, timeout = 6 }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" language="${LANGUAGE}" speechTimeout="auto" timeout="${timeout}" action="${escapeXml(actionUrl)}" method="POST">
    <Say voice="${VOICE}" language="${LANGUAGE}">${escapeXml(say)}</Say>
  </Gather>
  <Say voice="${VOICE}" language="${LANGUAGE}">I did not hear anything, so I will end the call here. Call again any time.</Say>
  <Hangup/>
</Response>`;
}

export function sayAndHangup({ say }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${VOICE}" language="${LANGUAGE}">${escapeXml(say)}</Say>
  <Hangup/>
</Response>`;
}

export function sayAndDial({ say, number }) {
  if (!number) return sayAndHangup({ say: `${say} Nobody is free to take the call right now, so I will end here.` });
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${VOICE}" language="${LANGUAGE}">${escapeXml(say)}</Say>
  <Dial timeout="25">${escapeXml(number)}</Dial>
  <Say voice="${VOICE}" language="${LANGUAGE}">Nobody picked up. Please call again later.</Say>
  <Hangup/>
</Response>`;
}

export function errorTwiml() {
  return sayAndHangup({ say: 'Sorry, something went wrong on our side. Please call again in a moment.' });
}
