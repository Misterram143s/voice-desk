// TwiML builders. <Gather input="speech"> uses Twilio's own recognition, so the
// agent needs no extra speech vendor and stays inside the trial's basic verbs.

const escape = (text = '') => String(text).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

export function gatherTwiml({ prompt, actionPath = '/voice/step', timeout = 5 }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" language="en-IN" speechTimeout="auto" timeout="${timeout}" action="${escape(actionPath)}" method="POST">
    <Say voice="Polly.Aditi" language="en-IN">${escape(prompt)}</Say>
  </Gather>
  <Say voice="Polly.Aditi" language="en-IN">I did not hear anything. Please call back and I will try again. Goodbye.</Say>
  <Hangup/>
</Response>`;
}

export function goodbyeTwiml({ text }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="Polly.Aditi" language="en-IN">${escape(text)}</Say>
  <Hangup/>
</Response>`;
}

export function transferTwiml({ text, number }) {
  if (!number) return goodbyeTwiml({ text: `${text} Nobody is available to take the call right now, so I will end here.` });
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="Polly.Aditi" language="en-IN">${escape(text)}</Say>
  <Dial timeout="25">${escape(number)}</Dial>
  <Say voice="Polly.Aditi" language="en-IN">Nobody picked up. Please try again later. Goodbye.</Say>
  <Hangup/>
</Response>`;
}
