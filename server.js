// Local development server for Voice Desk. Same behaviour as the deployed Twilio
// function (../twilio/voice.js), so you can exercise the whole call flow with curl
// before pointing a phone number at it.
//
//   GEMINI_API_KEY=... npm start
//   curl -s -X POST localhost:4180/voice
//   curl -s -X POST 'localhost:4180/turn?turn=1' --data-urlencode 'SpeechResult=what are your hours'

import http from 'node:http';
import { askModel } from './gemini.js';
import { sayAndListen, sayAndHangup, sayAndDial, buildAction } from './twiml.js';
import { encodeHistory, decodeHistory } from './prompt.js';

const PORT = Number(process.env.PORT || 4180);
const TRANSFER_NUMBER = process.env.TRANSFER_NUMBER || '';
const GREETING = 'Voice Desk here. Ask me about our hours, our pricing, or booking a demo.';
const MAX_TURNS = 8;

function xml(res, body) {
  res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8' });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({
      ok: true,
      model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
      modelKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
      transferConfigured: Boolean(TRANSFER_NUMBER)
    }));
  }

  if (req.method === 'POST' && url.pathname === '/voice') {
    return xml(res, sayAndListen({ say: GREETING, actionUrl: buildAction('/turn', { turn: 1 }) }));
  }

  if (req.method === 'POST' && url.pathname === '/turn') {
    const params = new URLSearchParams(await readBody(req));
    const turn = Number(url.searchParams.get('turn') || params.get('turn') || 0);
    const history = decodeHistory(url.searchParams.get('h') || params.get('h'));
    const utterance = params.get('SpeechResult') || '';

    if (turn >= MAX_TURNS) {
      return xml(res, sayAndHangup({ say: 'I will stop here and pass this on. Thank you for calling.' }));
    }

    const answer = await askModel({
      utterance,
      history,
      apiKey: process.env.GEMINI_API_KEY || '',
      model: process.env.GEMINI_MODEL || undefined
    });
    const nextHistory = encodeHistory([
      ...history,
      { r: 'caller', t: utterance.slice(0, 400) },
      { r: 'agent', t: answer.say }
    ]);

    if (answer.action === 'transfer' && TRANSFER_NUMBER) {
      return xml(res, sayAndDial({ say: answer.say, number: TRANSFER_NUMBER }));
    }
    if (answer.action === 'hangup') {
      return xml(res, sayAndHangup({ say: answer.say }));
    }
    return xml(res, sayAndListen({
      say: answer.say,
      actionUrl: buildAction('/turn', { turn: turn + 1, h: nextHistory })
    }));
  }

  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('Not found');
});

server.listen(PORT, () => {
  console.log(`Voice Desk on http://127.0.0.1:${PORT}  (POST /voice is the Twilio webhook)`);
});
