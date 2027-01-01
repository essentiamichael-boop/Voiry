import test from 'node:test';
import assert from 'node:assert/strict';
import { detect, status } from '../../js/services/reminders-service.js';

const now = Date.parse('2027-01-01T08:00:00.000Z'); // 09:00 in Africa/Lagos

test('extracts a complete tomorrow reminder and converts a spoken morning time', () => {
  const [reminder] = detect('Remind me to call John tomorrow at 10 in the morning.', now);
  assert.equal(reminder.task, 'call John');
  assert.equal(reminder.date, '2027-01-02');
  assert.equal(reminder.time, '10:00');
  assert.equal(reminder.timezone, 'Africa/Lagos');
});

test('extracts a relative reminder using Lagos local time', () => {
  const [reminder] = detect('Please remind me to take my medicine in 2 hours.', now);
  assert.equal(reminder.task, 'take my medicine');
  assert.equal(reminder.date, '2027-01-01');
  assert.equal(reminder.time, '11:00');
});

test('extracts a weekday reminder with an explicit time', () => {
  const [reminder] = detect('Remind me to meet Peter next Monday at 4pm.', now);
  assert.equal(reminder.task, 'meet Peter');
  assert.equal(reminder.date, '2027-01-04');
  assert.equal(reminder.time, '16:00');
});

test('does not guess a time when the request only says tomorrow', () => {
  const [reminder] = detect('Remind me to call John tomorrow.', now);
  assert.equal(reminder.task, 'call John');
  assert.equal(reminder.date, '2027-01-02');
  assert.equal(reminder.time, '');
  assert.equal(status(reminder), 'Needs clarification');
});

test('does not create a reminder from ordinary text without the reminder phrase', () => {
  assert.deepEqual(detect('I should call John tomorrow at 10am.', now), []);
});
