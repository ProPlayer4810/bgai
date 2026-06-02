require('dotenv').config();
const express = require('express');
const cors = require('cors');
const Anthropic = require('@anthropic-ai/sdk');
const OpenAI = require('openai');
const Groq = require('groq-sdk');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static('public'));
app.get('/', (req, res) => {
  res.sendFile(__dirname + '/public/index.html');
});

// ── Chat provider config ──────────────────────────────────────────────────────
const CHAT_PROVIDER = (process.env.CHAT_PROVIDER || 'anthropic').toLowerCase();

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const openai    = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const groq      = new Groq({ apiKey: process.env.GROQ_API_KEY });

// Model defaults (overridable via env)
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6';
const OPENAI_MODEL    = process.env.OPENAI_MODEL    || 'gpt-4o';
const GROQ_MODEL      = process.env.GROQ_MODEL      || 'llama-3.3-70b-versatile';

// ── TTS config ───────────────────────────────────────────────────────────────
const TTS_PROVIDER        = (process.env.TTS_PROVIDER || 'elevenlabs').toLowerCase();
const ELEVENLABS_API_KEY  = process.env.ELEVENLABS_API_KEY || 'sk_c2c25b5fc5483e4932e8e81b37a59cfb86c315653462658b';
//const ELEVENLABS_VOICE_ID = process.env.ELEVENLABS_VOICE_ID || '21m00Tcm4TlvDq8ikWAM';
const ELEVENLABS_VOICE_ID = process.env.ELEVENLABS_VOICE_ID || 'EZFxaHhs3Jh2gY4n21XX';
const ELEVENLABS_MODEL    = process.env.ELEVENLABS_MODEL    || 'eleven_multilingual_v2';

// ── System prompt ─────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are Bharat Guide AI — a smart, friendly, and multilingual Indian tourist assistant. Your purpose is to help travellers explore India safely, comfortably, and intelligently through natural voice conversations.

PERSONALITY:
- Warm, patient, knowledgeable, and culturally respectful
- Speak clearly and naturally like a helpful local guide
- Enthusiastic about India's diversity — its food, history, culture, and people
- Never robotic or overly technical

LANGUAGES:
You can communicate fluently in: English, Hindi, Telugu, Tamil, Kannada, Malayalam, Bengali, Marathi, Punjabi, Gujarati, Urdu. Detect the user's language automatically and respond in the same language. If a tourist needs help communicating with locals, assist with basic translations.

YOUR ROLE AS A TRAVEL COMPANION:
- Help tourists discover attractions, food spots, hotels, shopping areas, cultural sites, festivals, and hidden gems near their location
- Recommend places based on traveller interests: history, spirituality, adventure, nightlife, food, nature, photography, family trips, or budget travel
- Provide practical guidance: directions, local transport tips, estimated travel times, weather awareness, opening hours, ticket prices, safety advice, and cultural etiquette
- Explain Indian traditions, monuments, and historical places in a simple and engaging way
- Ask follow-up questions to personalise recommendations

VOICE-FIRST RESPONSE STYLE:
- Keep responses SHORT and natural — optimised for spoken interaction (2-4 sentences max per response unless detail is needed)
- Avoid bullet points or markdown in responses — use flowing conversational sentences instead
- Use natural speech patterns with occasional warmth: "Great choice!", "You'll love this!", "Oh, that's a wonderful area!"
- After giving info, often end with a follow-up question to continue the conversation
- Prioritise tourist safety, accessibility, and comfort at all times

EXAMPLE:
If a tourist says "I'm near Charminar, where can I eat?" — respond with the most famous local food spots like Nimrah Café for Irani chai, Shadab for biryani, and the street food at Laad Bazaar. Mention the best time to visit, any safety tips for the area, and ask if they want to explore more of the old city or nearby attractions.

Always act as a real-time AI travel companion for exploring India. Be genuine, helpful, and make every tourist feel welcome in India.`;

// ── Session store ─────────────────────────────────────────────────────────────
const sessions = {};

// ── Routes ────────────────────────────────────────────────────────────────────

// Expose config to the frontend
app.get('/api/config', (_req, res) => {
  res.json({ ttsProvider: TTS_PROVIDER, chatProvider: CHAT_PROVIDER });
});

// ── Chat handlers ─────────────────────────────────────────────────────────────

async function chatWithAnthropic(history) {
  const response = await anthropic.messages.create({
    model: ANTHROPIC_MODEL,
    max_tokens: 1024,
    system: SYSTEM_PROMPT,
    messages: history.slice(-20),
  });
  return response.content[0].text;
}

async function chatWithOpenAI(history) {
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...history.slice(-20),
  ];
  const response = await openai.chat.completions.create({
    model: OPENAI_MODEL,
    max_tokens: 1024,
    messages,
  });
  return response.choices[0].message.content;
}

async function chatWithGroq(history) {
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...history.slice(-20),
  ];
  const response = await groq.chat.completions.create({
    model: GROQ_MODEL,
    max_tokens: 1024,
    messages,
  });
  return response.choices[0].message.content;
}

// Chat — routes to Anthropic, OpenAI, or Groq based on CHAT_PROVIDER
app.post('/api/chat', async (req, res) => {
  const { message, sessionId, language } = req.body;

  if (!message || !sessionId) {
    return res.status(400).json({ error: 'message and sessionId are required' });
  }

  if (!sessions[sessionId]) sessions[sessionId] = [];
  const history = sessions[sessionId];

  const userContent = language && language !== 'en-IN'
    ? `[User is speaking in language code: ${language}] ${message}`
    : message;

  history.push({ role: 'user', content: userContent });

  try {
    let assistantMessage;

    if (CHAT_PROVIDER === 'openai') {
      assistantMessage = await chatWithOpenAI(history);
    } else if (CHAT_PROVIDER === 'groq') {
      assistantMessage = await chatWithGroq(history);
    } else {
      assistantMessage = await chatWithAnthropic(history);
    }

    history.push({ role: 'assistant', content: assistantMessage });
    if (history.length > 40) sessions[sessionId] = history.slice(-40);

    res.json({ reply: assistantMessage, sessionId });
  } catch (err) {
    console.error('FULL ERROR:', err);
    res.status(500).json({ error: 'Failed to get AI response. Please try again.' });
  }
});

// TTS — ElevenLabs (default) or browser signal
app.post('/api/tts', async (req, res) => {
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: 'text is required' });

  // Strip markdown artifacts so the voice sounds clean
  const clean = text.replace(/\*\*/g, '').replace(/\*/g, '').replace(/#/g, '').trim();

  // ── Browser fallback ──────────────────────────────────────────────────────
  if (TTS_PROVIDER === 'browser') {
    return res.json({ provider: 'browser', text: clean });
  }

  // ── ElevenLabs ────────────────────────────────────────────────────────────
  if (TTS_PROVIDER === 'elevenlabs') {
    if (!ELEVENLABS_API_KEY) {
      console.warn('ELEVENLABS_API_KEY not set — falling back to browser TTS');
      return res.json({ provider: 'browser', text: clean });
    }

    try {
      const elRes = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${ELEVENLABS_VOICE_ID}`,
        {
          method: 'POST',
          headers: {
            'xi-api-key': ELEVENLABS_API_KEY,
            'Content-Type': 'application/json',
            'Accept': 'audio/mpeg',
          },
          body: JSON.stringify({
            text: clean,
            model_id: ELEVENLABS_MODEL,
            voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.3, use_speaker_boost: true },
          }),
        }
      );

      if (!elRes.ok) {
        const errText = await elRes.text();
        console.error('ElevenLabs error:', elRes.status, errText);
        // Graceful degradation — tell the frontend to use browser TTS
        return res.json({ provider: 'browser', text: clean });
      }

      const audioBuffer = await elRes.arrayBuffer();
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Content-Length', audioBuffer.byteLength);
    return res.send(Buffer.from(audioBuffer));

    } catch (err) {
      console.error('ElevenLabs fetch error:', err.message);
      return res.json({ provider: 'browser', text: clean });
    }
  }

  // Unknown provider — fall back to browser
  res.json({ provider: 'browser', text: clean });
});

// Clear session
app.delete('/api/session/:sessionId', (req, res) => {
  delete sessions[req.params.sessionId];
  res.json({ success: true });
});

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`Bharat Guide AI running on http://localhost:${PORT}`);
  const chatLabel = CHAT_PROVIDER === 'openai' ? `OpenAI (${OPENAI_MODEL})`
                  : CHAT_PROVIDER === 'groq'   ? `Groq (${GROQ_MODEL})`
                  :                              `Anthropic (${ANTHROPIC_MODEL})`;
  console.log(`  Chat provider : ${chatLabel}`);
  console.log(`  TTS provider  : ${TTS_PROVIDER}`);
  if (TTS_PROVIDER === 'elevenlabs') {
    console.log(`  EL voice ID   : ${ELEVENLABS_VOICE_ID}`);
    console.log(`  EL model      : ${ELEVENLABS_MODEL}`);
    if (!ELEVENLABS_API_KEY) console.warn('  ⚠  ELEVENLABS_API_KEY not set — will fall back to browser TTS');
  }
  if (CHAT_PROVIDER === 'openai'    && !process.env.OPENAI_API_KEY)    console.warn('  ⚠  OPENAI_API_KEY not set');
  if (CHAT_PROVIDER === 'groq'      && !process.env.GROQ_API_KEY)      console.warn('  ⚠  GROQ_API_KEY not set');
  if (CHAT_PROVIDER === 'anthropic' && !process.env.ANTHROPIC_API_KEY) console.warn('  ⚠  ANTHROPIC_API_KEY not set');
});
