/* ===== BHARAT GUIDE AI — Frontend ===== */

const API_BASE = window.location.origin;

// State
let sessionId    = crypto.randomUUID();
let currentLang  = 'en-IN';
let isListening  = false;
let isSpeaking   = false;
let recognition  = null;
let currentAudio = null;       // HTMLAudioElement (ElevenLabs)
let currentUtterance = null;   // SpeechSynthesisUtterance (browser fallback)
let ttsProvider  = 'elevenlabs'; // overwritten by /api/config on load

// DOM refs
const chatArea          = document.getElementById('chatArea');
const messagesContainer = document.getElementById('messagesContainer');
const welcomeCard       = document.getElementById('welcomeCard');
const textInput         = document.getElementById('textInput');
const sendBtn           = document.getElementById('sendBtn');
const micBtn            = document.getElementById('micBtn');
const clearBtn          = document.getElementById('clearBtn');
const statusText        = document.getElementById('statusText');
const statusDot         = document.querySelector('.status-dot');
const voiceHintText     = document.getElementById('voiceHintText');
const speakingOverlay   = document.getElementById('speakingOverlay');
const stopSpeakingBtn   = document.getElementById('stopSpeakingBtn');
const langBtns          = document.querySelectorAll('.lang-btn');

// ===== LOAD SERVER CONFIG =====
async function loadConfig() {
  try {
    const res = await fetch(`${API_BASE}/api/config`);
    const cfg = await res.json();
    ttsProvider = cfg.ttsProvider || 'elevenlabs';
  } catch (_) {
    ttsProvider = 'browser'; // safe fallback if server unreachable
  }
}

// ===== SPEECH RECOGNITION SETUP =====
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.lang = currentLang;

  recognition.onstart = () => {
    isListening = true;
    micBtn.classList.add('listening');
    setStatus('Listening…', '#FF8C38');
    voiceHintText.textContent = 'Listening… speak now';
    textInput.placeholder = 'Listening…';
  };

  recognition.onresult = (e) => {
    const transcript = Array.from(e.results).map(r => r[0].transcript).join('');
    textInput.value = transcript;
    if (e.results[e.results.length - 1].isFinal) {
      stopListening();
      if (transcript.trim()) sendMessage(transcript.trim());
    }
  };

  recognition.onerror = (e) => {
    stopListening();
    voiceHintText.textContent = e.error === 'no-speech'
      ? 'No speech detected. Try again.'
      : 'Mic error: ' + e.error;
  };

  recognition.onend = () => stopListening();
} else {
  micBtn.style.opacity = '0.4';
  micBtn.title = 'Speech recognition not supported in this browser';
  voiceHintText.textContent = 'Voice not supported — use Chrome or Edge';
}

function stopListening() {
  isListening = false;
  micBtn.classList.remove('listening');
  setStatus('Ready');
  textInput.placeholder = 'Ask me anything about travelling India…';
  voiceHintText.textContent = 'Tap the mic to speak';
  if (recognition) { try { recognition.stop(); } catch (_) {} }
}

// ===== LANGUAGE SELECTION =====
langBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    langBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentLang = btn.dataset.lang;
    if (recognition) recognition.lang = currentLang;
    voiceHintText.textContent = `Language set to ${btn.textContent}`;
    setTimeout(() => { voiceHintText.textContent = 'Tap the mic to speak'; }, 2000);
  });
});

// ===== MIC BUTTON =====
micBtn.addEventListener('click', () => {
  if (!recognition) return;
  if (isSpeaking) stopSpeaking();
  if (isListening) { stopListening(); return; }
  textInput.value = '';
  recognition.lang = currentLang;
  try { recognition.start(); } catch (_) { stopListening(); }
});

// ===== SEND =====
sendBtn.addEventListener('click', () => {
  const msg = textInput.value.trim();
  if (msg) { textInput.value = ''; sendMessage(msg); }
});

textInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    const msg = textInput.value.trim();
    if (msg) { textInput.value = ''; sendMessage(msg); }
  }
});

// ===== SUGGESTION CHIPS =====
document.querySelectorAll('.chip').forEach(chip => {
  chip.addEventListener('click', () => sendMessage(chip.dataset.msg));
});

// ===== CLEAR / NEW CONVERSATION =====
clearBtn.addEventListener('click', () => {
  fetch(`${API_BASE}/api/session/${sessionId}`, { method: 'DELETE' });
  sessionId = crypto.randomUUID();
  messagesContainer.innerHTML = '';
  welcomeCard.style.display = '';
  stopSpeaking();
  setStatus('Ready');
  voiceHintText.textContent = 'Tap the mic to speak';
});

// ===== STOP SPEAKING =====
stopSpeakingBtn.addEventListener('click', stopSpeaking);

// ===== CORE CHAT =====
async function sendMessage(text) {
  hideWelcome();
  appendMessage('user', text);
  setStatus('Thinking…', '#FFB347');
  sendBtn.disabled = true;

  const typingId = appendTyping();

  try {
    const res = await fetch(`${API_BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, sessionId, language: currentLang }),
    });

    removeTyping(typingId);

    if (!res.ok) {
      const err = await res.json();
      appendMessage('assistant', err.error || 'Something went wrong. Please try again.');
      setStatus('Error', '#ff4444');
      setTimeout(() => setStatus('Ready'), 3000);
      return;
    }

    const data = await res.json();
    appendMessage('assistant', data.reply);
    setStatus('Ready');
    await speak(data.reply);

  } catch (e) {
    removeTyping(typingId);
    appendMessage('assistant', 'Unable to connect. Please check your connection and try again.');
    setStatus('Offline', '#ff4444');
    setTimeout(() => setStatus('Ready'), 4000);
  } finally {
    sendBtn.disabled = false;
  }
}

// ===== RENDER MESSAGES =====
function appendMessage(role, text) {
  const wrap   = document.createElement('div');
  wrap.className = `message ${role}`;

  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.textContent = role === 'assistant' ? '🪔' : '🧳';

  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = text;

  const time = document.createElement('span');
  time.className = 'bubble-time';
  time.textContent = formatTime(new Date());
  bubble.appendChild(time);

  wrap.appendChild(avatar);
  wrap.appendChild(bubble);
  messagesContainer.appendChild(wrap);
  scrollToBottom();
  return wrap;
}

function appendTyping() {
  const id   = 'typing-' + Date.now();
  const wrap = document.createElement('div');
  wrap.className = 'message assistant';
  wrap.id = id;

  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.textContent = '🪔';

  const bubble = document.createElement('div');
  bubble.className = 'bubble typing-bubble';
  for (let i = 0; i < 3; i++) {
    const dot = document.createElement('div');
    dot.className = 'typing-dot';
    bubble.appendChild(dot);
  }

  wrap.appendChild(avatar);
  wrap.appendChild(bubble);
  messagesContainer.appendChild(wrap);
  scrollToBottom();
  return id;
}

function removeTyping(id) {
  const el = document.getElementById(id);
  if (el) el.remove();
}

// ===== SPEECH SYNTHESIS =====
async function speak(text) {
  stopSpeaking();

  try {
    const res = await fetch(`${API_BASE}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });

    if (!res.ok) throw new Error('TTS request failed');

    const contentType = res.headers.get('Content-Type') || '';

    if (contentType.includes('audio')) {
      // ── ElevenLabs path: server returned raw audio ──────────────────────
      const blob    = await res.blob();
      const url     = URL.createObjectURL(blob);
      currentAudio  = new Audio(url);

      currentAudio.onplay  = () => { isSpeaking = true;  speakingOverlay.classList.add('active'); };
      currentAudio.onended = () => { isSpeaking = false; speakingOverlay.classList.remove('active'); URL.revokeObjectURL(url); };
      currentAudio.onerror = () => { isSpeaking = false; speakingOverlay.classList.remove('active'); URL.revokeObjectURL(url); };

      await currentAudio.play();

    } else {
      // ── Browser fallback path: server returned JSON { provider, text } ──
      const data = await res.json();
      speakWithBrowser(data.text || text);
    }

  } catch (_) {
    // Network error or unsupported — fall back to browser silently
    speakWithBrowser(text);
  }
}

function speakWithBrowser(text) {
  if (!window.speechSynthesis) return;

  const clean = text.replace(/\*\*/g, '').replace(/\*/g, '').replace(/#/g, '').trim();
  currentUtterance = new SpeechSynthesisUtterance(clean);
  currentUtterance.lang   = currentLang;
  currentUtterance.rate   = 0.92;
  currentUtterance.pitch  = 1.05;
  currentUtterance.volume = 1;

  const voices    = speechSynthesis.getVoices();
  //const preferred = voices.find(v => v.lang.startsWith(currentLang.split('-')[0]) && v.name.toLowerCase().includes('india'))
    //|| voices.find(v => v.lang === currentLang)
    //|| voices.find(v => v.lang.startsWith('en') && v.name.toLowerCase().includes('india'))
    //|| voices.find(v => v.lang.startsWith('en'));
  //if (preferred) currentUtterance.voice = preferred;
  const langCode = currentLang.split('-')[0]; // e.g. 'te', 'hi', 'en'
  const preferred =
    voices.find(v => v.lang === currentLang) ||
    voices.find(v => v.lang.startsWith(langCode)) ||
    voices.find(v => v.lang.startsWith('en') && v.name.toLowerCase().includes('india')) ||
    voices.find(v => v.lang.startsWith('en'));
  if (preferred) currentUtterance.voice = preferred;


  currentUtterance.onstart = () => { isSpeaking = true;  speakingOverlay.classList.add('active'); };
  currentUtterance.onend   = () => { isSpeaking = false; speakingOverlay.classList.remove('active'); };
  currentUtterance.onerror = () => { isSpeaking = false; speakingOverlay.classList.remove('active'); };

  speechSynthesis.speak(currentUtterance);
}

function stopSpeaking() {
  // Stop ElevenLabs audio
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.src = '';
    currentAudio = null;
  }
  // Stop browser TTS
  if (window.speechSynthesis) speechSynthesis.cancel();
  isSpeaking = false;
  speakingOverlay.classList.remove('active');
}

// Pre-warm browser voices (needed on some browsers)
if (window.speechSynthesis) {
  speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices();
}

// ===== HELPERS =====
function hideWelcome() {
  if (welcomeCard.style.display !== 'none') welcomeCard.style.display = 'none';
}

function scrollToBottom() {
  setTimeout(() => { chatArea.scrollTop = chatArea.scrollHeight; }, 50);
}

function setStatus(text, color) {
  statusText.textContent    = text;
  statusDot.style.background  = color || '#1aab0a';
  statusDot.style.boxShadow   = `0 0 6px ${color || '#1aab0a'}`;
}

function formatTime(d) {
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// ===== INIT =====
window.addEventListener('load', () => {
  if (window.speechSynthesis) speechSynthesis.getVoices();
  loadConfig();
});
