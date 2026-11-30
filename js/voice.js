// voice.js — speech in (Web Speech API) and speech out (speechSynthesis).
//
// Two modes:
//   push-to-talk  one phrase, then stops
//   cooking mode  keeps listening; Chrome ends sessions on silence, so we restart them
//
// Important detail: while the app is SPEAKING a confirmation, recognition is paused.
// Otherwise the mic hears "200 grams chicken breast, 240 calories" and logs it again.
//
// Needs a secure origin (https:// or http://localhost). On Android Chrome, audio is
// sent to Google's speech service for recognition.

const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
export const voiceSupported = !!SR;
let speaking = false;

export class Voice {
  constructor({ onFinal, onInterim, onState, lang = 'en-US' }) {
    this.cb = { onFinal, onInterim, onState };
    this.lang = lang;
    this.mode = null;   // null | 'ptt' | 'cooking'
    this.rec = null;
    this.paused = false;
  }

  _make(continuous) {
    const r = new SR();
    r.lang = this.lang;
    r.continuous = continuous;
    r.interimResults = true;
    r.onresult = e => {
      if (speaking) return;
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const txt = res[0].transcript.trim();
        if (res.isFinal) { if (txt) this.cb.onFinal(txt, this.mode); }
        else interim += txt + ' ';
      }
      this.cb.onInterim?.(interim.trim());
    };
    r.onerror = e => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') this.mode = null;
      this.cb.onState?.('error', e.error);
    };
    r.onend = () => {
      if (this.rec !== r) return;                       // an old session ending; ignore
      if (this.mode === 'cooking' && !this.paused) {
        setTimeout(() => { if (this.rec === r && this.mode === 'cooking') try { r.start(); } catch {} }, 250);
      } else if (this.mode === 'ptt') {
        this.mode = null; this.rec = null;
        this.cb.onState?.('idle');
      }
    };
    return r;
  }

  pushToTalk() {
    if (this.mode) return this.stop();
    this.mode = 'ptt';
    this.rec = this._make(false);
    this.rec.start();
    this.cb.onState?.('listening');
  }

  startCooking() {
    this.stop();
    this.mode = 'cooking';
    this.paused = false;
    this.rec = this._make(true);
    this.rec.start();
    this.cb.onState?.('cooking');
  }

  stop() {
    const r = this.rec;
    this.mode = null;
    this.rec = null;
    try { r?.abort(); } catch {}
    this.cb.onState?.('idle');
  }

  pause() {
    this.paused = true;
    if (this.mode === 'cooking') { const r = this.rec; this.rec = null; try { r?.abort(); } catch {} }
  }

  resume() {
    this.paused = false;
    if (this.mode === 'cooking' && !this.rec) {
      this.rec = this._make(true);
      try { this.rec.start(); } catch {}
    }
  }
}

/** Speak text, pausing the listener so it doesn't hear itself. */
export function speak(text, voice) {
  if (!('speechSynthesis' in globalThis)) return Promise.resolve();
  return new Promise(resolve => {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = 1.05;
    speaking = true;
    voice?.pause();
    const done = () => {
      speaking = false;
      setTimeout(() => voice?.resume(), 300);
      resolve();
    };
    u.onend = done;
    u.onerror = done;
    speechSynthesis.speak(u);
  });
}
