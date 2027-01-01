const APPWRITE_ENDPOINT = 'https://fra.cloud.appwrite.io/v1';
const APPWRITE_PROJECT = '6b32d0b600369c7329a9';
const REMIND_API = 'https://remind-notifier.essentiamichael.workers.dev';
const LINKED_KEY = 'voiry-remind-linked-v1';
let account = null, ready = false;

function getAccount() {
  if (!window.Appwrite) throw new Error('The secure account service could not load. Check your connection and reload Voiry.');
  if (!account) {
    const client = new window.Appwrite.Client().setEndpoint(APPWRITE_ENDPOINT).setProject(APPWRITE_PROJECT);
    account = new window.Appwrite.Account(client);
  }
  return account;
}
async function ensureIdentity() {
  const current = getAccount();
  try { return await current.get(); }
  catch (error) {
    if (error?.code !== 401 && error?.type !== 'user_unauthorized') throw error;
    await current.createAnonymousSession();
    return current.get();
  }
}
async function request(path, options = {}) {
  const token = await getAccount().createJWT({ duration: 3600 });
  if (!token?.jwt) throw new Error('Voiry could not create a secure Remind connection.');
  const response = await fetch(REMIND_API + path, {
    ...options,
    headers: { ...(options.headers || {}), Authorization: 'Bearer ' + token.jwt, 'Content-Type': 'application/json' },
    cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Remind could not complete the request (' + response.status + ').');
  return data;
}
export async function initialiseRemind() {
  try {
    // Remind and Voiry share the same GitHub Pages origin and Appwrite project.
    // When Remind has already signed in on this browser, its Appwrite session is reusable here.
    await getAccount().get();
    localStorage.setItem(LINKED_KEY, '1');
    ready = true;
    return true;
  } catch (error) {
    if (error?.code === 401 || error?.type === 'user_unauthorized') {
      ready = false;
      localStorage.removeItem(LINKED_KEY);
      return false;
    }
    // Keep a previously verified pairing through temporary network failures.
    ready = localStorage.getItem(LINKED_KEY) === '1';
    return ready;
  }
}
export function isRemindConnected() { return ready; }
export async function connectRemind(code) {
  const value = String(code || '').trim();
  try {
    // Prefer the already-authenticated Remind session; no code or extra identity is needed.
    await getAccount().get();
    localStorage.setItem(LINKED_KEY, '1');
    ready = true;
    return true;
  } catch (error) {
    if (error?.code !== 401 && error?.type !== 'user_unauthorized') throw error;
  }
  if (!/^[A-Za-z0-9_-]{12}$/.test(value)) {
    throw new Error('Open Remind in this browser first, or enter a 12-character linking code generated in Remind on another device.');
  }
  await ensureIdentity();
  await request('/api/device-link/redeem', { method: 'POST', body: JSON.stringify({ code: value }) });
  localStorage.setItem(LINKED_KEY, '1');
  ready = true;
  return true;
}
function lagosIso(date, time) {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  if (!year || !month || !day || !Number.isInteger(hour) || !Number.isInteger(minute) || hour > 23 || minute > 59) {
    throw new Error('The reminder needs a valid date and time.');
  }
  return new Date(Date.UTC(year, month - 1, day, hour - 1, minute, 0)).toISOString();
}
export async function sendReminder(reminder) {
  if (!ready) throw new Error('Connect Voiry to Remind first.');
  const payload = {
    id: reminder.idempotencyKey,
    title: String(reminder.task || '').trim().slice(0, 150),
    description: 'Created from Voiry voice diary.',
    scheduled_at: lagosIso(reminder.date, reminder.time),
    timezone: 'Africa/Lagos',
    status: 'pending',
    source: 'manual',
    recurrence_rule: 'none'
  };
  if (!payload.title) throw new Error('The reminder title is empty.');
  const result = await request('/api/reminders', { method: 'POST', body: JSON.stringify(payload) });
  if (!result?.ok || !result.id) throw new Error('Remind did not confirm that the reminder was saved.');
  return { receiptId: result.id };
}
