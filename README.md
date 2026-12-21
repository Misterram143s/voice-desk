# Voice Desk

A small voice AI agent that answers a real phone call. Twilio handles the voice, the agent decides what to say next, and the whole thing is one dependency-free Node service.

Built for the **Twilio Voice AI Hackathon**, Track 1: The Voice AI Agent.

## What it does

1. Twilio receives the call and fetches `/voice`.
2. The agent answers with `<Gather input="speech">`, so Twilio does the speech recognition with its own engine. No extra vendor, no extra key.
3. Twilio posts what the caller said to `/voice/step`. The agent classifies it: hours, pricing, booking, or "get me a person".
4. It replies, transfers to a human if `TRANSFER_NUMBER` is set, or ends the call. One follow-up question, then it hangs up cleanly. No loop, no pretending.

## What it does not do

- It does not claim to be an LLM when it is not. The routing is deterministic, so the same question gets the same answer, which is the right behaviour for a business hotline. `brain.js` has one function to swap in an LLM if you want free-form answers.
- It does not collect card numbers, passwords or anything else a caller should not say out loud.
- It never invents a person: with no `TRANSFER_NUMBER`, a transfer request ends the call and says so.

## Run it

```bash
npm start                       # listens on 4180
PORT=4180 TRANSFER_NUMBER=+91... npm start
```

Point a Twilio phone number's Voice webhook at `https://<your-host>/voice` (HTTP POST) and call it.

Deploy anywhere that runs Node: a small VM, Fly, Railway, or a tunnel from your laptop (`ngrok http 4180`).

## Tests

```bash
npm test
```

Ten tests: intent routing across phrasings, unclear speech staying honest, TwiML escaping so a caller cannot inject markup, and a transfer that will not dial when there is no number.

## Honest note on the Twilio trial

This was built and tested on a free trial account. The trial is enough to demo the agent, but two limits matter for judging:

- **Calls only reach verified numbers** (up to five, same country). A judge abroad cannot call a trial number, so a live public line needs an upgraded account.
- **A trial notice plays at the start of each call**, and trial numbers are shared and not portable.

The submission says this plainly rather than implying a public demo line exists.

## Structure

```
server.js   HTTP routes: /voice, /voice/step, /health
brain.js    speech -> intent -> reply
twiml.js    TwiML builders, with escaping
test.js     node:test
```

## Licence

MIT.
