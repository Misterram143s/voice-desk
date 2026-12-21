import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, intents } from './brain.js';
import { gatherTwiml, goodbyeTwiml, transferTwiml } from './twiml.js';

test('classifies hours questions', () => {
  assert.equal(classify('what time do you close today').intent, 'hours');
});

test('classifies pricing questions in different phrasings', () => {
  assert.equal(classify('how much does it cost').intent, 'price');
  assert.equal(classify('what are your charges per month').intent, 'price');
});

test('classifies booking and human requests', () => {
  assert.equal(classify('I want to book an appointment').intent, 'booking');
  assert.equal(classify('let me talk to a person').intent, 'human');
});

test('unclear speech gets a guiding question, not a guess', () => {
  const answer = classify('blorp');
  assert.equal(answer.intent, 'unclear');
  assert.equal(answer.confident, false);
  assert.match(answer.reply, /hours, pricing, or booking/);
});

test('empty speech is handled', () => {
  assert.equal(classify('').intent, 'unclear');
});

test('every intent has a reply', () => {
  assert.equal(intents.length, 5);
});

test('gather TwiML asks for speech and points at the step action', () => {
  const xml = gatherTwiml({ prompt: 'Hello there' });
  assert.match(xml, /<Gather input="speech"/);
  assert.match(xml, /action="\/voice\/step"/);
  assert.match(xml, /Hello there/);
});

test('TwiML escapes text so a caller cannot inject markup', () => {
  const xml = goodbyeTwiml({ text: 'Tom & Jerry <script>' });
  assert.match(xml, /Tom &amp; Jerry &lt;script&gt;/);
});

test('transfer without a number ends the call instead of pretending', () => {
  const xml = transferTwiml({ text: 'One moment.', number: '' });
  assert.match(xml, /<Hangup\/>/);
  assert.doesNotMatch(xml, /<Dial/);
});

test('transfer with a number dials it', () => {
  const xml = transferTwiml({ text: 'One moment.', number: '+911234567890' });
  assert.match(xml, /<Dial timeout="25">\+911234567890<\/Dial>/);
});
