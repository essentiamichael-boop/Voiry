// Local extraction. Remind receives only explicit, date-and-time-complete requests.
const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const nums = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, fifteen: 15, twenty: 20, thirty: 30 };
const partsInLagos = value => Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
}).formatToParts(value instanceof Date ? value : new Date(value)).map(p => [p.type, p.value]));
const dateInLagos = value => { const p = partsInLagos(value); return p.year + '-' + p.month + '-' + p.day; };
const timeInLagos = value => { const p = partsInLagos(value); return p.hour + ':' + p.minute; };
const lead = /(^|[.!?,\n]\s*|\b(?:and|also|please|can you|voiry)\s+)remind me to /gi;

export function detect(text, at = Date.now()) {
  const starts = [...text.matchAll(lead)];
  return starts.map((m, i) => {
    let task = text.slice(m.index + m[0].length, starts[i + 1]?.index).split(/[!?\n]|(?<![apm])\.(?=\s|$)/i)[0];
    const phrase = 'Remind me to ' + task.trim();
    let date = '', time = '', x;
    const take = re => { const found = task.match(re); if (found) task = task.replace(found[0], ' '); return found; };

    if ((x = take(/\bin (\d+|an?|one|two|three|four|five|six|ten|fifteen|twenty|thirty) (minute|hour|day)s?\b/i))) {
      const n = nums[x[1].toLowerCase()] || Number(x[1]);
      const unit = x[2].toLowerCase();
      const target = new Date(at + n * { minute: 60000, hour: 3600000, day: 86400000 }[unit]);
      date = dateInLagos(target);
      if (unit !== 'day') time = timeInLagos(target);
    } else if ((x = take(/\b(today|tonight|tomorrow)\b/i))) {
      const target = new Date(dateInLagos(at) + 'T12:00:00Z');
      if (/tomorrow/i.test(x[1])) target.setUTCDate(target.getUTCDate() + 1);
      date = dateInLagos(target);
    } else if ((x = take(/\b(?:on )?(next week|next|this) (sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i))) {
      const target = new Date(dateInLagos(at) + 'T12:00:00Z');
      const weekday = days.indexOf(x[2].toLowerCase());
      let offset = (weekday - target.getUTCDay() + 7) % 7;
      if (x[1].toLowerCase() === 'next week') offset = 7 - ((target.getUTCDay() + 6) % 7) + ((weekday + 6) % 7);
      else if (!offset && x[1].toLowerCase() === 'next') offset = 7;
      target.setUTCDate(target.getUTCDate() + offset);
      date = dateInLagos(target);
    }

    if ((x = take(/\b(?:at|by)\s*(\d{1,2})(?::(\d\d))?\s*(a\.?m\b\.?|p\.?m\b\.?)/i)) && +x[1] >= 1 && +x[1] <= 12) {
      time = String(+x[1] % 12 + (/^p/i.test(x[3]) ? 12 : 0)).padStart(2, '0') + ':' + (x[2] || '00');
    } else if ((x = take(/\b(?:at|by)\s*(\d{1,2})(?::(\d\d))?\s+in the (morning|afternoon|evening)\b/i)) && +x[1] >= 1 && +x[1] <= 12) {
      const hour = +x[1] % 12;
      time = String(hour + (x[3].toLowerCase() === 'morning' ? 0 : 12)).padStart(2, '0') + ':' + (x[2] || '00');
    }

    return {
      id: crypto.randomUUID(),
      phrase,
      task: task.replace(/\s+/g, ' ').replace(/(\s*\band)?[\s,.]*$/i, '').trim(),
      date, time, timezone: 'Africa/Lagos'
    };
  });
}

// Never report success until Remind confirms receipt and returns an ID.
export const status = r => r.cancelled ? 'Cancelled' : !(r.task && r.date && r.time) ? 'Needs clarification'
  : r.receiptId ? 'Sent' : ({ sending: 'Sending', pending: 'Pending retry when connected', failed: 'Failed. Try again' })[r.state] || 'Ready to send';

let transport = null;
export const connect = fn => transport = fn;
export async function send(r) {
  if (r.cancelled || r.receiptId || !(r.task && r.date && r.time)) return r;
  if (!transport || (typeof navigator !== 'undefined' && navigator.onLine === false)) { r.state = 'pending'; return r; }
  r.state = 'sending';
  try {
    const { receiptId } = await transport({ idempotencyKey: r.id, task: r.task, date: r.date, time: r.time, timezone: r.timezone });
    r.receiptId = receiptId;
    r.state = receiptId ? 'sent' : 'failed';
  } catch { r.state = 'failed'; }
  return r;
}
