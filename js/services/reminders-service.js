// Local extraction. A backend extractor can replace detect() without touching screens.
const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const lagosParts = value => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(value instanceof Date ? value : new Date(value));
  return Object.fromEntries(parts.map(p => [p.type, p.value]));
};
const lagosDate = value => { const p = lagosParts(value); return p.year + '-' + p.month + '-' + p.day; };
const lagosTime = value => { const p = lagosParts(value); return p.hour + ':' + p.minute; };
const nums = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, fifteen: 15, twenty: 20, thirty: 30 };
const lead = /(^|[.!?,\n]\s*|\b(?:and|also|please|can you|voiry)\s+)remind me to /gi;
export function detect(text, at = Date.now()) {
  const starts = [...text.matchAll(lead)];
  return starts.map((m, i) => {
    let task = text.slice(m.index + m[0].length, starts[i + 1]?.index).split(/[!?\n]|\.(?!m\b)(?=\s|$)/i)[0];
    const phrase = 'Remind me to ' + task.trim();
    let d = null, time = '', x;
    const take = re => { const f = task.match(re); if (f) task = task.replace(f[0], ''); return f; };
    if ((x = take(/\bin (\d+|an?|one|two|three|four|five|six|ten|fifteen|twenty|thirty) (minute|hour|day)s?\b/i))) {
      const n = nums[x[1].toLowerCase()] || +x[1], unit = x[2].toLowerCase();
      d = new Date(at + n * { minute: 6e4, hour: 36e5, day: 864e5 }[unit]);
      if (unit !== 'day') time = d.toTimeString().slice(0, 5);
    } else if ((x = take(/\b(today|tonight|tomorrow)\b/i))) {
      d = new Date(lagosDate(at) + 'T12:00:00Z'); if (/tomorrow/i.test(x[1])) d.setUTCDate(d.getUTCDate() + 1);
    } else if ((x = take(/\b(?:on )?(next|this) (sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i))) {
      d = new Date(lagosDate(at) + 'T12:00:00Z'); let n = (days.indexOf(x[2].toLowerCase()) - d.getUTCDay() + 7) % 7;
      if (!n && x[1].toLowerCase() === 'next') n = 7; d.setUTCDate(d.getUTCDate() + n);
    }
    if ((x = take(/\bat (\d{1,2})(?::(\d\d))?\s*(a\.?m\b\.?|p\.?m\b\.?)/i)) && +x[1] >= 1 && +x[1] <= 12)
      time = String(+x[1] % 12 + (/^p/i.test(x[3]) ? 12 : 0)).padStart(2, '0') + ':' + (x[2] || '00');
    return { id: crypto.randomUUID(), phrase, task: task.replace(/\s+/g, ' ').replace(/(\s*\band)?[\s,.]*$/i, '').trim(),
      date: d ? lagosDate(d) : '', time: time || (d && /\\bin (\\d+|an?|one|two|three|four|five|six|ten|fifteen|twenty|thirty) (minute|hour)s?\\b/i.test(phrase) ? lagosTime(d) : ''), timezone: 'Africa/Lagos' };
  });
}
// Never report success until Remind confirms receipt and returns an ID.
export const status = r => r.cancelled ? 'Cancelled' : !(r.task && r.date && r.time) ? 'Needs clarification'
  : r.receiptId ? 'Sent' : ({ sending: 'Sending', pending: 'Pending retry: Remind is not connected', failed: 'Failed. Try again' })[r.state] || 'Ready to send';
// Backend adapter: set to async payload => ({ receiptId }). Null means not connected.
let transport = null;
export const connect = fn => transport = fn;
export async function send(r) {
  if (r.cancelled || r.receiptId || !(r.task && r.date && r.time)) return;
  if (!transport) return r.state = 'pending';
  r.state = 'sending';
  try { const { receiptId } = await transport({ idempotencyKey: r.id, task: r.task, date: r.date, time: r.time, timezone: r.timezone });
    r.receiptId = receiptId; r.state = receiptId ? 'sent' : 'failed'; } catch { r.state = 'failed'; }
}
