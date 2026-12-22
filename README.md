# Voice Desk

A voice AI agent that answers a real phone call. Someone dials the number, says what they need, and a language model answers them out loud, one turn at a time. No app, no menu tree, no "press 1".

Built for the **Twilio Voice AI Hackathon**, Track 1: a voice AI agent or hotline that does real work.

## How a call goes

```
caller dials the Twilio number
   -> POST /voice            Twilio Function returns <Gather input="speech"> and a greeting
   -> caller speaks          Twilio transcribes it (SpeechResult)
   -> POST /turn             the function sends the transcript plus the conversation so far
                             to Gemini, gets back one short line and an action
   -> <Say> + <Gather>       the reply is spoken, then it listens again
   -> hangup / transfer      when the model says the call is done, or the caller asks for a person
```

The whole agent runs as a **Twilio-hosted function**, so the number has a public webhook and there is no separate server to rent, patch or keep awake. The function calls the model over HTTPS.

## What it does on the call

- Answers hours and plan questions from a fixed set of facts, never from invention.
- Takes a demo booking: asks for the missing detail one question at a time.
- Takes a message when the caller wants a person, because this line has no one to transfer to.
- Refuses to take card numbers, OTPs or passwords, and says it is an automated assistant when asked.
- Stops after eight turns so a confused caller is never trapped in a loop.

## When the model is not available

A phone line cannot go silent. If the key is missing, the model times out (7s), returns an error or is rate-limited, the agent falls back to a small deterministic router in `brain.js` and keeps the call going with the same facts. It retries once on a 5xx first, because Google's "high demand" errors are usually momentary.

## Layout

```
voice.cjs   the deployed Twilio Function (CommonJS, single file, no imports)
prompt.js     persona, the facts it may state, TwiML escaping, history encoding
gemini.js     the model call, timeout, retry, offline fallback
twiml.js      TwiML builders (say-and-listen, say-and-hang-up, say-and-dial)
brain.js          the offline router used when the model is unavailable
server.js         local dev server with the same behaviour, for testing before you dial
test.js           17 tests: parsing, escaping, history, fallbacks, the deployed handler
```

`voice.cjs` is deliberately standalone: Twilio's runtime loads one handler per path, so it carries its own copy of the prompt and the TwiML helpers. If you change the persona, change both it and `prompt.js`.

## Deploy it

1. Create a Twilio Function service, add a function at path `/voice`, and paste `voice.cjs`.
2. Set the function's environment variables:
   - `GEMINI_API_KEY` — a Google AI Studio key (free tier is enough for a hotline).
   - `GEMINI_MODEL` — optional, defaults to `gemini-3.5-flash-lite`.
   - `TRANSFER_NUMBER` — optional, an E.164 number to dial when a caller asks for a person.
3. Make the function public (it has to be reachable by Twilio's webhook) and deploy.
4. Point a phone number's Voice webhook at `https://<service>-<environment>.twil.io/voice`, method POST.
5. Call it.

Local run, same logic:

```bash
GEMINI_API_KEY=... npm start        # http://127.0.0.1:4180
curl -s -X POST localhost:4180/voice
curl -s -X POST 'localhost:4180/turn?turn=1' --data-urlencode 'SpeechResult=when do you close?'
npm test
```

## Honest notes

- **The code was written by an AI agent under the account owner's direction**, from his brief: build a real voice agent for this hackathon. He reviewed and directed the work; he did not type the lines. This is disclosed here and in the submission rather than implied otherwise.
- **The business is synthetic.** "Voice Desk", the hours and the two plan prices are sample data for the demo, not a real studio. The point is the call handling, not the prices.
- **The trial account matters.** Twilio trial credit is enough to run the agent and receive calls, but a trial number plays a short trial notice before the webhook runs, and trial outbound calls only reach verified numbers. The line is real and callable; the notice is Twilio's, not the agent's.
- **Speech recognition is Twilio's**, not a second vendor. That keeps the call inside one provider and the latency low, at the cost of Twilio's transcription quality on heavy accents.
- **Not a general assistant.** It answers from the facts in the prompt and says so when it cannot. That is deliberate: a hotline that invents a price is worse than one that says "let me take your number".

## Licence

MIT.
