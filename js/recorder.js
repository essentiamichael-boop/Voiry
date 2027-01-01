// Live speech-to-text only. Voiry never captures or stores microphone audio.
import { session } from './services/voice-command-service.js';

export async function record(onText, onLevel, onStop, onCommand) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const words = session(), start = Date.now();
  const locales = ['en-NG', 'en-GB', 'en-US'];
  let localeIndex = 0, live = true, sr, restartTimer, fatal = false;
  let netErrors = 0, interim = '', ending = false, confirmationMode = false;
  // Android Chrome repeats words in continuous mode, so it listens one phrase at a time there.
  const android = /android/i.test(navigator.userAgent);
  // Words still "in progress" must never be lost when the browser ends a listening turn.
  const handlePhrase = value => {
    const spoken = value.trim().toLowerCase()
      .replace(/[“”"]/g, '')
      .replace(/[.!?,]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (confirmationMode) {
      if (/^(yes|yeah|yep|yup|confirm|confirmed|do it|okay|ok|that's right|that is right|correct|yes please)$/.test(spoken)) onCommand('confirmation-yes');
      else if (/^(no|nope|cancel|keep it|leave it|no thanks|no thank you|that's wrong|that is wrong)$/.test(spoken)) onCommand('confirmation-no');
      return;
    }
    const command = words.hear(value);
    onText(words.text);
    if (command) onCommand(command);
  };
  const commit = () => {
    if (!interim) return;
    const value = interim; interim = '';
    handlePhrase(value);
  };
  const snapshot = () => ({ text: words.text.trim(), duration: Date.now() - start });
  if (!SR) {
    onCommand('no-text:unsupported');
    return { supported:false, snapshot, run:c=>{words.run(c);onText(words.text);return words.text;}, editResult:c=>{const result=words.editResult(c);onText(words.text);return result;}, setConfirmationMode:v=>{confirmationMode=!!v;}, async stop(){live=false;return snapshot();} };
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
  // Restart at once after a pause; only slow down when the speech service cannot be reached.
  const scheduleRestart = () => {
    if (!live || fatal || restartTimer) return;
    restartTimer = setTimeout(() => {
      restartTimer = null;
      startRecognition();
    }, netErrors ? Math.min(4000, 500 * netErrors) : 80);
  };
  try {
    sr = new SR();
    sr.continuous = !android;
    sr.interimResults = true;
    sr.maxAlternatives = 1;
    sr.lang = locales[localeIndex];
    sr.onstart = () => onCommand('speech-listening');
    sr.onresult = e => {
      netErrors = 0;
      interim = '';
      onLevel(1);
      for (let i=e.resultIndex;i<e.results.length;i++) {
        const result=e.results[i], phrase=result[0]?.transcript?.trim() || '';
        if (!phrase) continue;
        if (result.isFinal) {
          if (confirmationMode) handlePhrase(phrase);
          else { const command=words.hear(phrase); if (command) onCommand(command); }
        } else interim += (interim ? ' ' : '') + phrase;
      }
      if (!confirmationMode) onText([words.text,interim].filter(Boolean).join(' ').trim());
    };
    sr.onerror = e => {
      if (!live || e.error==='no-speech' || e.error==='aborted') return;
      if (e.error==='language-not-supported' && localeIndex < locales.length - 1) {
        localeIndex++;
        return;
      }
      if (['not-allowed','service-not-allowed','audio-capture'].includes(e.error)) {
        fatal=true;
        onCommand('no-text:'+(e.error || 'recognition-error'));
        return;
      }
      if (e.error==='network') {
        netErrors++;
        if (netErrors >= 5) {
          fatal=true;
          onCommand('no-text:network');
        }
      } else {
        fatal=true;
        onCommand('no-text:'+(e.error || 'recognition-error'));
      }
    };
    sr.onend = () => {
      commit();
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
    editResult:c=>{const result=words.editResult(c);onText(words.text);return result;},
    setConfirmationMode:v=>{confirmationMode=!!v; interim=''; if (confirmationMode) onCommand('confirmation-listening'); },
    async stop() {
      live=false; ending=true; clearTimeout(restartTimer);
      const ended = new Promise(resolve => {
        const previous = sr.onend;
        sr.onend = () => { previous?.(); resolve(); };
        setTimeout(resolve, 900);
      });
      try { sr.stop(); } catch {}
      await ended;
      commit();
      return snapshot();
    }
  };
}
