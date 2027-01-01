// Live speech-to-text only. Voiry does not capture or store microphone audio.
import { session } from './services/voice-command-service.js';

export async function record(onText, onLevel, onStop, onCommand) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const words = session(), raw = [], start = Date.now();
  let live = true, sr, restartTimer, fatal = false, interim = '';
  const snapshot = () => ({ text: words.text.trim(), raw: raw.join(' '), duration: Date.now() - start });
  if (!SR) {
    onCommand('no-text:unsupported');
    return { supported:false, snapshot, run:c=>{words.run(c);onText(words.text);return words.text;}, async stop(){live=false;return snapshot();} };
  }
  try {
    sr = new SR();
    sr.continuous = true;
    sr.interimResults = true;
    sr.maxAlternatives = 1;
    sr.lang = 'en-US';
    sr.onstart = () => onCommand('speech-listening');
    sr.onresult = e => {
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
      if (e.error==='no-speech' || e.error==='aborted') return;
      fatal=true; onCommand('no-text:'+(e.error || 'recognition-error'));
    };
    sr.onend = () => {
      if (!live || fatal) return;
      clearTimeout(restartTimer);
      restartTimer=setTimeout(()=>{
        if (!live || fatal) return;
        try { sr.start(); }
        catch {
          restartTimer=setTimeout(()=>{
            if (live && !fatal) try { sr.start(); } catch { fatal=true; onCommand('no-text:start-failed'); }
          },700);
        }
      },250);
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
      live=false; clearTimeout(restartTimer);
      const ended = new Promise(resolve => {
        const previous = sr.onend;
        sr.onend = () => { previous?.(); resolve(); };
        setTimeout(resolve, 650);
      });
      try { sr.stop(); } catch {}
      await ended;
      return snapshot();
    }
  };
}
