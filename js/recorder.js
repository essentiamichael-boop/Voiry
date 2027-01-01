// Live speech-to-text only. Voiry never captures or stores microphone audio.
import { session, answerOf } from './services/voice-command-service.js';

export async function record(onText, onLevel, onStop, onCommand) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const words = session(), start = Date.now();
  const locales = ['en-NG', 'en-GB', 'en-US'];
  let localeIndex = 0, live = true, sr, restartTimer, fatal = false;
  let netErrors = 0, interim = '', ending = false, confirmationMode = false, answered = false;
  // Android Chrome repeats words in continuous mode, so it listens one phrase at a time there.
  const android = /android/i.test(navigator.userAgent);
  // Words still "in progress" must never be lost when the browser ends a listening turn.
  const handlePhrase = value => {
    if (confirmationMode) {
      const answer = answerOf(value);
      if (!answer) return;
      // Drop the rest of this utterance so the spoken answer is never typed into the note.
      answered = true; interim = '';
      try { sr.abort(); } catch {}
      onCommand('confirmation-' + answer);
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
    sr.onstart = () => { answered = false; onCommand(confirmationMode ? 'confirmation-listening' : 'speech-listening'); };
    sr.onresult = e => {
      if (answered) return;
      netErrors = 0;
      interim = '';
      onLevel(1);
      // Answer as soon as "yes" or "no" is heard, without waiting for the browser to finalise it.
      if (confirmationMode) {
        interim = [...e.results].slice(e.resultIndex).map(x => x[0]?.transcript?.trim()).filter(Boolean).join(' ');
        if (answerOf(interim)) commit();
        else if (e.results[e.results.length - 1].isFinal) interim = '';
        return;
      }
      for (let i=e.resultIndex;i<e.results.length;i++) {
        const result=e.results[i], phrase=result[0]?.transcript?.trim() || '';
        if (!phrase) continue;
        if (result.isFinal) {
          handlePhrase(phrase);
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

// Hands-free yes / no for confirmation boxes outside a recording. Returns a function that stops listening.
export function listenForAnswer(onAnswer) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return null;
  let live = true, sr, timer, failures = 0;
  const stop = () => { live = false; clearTimeout(timer); try { sr?.abort(); } catch {} };
  const start = () => { if (live) try { sr.start(); } catch {} };
  try {
    sr = new SR();
    sr.lang = 'en-NG'; sr.continuous = false; sr.interimResults = true;
    sr.onresult = e => {
      if (!live) return;
      failures = 0;
      const answer = answerOf([...e.results].slice(e.resultIndex).map(x => x[0]?.transcript?.trim()).filter(Boolean).join(' '));
      if (answer) { stop(); onAnswer(answer === 'yes'); }
    };
    sr.onerror = e => {
      if (e.error === 'language-not-supported') sr.lang = 'en-US';
      else if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(e.error)) live = false;
      else if (e.error === 'network' && ++failures >= 5) live = false;
    };
    sr.onend = () => { if (live) timer = setTimeout(start, 80); };
    start();
  } catch { return null; }
  return stop;
}
