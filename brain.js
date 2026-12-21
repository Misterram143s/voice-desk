// Turns what the caller said into what the agent should do next.
// Deterministic on purpose: a hotline that answers the same question the same way
// is easier to trust than one that improvises. Swap `reply` for an LLM call if wanted.

const INTENTS = [
  {
    name: 'hours',
    patterns: [/\b(open|close|closing|opening|hours|timing|timings|late)\b/i],
    reply: 'We are open Monday to Saturday, ten in the morning to seven in the evening, India time. On Sunday we are closed.'
  },
  {
    name: 'price',
    patterns: [/\b(prices?|pricing|costs?|charges?|charging|fees?|rates?|how much)\b/i],
    reply: 'The base plan starts at two thousand rupees a month. I can send the full price list to your email if you tell me the address.'
  },
  {
    name: 'booking',
    patterns: [/\b(book|booking|appointments?|schedule|slots?|reserve|demo)\b/i],
    reply: 'I can note a booking request. Tell me the day you prefer and a phone number, and someone will confirm within one working day.'
  },
  {
    name: 'human',
    patterns: [/\b(human|person|agent|talk to someone|manager|support|complaint)\b/i],
    reply: 'I will pass you to a person. Please hold for a moment.'
  },
  {
    name: 'greeting',
    patterns: [/^\s*(hi|hello|hey|namaste|good morning|good evening)\b/i],
    reply: 'Hello. This is the Voice Desk. You can ask about hours, pricing, or booking a demo.'
  }
];

export function classify(text = '') {
  const said = String(text).trim();
  if (!said) return { intent: 'unclear', reply: "Sorry, I did not catch that. You can ask about hours, pricing, or booking a demo.", confident: false };
  for (const intent of INTENTS) {
    if (intent.patterns.some((pattern) => pattern.test(said))) {
      return { intent: intent.name, reply: intent.reply, confident: true };
    }
  }
  return {
    intent: 'unclear',
    reply: "I can help with hours, pricing, or booking a demo. Which one do you need?",
    confident: false
  };
}

export const intents = INTENTS.map((i) => i.name);
