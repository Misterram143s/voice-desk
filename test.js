import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { classify } from './brain.js';
import { systemPrompt, escapeXml, clampSay, encodeHistory, decodeHistory, parseModelReply } from './prompt.js';
import { sayAndListen, sayAndHangup, sayAndDial, buildAction } from './twiml.js';
import { askModel, offlineReply } from './gemini.js';

const require = createRequire(import.meta.url);

test('the offline router still answers the obvious questions', () => {
  assert.equal(classify('what time do you close today').intent, 'hours');
  assert.equal(classify('how much does it cost').intent, 'price');
  assert.equal(classify('I want to book a demo').intent, 'booking');
  assert.equal(classify('blorp').confident, false);
});

test('the system prompt carries the facts the agent may state', () => {
  const prompt = systemPrompt();
  assert.match(prompt, /Monday to Saturday/);
  assert.match(prompt, /2,000 rupees/);
  assert.match(prompt, /Never ask for a card number/);
  assert.match(prompt, /Never say you are a human/);
});

test('escaping keeps caller text out of the XML', () => {
  assert.equal(escapeXml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  const xml = sayAndHangup({ say: 'bye <&> now' });
  assert.match(xml, /bye &lt;&amp;&gt; now/);
});

test('clampSay keeps a spoken line short and ends on a sentence', () => {
  const long = `${'This is a sentence. '.repeat(40)}`;
  const out = clampSay(long);
  assert.ok(out.length <= 400);
  assert.match(out, /\.$/);
});

test('history survives the URL round trip and is capped', () => {
  const history = Array.from({ length: 20 }, (_, i) => ({ r: i % 2 ? 'agent' : 'caller', t: `turn ${i} `.repeat(30) }));
  const token = encodeHistory(history);
  const back = decodeHistory(token);
  assert.ok(back.length > 0);
  assert.ok(back.length <= 6);
  assert.ok(token.length <= 1600);
  assert.equal(decodeHistory('not-base64-at-all').length, 0);
});

test('model JSON is parsed out of fences and extra prose', () => {
  assert.deepEqual(parseModelReply('{"say":"We open at ten.","action":"continue"}'), { say: 'We open at ten.', action: 'continue', parsed: true });
  const fenced = parseModelReply('```json\n{"say":"Bye.","action":"hangup"}\n```');
  assert.equal(fenced.action, 'hangup');
  const prose = parseModelReply('Sure: {"say":"The base plan is two thousand a month.","action":"continue"} thanks');
  assert.equal(prose.say, 'The base plan is two thousand a month.');
  const plain = parseModelReply('We open at ten in the morning.');
  assert.equal(plain.parsed, false);
  assert.match(plain.say, /We open at ten/);
});

test('a missing key falls back to the offline router instead of silence', async () => {
  const answer = await askModel({ utterance: 'what are your hours', apiKey: '' });
  assert.equal(answer.source, 'offline');
  assert.match(answer.say, /Monday to Saturday/);
});

test('a failing model call falls back instead of throwing', async () => {
  const boom = async () => { throw new Error('network down'); };
  const answer = await askModel({ utterance: 'how much is the plus plan', apiKey: 'fake', fetchImpl: boom });
  assert.equal(answer.source, 'offline');
  assert.match(answer.say, /rupees/);
});

test('a non-200 model response falls back', async () => {
  const notOk = async () => ({ ok: false, json: async () => ({}) });
  const answer = await askModel({ utterance: 'hello', apiKey: 'fake', fetchImpl: notOk });
  assert.equal(answer.source, 'offline');
});

test('a real model shape is used when it arrives', async () => {
  const ok = async () => ({
    ok: true,
    json: async () => ({ candidates: [{ content: { parts: [{ text: '{"say":"We are open till seven.","action":"continue"}' }] } }] })
  });
  const answer = await askModel({ utterance: 'when do you close', apiKey: 'fake', fetchImpl: ok });
  assert.equal(answer.source, 'model');
  assert.equal(answer.say, 'We are open till seven.');
});

test('the model is sent the conversation so far', async () => {
  let sent;
  const capture = async (_url, init) => {
    sent = JSON.parse(init.body);
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"say":"ok","action":"continue"}' }] } }] }) };
  };
  await askModel({
    utterance: 'the plus one',
    apiKey: 'fake',
    fetchImpl: capture,
    history: [{ r: 'caller', t: 'what plans do you have' }, { r: 'agent', t: 'Base and Plus.' }]
  });
  assert.equal(sent.contents.length, 3);
  assert.equal(sent.contents[0].role, 'user');
  assert.equal(sent.contents[1].role, 'model');
  assert.match(sent.systemInstruction.parts[0].text, /Voice Desk/);
});

test('the greeting asks for speech and points at the turn action', () => {
  const xml = sayAndListen({ say: 'Hello there', actionUrl: buildAction('/turn', { turn: 1 }) });
  assert.match(xml, /<Gather input="speech"/);
  assert.match(xml, /action="\/turn\?turn=1"/);
  assert.match(xml, /Hello there/);
});

test('action URLs carry both the turn counter and the history', () => {
  const url = buildAction('/turn', { turn: 2, h: 'abc', empty: '' });
  assert.equal(url, '/turn?turn=2&h=abc');
});

test('a transfer with no number configured ends the call instead of dialling', () => {
  const xml = sayAndDial({ say: 'Passing you over.', number: '' });
  assert.doesNotMatch(xml, /<Dial/);
  assert.match(xml, /<Hangup\/>/);
});

test('the deployed Twilio function answers a first call with a Gather', async () => {
  const fn = require('./voice.cjs');
  const context = { DOMAIN_NAME: 'demo-1234.twil.io', PATH: '/voice', GEMINI_API_KEY: '' };
  let body;
  const twilio = {
    Response: class {
      constructor() { this.headers = {}; this.body = ''; }
      appendHeader(k, v) { this.headers[k] = v; }
      setBody(b) { this.body = b; }
    }
  };
  globalThis.Twilio = twilio;
  const result = await new Promise((resolve, reject) => {
    fn.handler(context, {}, (err, res) => (err ? reject(err) : resolve(res)));
  });
  body = result.body;
  assert.match(body, /<Gather input="speech"/);
  assert.match(body, /action="https:\/\/demo-1234\.twil\.io\/turn\?turn=1"/);
  assert.equal(result.headers['content-type'], 'text/xml; charset=utf-8');
});

test('the deployed function answers a spoken turn from the offline router', async () => {
  const fn = require('./voice.cjs');
  const context = { DOMAIN_NAME: 'demo-1234.twil.io', PATH: '/voice', GEMINI_API_KEY: '' };
  globalThis.Twilio = { Response: class { constructor() { this.headers = {}; } appendHeader() {} setBody(b) { this.body = b; } } };
  const result = await new Promise((resolve, reject) => {
    fn.handler(context, { SpeechResult: 'what are your hours', turn: '1' }, (err, res) => (err ? reject(err) : resolve(res)));
  });
  assert.match(result.body, /Monday to Saturday/);
  assert.match(result.body, /turn=2/);
  assert.match(result.body, /h=/);
});

test('offlineReply never returns an empty line', () => {
  for (const said of ['', 'blorp', 'hello', 'how much', 'talk to a person']) {
    assert.ok(offlineReply(said).say.length > 10);
  }
});
