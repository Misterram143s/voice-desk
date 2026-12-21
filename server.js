// Voice Desk: a small voice agent that answers a real phone call.
// Incoming call -> <Gather input="speech"> -> classify -> reply, transfer or hang up.
// No dependencies. Node 18+.
import http from 'node:http';
import { classify } from './brain.js';
import { gatherTwiml, goodbyeTwiml, transferTwiml } from './twiml.js';

const PORT = Number(process.env.PORT || 4180);
const TRANSFER_NUMBER = process.env.TRANSFER_NUMBER || '';
const GREETING = 'Voice Desk here. Ask me about our hours, our pricing, or booking a demo.';

function twiml(res, xml) {
  res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8' });
  res.end(xml);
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
    return res.end(JSON.stringify({ ok: true, transferConfigured: Boolean(TRANSFER_NUMBER) }));
  }

  // Twilio fetches this when the call connects.
  if (req.method === 'POST' && url.pathname === '/voice') {
    return twiml(res, gatherTwiml({ prompt: GREETING }));
  }

  // Twilio posts what the caller said here.
  if (req.method === 'POST' && url.pathname === '/voice/step') {
    const body = await readBody(req);
    const params = new URLSearchParams(body);
    const said = params.get('SpeechResult') || '';
    const answer = classify(said);

    if (answer.intent === 'human') {
      return twiml(res, transferTwiml({ text: answer.reply, number: TRANSFER_NUMBER }));
    }
    if (answer.intent === 'booking') {
      return twiml(res, goodbyeTwiml({ text: `${answer.reply} Thank you for calling.` }));
    }
    // One follow-up question, then a clean end. Keeps the call short and honest.
    if (params.get('attempt') === '2') {
      return twiml(res, goodbyeTwiml({ text: `${answer.reply} Thanks for calling.` }));
    }
    return twiml(res, gatherTwiml({ prompt: answer.reply, actionPath: '/voice/step?attempt=2' }));
  }

  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('Not found');
});

server.listen(PORT, () => {
  console.log(`Voice Desk on http://127.0.0.1:${PORT}  (POST /voice is the Twilio webhook)`);
});
