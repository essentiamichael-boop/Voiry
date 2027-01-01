// Audio capture plus resilient live speech transcription.
import { session } from './services/voice-command-service.js';

export async function record(onText, onLevel, onStop, onCommand) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const release = () => stream.getTracks().forEach(t => t.stop());
  let rec, ctx, an;
  try {
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t));
    rec = new MediaRecorder(stream, type ? { mimeType: type } : {});
    ctx = new AudioContext();
    an = ctx.createAnalyser();
    ctx.createMediaStreamSource(stream).connect(an);
    rec.start(1000);
  } catch (e) {
    release();
    if (ctx && ctx.state !== 'closed') await ctx.close();
    throw e;
  }

  const chunks = [], raw = [], words = session(), buf = new Uint8Array(an.fftSize), start = Date.now();
  let live = true, sr, frame, restartTimer, fatal = false, interim = '', started = false;
  const tick = () => {
    if (!live) return;
    an.getByteTimeDomainData(buf);
    onLevel(Math.min(1, Math.max(...buf.map(v => Math.abs(v - 128))) / 50));
    frame = requestAnimationFrame(tick);
  };
  const snapshot = () => ({
    text: words.text.trim(),
    raw: raw.join(' '),
    audio: new Blob(chunks, { type: rec.mimeType || 'audio/webm' }),
    duration: Date.now() - start
  });
  rec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
  const stopped = new Promise(ok => { rec.onstop = ok; });
  rec.onerror = () => { if (live) onStop(); };
  stream.getTracks()[0].onended = () => { if (live) onStop(); };
  tick();

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const supported = !!SR;
  if (SR) {
    try {
      sr = new SR();
      sr.continuous = true;
      sr.interimResults = true;
      sr.maxAlternatives = 1;
      // Chrome's Android speech service may reject regional device tags such as en-NG.
      // Use a widely supported English locale for the first reliable pass.
      sr.lang = 'en-US';

      sr.onstart = () => { started = true; onCommand('speech-listening'); };

      sr.onresult = e => {
        interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const result = e.results[i];
          const phrase = result[0]?.transcript?.trim() || '';
          if (!phrase) continue;
          if (result.isFinal) {
            raw.push(phrase);
            const command = words.hear(phrase);
            if (command) onCommand(command);
          } else {
            interim += (interim ? ' ' : '') + phrase;
          }
        }
        // Always paint both committed words and the current unfinished phrase.
        onText([words.text, interim].filter(Boolean).join(' ').trim());
      };

      sr.onerror = e => {
        // A network failure means Chrome's speech service is unreachable. Do not
        // silently loop forever while the microphone indicator suggests dictation works.
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        fatal = true;
        onCommand('no-text:' + (e.error || 'recognition-error'));
      };

      sr.onend = () => {
        if (!live || fatal) return;
        clearTimeout(restartTimer);
        restartTimer = setTimeout(() => {
          if (!live || fatal) return;
          try { sr.start(); }
          catch {
            // A browser may still be winding down. Retry once its state settles.
            restartTimer = setTimeout(() => {
              if (live && !fatal) {
                try { sr.start(); } catch { fatal = true; onCommand('no-text: start-failed'); }
              }
            }, 700);
          }
        }, 250);
      };

      sr.start();
    } catch {
      fatal = true;
      onCommand('no-text:start-failed');
    }
  } else {
    onCommand('no-text:unsupported');
  }

  return {
    supported,
    snapshot,
    run: c => { words.run(c); onText(words.text); return words.text; },
    async stop() {
      live = false;
      clearTimeout(restartTimer);
      try { sr?.stop(); } catch {}
      cancelAnimationFrame(frame);
      await new Promise(ok => setTimeout(ok, 350));
      if (rec.state !== 'inactive') {
        rec.stop();
        await stopped;
      }
      release();
      if (ctx.state !== 'closed') await ctx.close();
      return snapshot();
    }
  };
}
