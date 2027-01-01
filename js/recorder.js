// Live speech-to-text only. Voiry never captures or stores microphone audio.
import { session, answerOf, isPunctuationCommand } from './services/voice-command-service.js';

// Android Chrome, left listening continuously, sends each new guess as another "final" result:
// "I", "I went", "I went home". Keep only the latest version of each phrase.
const bare = t => t.toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, '').split(/\s+/).filter(Boolean);
function fold(results, written) {
  const kept = [];
  let count = 0; // words before the newest kept phrase
  for (const result of results) {
    const text = result[0]?.transcript?.trim() || '';
    if (!text) continue;
    const now = bare(text), last = kept.length ? bare(kept[kept.length - 1]) : null;
    if (last) {
      const same = last.filter((w, i) => now[i] === w).length;
      const grows = same === last.length;
      // A phrase already written into the note is only replaced by a longer or confirmed copy of itself.
      const sealed = count + last.length <= written;
      const confirmed = result.isFinal && result[0].confidence > 0;
      const revises = now[0] === last[0] && same * 2 >= last.length && (!sealed || confirmed);
      if (grows || revises) { kept[kept.length - 1] = text; continue; }
      if (!sealed && now.every((w, i) => last[i] === w)) continue;
      count += last.length;
    }
    kept.push(text);
  }
  return kept.join(' ').split(/\s+/).filter(Boolean);
}

export async function record(onText, onLevel, onStop, onCommand) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const words = session(), start = Date.now();
  const locales = ['en-NG', 'en-GB', 'en-US'];
  let localeIndex = 0, live = true, sr, restartTimer, fatal = false;
  let netErrors = 0, interim = '', ending = false, confirmationMode = false, answered = false;
  let spokeAt = 0, finishedAt = 0, heardAt = 0;
  let heard = 0, written = 0, settleTimer;
  // Android stays listening too, so no words fall into the gap between restarts; repeats are folded away.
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
    // The length of the pause before this phrase helps choose between a comma and a full stop.
    const gap = finishedAt && spokeAt ? spokeAt - finishedAt : Infinity;
    finishedAt = heardAt || Date.now(); spokeAt = 0;
    const command = words.hear(value, { gap });
    onText(words.text);
    if (command) onCommand(command);
  };
  const commit = () => {
    clearTimeout(settleTimer);
    if (!interim) return;
    written = heard;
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
    }, netErrors ? Math.min(4000, 500 * netErrors) : 0);
  };
  try {
    sr = new SR();
    sr.continuous = true;
    sr.interimResults = true;
    sr.maxAlternatives = 3;
    sr.lang = locales[localeIndex];
    sr.onstart = () => { answered = false; heard = written = 0; onCommand(confirmationMode ? 'confirmation-listening' : 'speech-listening'); };
    sr.onresult = e => {
      if (answered) return;
      netErrors = 0;
      interim = '';
      onLevel(1);
      heardAt = Date.now();
      spokeAt ||= heardAt;
      if (android) {
        const all = fold(e.results, written), last = e.results[e.results.length - 1];
        heard = all.length;
        interim = all.slice(written).join(' ');
        clearTimeout(settleTimer);
        // Write the phrase once it is confirmed, an answer is clear, or you stop for a moment.
        if ((last.isFinal && last[0].confidence > 0) || (confirmationMode && answerOf(interim))) commit();
        else settleTimer = setTimeout(commit, 900);
        if (!confirmationMode) onText([words.text, interim].filter(Boolean).join(' ').trim());
        return;
      }
      // Answer as soon as "yes" or "no" is heard, without waiting for the browser to finalise it.
      if (confirmationMode) {
        interim = [...e.results].slice(e.resultIndex).map(x => x[0]?.transcript?.trim()).filter(Boolean).join(' ');
        if (answerOf(interim)) commit();
        else if (e.results[e.results.length - 1].isFinal) interim = '';
        return;
      }
      // Every unfinished part stays on screen; finished parts are written once.
      for (let i=0;i<e.results.length;i++) {
        const result=e.results[i], heard=result[0]?.transcript?.trim() || '';
        if (!heard) continue;
        if (!result.isFinal) interim += (interim ? ' ' : '') + heard;
        else if (i >= e.resultIndex) {
          // If a second guess is clearly "remove full stop" and the like, take it.
          const command = Array.from(result, a => a.transcript.trim()).find(isPunctuationCommand);
          handlePhrase(command || heard);
        }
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
