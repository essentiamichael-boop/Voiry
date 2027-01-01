// Live speech-to-text only. Voiry never captures or stores microphone audio.
import { session } from './services/voice-command-service.js';

export async function record(onText, onLevel, onStop, onCommand) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const words = session(), raw = [], start = Date.now();
  const locales = ['en-NG', 'en-GB', 'en-US'];
  let localeIndex = 0, live = true, sr, restartTimer, fatal = false;
  let retryCount = 0, interim = '', ending = false;
  const snapshot = () => ({ text: words.text.trim(), raw: raw.join(' '), duration: Date.now() - start });
  if (!SR) {
    onCommand('no-text:unsupported');
    return { supported:false, snapshot, run:c=>{words.run(c);onText(words.text);return words.text;}, async stop(){live=false;return snapshot();} };
  }
  const startRecognition = () => {
    if (!live || fatal || ending) return;
    try {
      sr.lang = locales[localeIndex];
      sr.start();
    } catch {
      scheduleRestart();
    }
  };
  const scheduleRestart = () => {
    if (!live || fatal || restartTimer) return;
    const delay = Math.min(5000, 300 * (2 ** Math.min(retryCount, 4)));
    retryCount++;
    restartTimer = setTimeout(() => {
      restartTimer = null;
      startRecognition();
    }, delay);
  };
  try {
    sr = new SR();
    sr.continuous = true;
    sr.interimResults = true;
    sr.maxAlternatives = 1;
    sr.lang = locales[localeIndex];
    sr.onstart = () => onCommand('speech-listening');
    sr.onresult = e => {
      retryCount = 0;
      interim = '';
      for (let i=e.resultIndex;i<e.results.length;i++) {
        const result=e.results[i], phrase=result[0]?.transcript?.trim() || '';
        if (!phrase) continue;
        if (result.isFinal) {
          raw.push(phrase);
          const command=words.hear(phrase);
          if (command) onCommand(command);
        } else interim += (interim ? ' ' : '') + phrase;
      }
      onText([words.text,interim].filter(Boolean).join(' ').trim());
    };
    sr.onerror = e => {
      if (!live || e.error==='no-speech' || e.error==='aborted') return;
      if (e.error==='language-not-supported' && localeIndex < locales.length - 1) {
        localeIndex++;
        retryCount = 0;
        return;
      }
      if (['not-allowed','service-not-allowed','audio-capture'].includes(e.error)) {
        fatal=true;
        onCommand('no-text:'+(e.error || 'recognition-error'));
        return;
      }
      if (e.error==='network') {
        retryCount++;
        if (retryCount >= 5) {
          fatal=true;
          onCommand('no-text:network');
        }
      } else {
        fatal=true;
        onCommand('no-text:'+(e.error || 'recognition-error'));
      }
    };
    sr.onend = () => {
      if (!live || fatal || ending) return;
      scheduleRestart();
    };
    sr.start();
  } catch {
    fatal=true; onCommand('no-text:start-failed');
  }
  return {
    supported:true,
    snapshot,
    run:c=>{words.run(c);onText(words.text);return words.text;},
    async stop() {
      live=false; ending=true; clearTimeout(restartTimer);
      const ended = new Promise(resolve => {
        const previous = sr.onend;
        sr.onend = () => { previous?.(); resolve(); };
        setTimeout(resolve, 900);
      });
      try { sr.stop(); } catch {}
      await ended;
      return snapshot();
    }
  };
}
