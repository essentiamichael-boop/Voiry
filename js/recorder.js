// Audio capture plus live transcription. Audio keeps going if transcription fails.
import { session } from './services/voice-command-service.js';
export async function record(onText, onLevel, onStop, onCommand) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const release = () => stream.getTracks().forEach(t => t.stop());
  let rec, ctx, an;
  try {
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t));
    rec = new MediaRecorder(stream, type ? { mimeType: type } : {});
    ctx = new AudioContext(); an = ctx.createAnalyser(); ctx.createMediaStreamSource(stream).connect(an);
    rec.start(1000);
  } catch (e) { release(); ctx?.close(); throw e; }
  const chunks = [], raw = [], words = session(), buf = new Uint8Array(an.fftSize), start = Date.now();
  let live = true, sr, frame;
  const tick = () => { an.getByteTimeDomainData(buf); onLevel(Math.min(1, Math.max(...buf.map(v => Math.abs(v - 128))) / 50)); frame = requestAnimationFrame(tick); };
  const snapshot = () => ({ text: words.text.trim(), raw: raw.join(' '), audio: new Blob(chunks, { type: rec.mimeType }), duration: Date.now() - start });
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const stopped = new Promise(ok => rec.onstop = ok);
  rec.onerror = stream.getTracks()[0].onended = () => live && onStop();
  tick();
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let supported = !!SR;
  if (SR) try {
    sr = new SR(); sr.continuous = true; sr.interimResults = true; sr.lang = navigator.language;
    let fatal = false;
    sr.onresult = e => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (!r.isFinal) { interim += r[0].transcript; continue; }
        raw.push(r[0].transcript.trim());
        const command = words.hear(r[0].transcript);
        if (command) onCommand(command);
      }
      onText((words.text + ' ' + interim).trim());
    };
    sr.onerror = e => { fatal = !['no-speech', 'aborted'].includes(e.error); if (fatal) onCommand('no-text'); };
    sr.onend = () => live && !fatal && sr.start(); // pauses never end the session
    sr.start();
  } catch { supported = false; }
  return { supported, snapshot, run: c => (words.run(c), onText(words.text), words.text), async stop() {
    live = false; sr?.stop(); cancelAnimationFrame(frame);
    await new Promise(ok => setTimeout(ok, 600));
    if (rec.state !== 'inactive') { rec.stop(); await stopped; }
    release(); if (ctx.state !== 'closed') ctx.close();
    return snapshot();
  } };
}
