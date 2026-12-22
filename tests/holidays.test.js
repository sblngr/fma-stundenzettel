import test from 'node:test';
import assert from 'node:assert/strict';
import {
  easterSunday,
  publicHolidaysForYear,
  isPublicHoliday,
  isSchoolVacation,
  isTeamMeetingBlocked,
  isBussUndBettag,
} from '../js/data/holidays.js';

test('Ostersonntag 2026', () => {
  const e = easterSunday(2026);
  assert.equal(e.getMonth(), 3);
  assert.equal(e.getDate(), 5);
});

test('Feiertage 2026 enthalten Fronleichnam und Mariä Himmelfahrt', () => {
  const all = publicHolidaysForYear(2026);
  assert.ok(all.includes('2026-04-06'));
  assert.ok(all.includes('2026-06-04'));
  assert.ok(all.includes('2026-08-15'));
  assert.ok(isPublicHoliday('2026-12-25'));
});

test('Teammeeting blockiert in Sommerferien nicht an normalem Werktag außerhalb Ferien', () => {
  assert.ok(isSchoolVacation('2026-08-10'));
  assert.ok(isTeamMeetingBlocked('2026-08-10'));
  assert.ok(!isTeamMeetingBlocked('2026-03-16'));
});

test('Buß- und Bettag ist schulfrei, aber kein Feiertag', () => {
  assert.ok(isBussUndBettag('2026-11-18'));
  assert.ok(isBussUndBettag('2028-11-22'));
  assert.ok(!isBussUndBettag('2026-11-25'));
  assert.ok(isTeamMeetingBlocked('2026-11-18'));
  assert.ok(!isPublicHoliday('2026-11-18'));
});

test('Ferien 2029/30 sind hinterlegt', () => {
  assert.ok(isSchoolVacation('2029-12-31'));
  assert.ok(isSchoolVacation('2030-06-17'));
  assert.ok(!isSchoolVacation('2030-06-24'));
});
