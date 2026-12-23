import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSettingsVersion,
  pickSettingsVersion,
  planVersionSave,
  describeVersionChanges,
  parsePadding,
  freezePastQuotas,
  vacationQuota,
  needsGueltigAbPicker,
} from '../js/settings.js';
import {
  mergeTouchingBlocks,
  coursesWithPadding,
  computeDayBreakdown,
  dayHints,
  collectUpcomingExtraShifts,
  pruneDayEntry,
} from '../js/timecalc.js';
import { allCourseIdsForLocationDay, coursesForLocationDay, getCourseById } from '../js/data/schedules.js';

test('Karenz und zusammenhängende Blöcke', () => {
  const ids = allCourseIdsForLocationDay('germering', 1).slice(0, 2);
  const blocks = coursesWithPadding(ids, 15);
  assert.equal(blocks.length, 1);
  assert.ok(blocks[0].start <= '15:45');
});

test('Getrennte Blöcke bei Lücke', () => {
  const blocks = mergeTouchingBlocks([
    { start: '16:00', end: '17:00', label: 'a' },
    { start: '18:00', end: '19:00', label: 'b' },
  ]);
  assert.equal(blocks.length, 2);
});

test('SettingsVersion nach Datum', () => {
  const v1 = createSettingsVersion('2026-01-01', { paddingMinutes: 10 });
  const v2 = createSettingsVersion('2026-06-01', { paddingMinutes: 20 });
  assert.equal(pickSettingsVersion([v1, v2], '2026-05-15').paddingMinutes, 10);
  assert.equal(pickSettingsVersion([v1, v2], '2026-06-01').paddingMinutes, 20);
});

test('Karenz pro Stunde überschreibt Standard', () => {
  const ids = allCourseIdsForLocationDay('germering', 1).slice(0, 1);
  const withDefault = coursesWithPadding(ids, 15);
  const withOverride = coursesWithPadding(ids, 15, { [ids[0]]: 0 });
  assert.ok(withDefault[0].start < withOverride[0].start);
});

test('Außerplanmäßige Einsätze werden gesammelt', () => {
  const v = createSettingsVersion('2026-01-01');
  const map = new Map([
    ['2026-03-16', { date: '2026-03-16', extraTimes: [{ start: '10:00', end: '11:00', note: 'Vertretung' }] }],
    ['2026-03-17', { date: '2026-03-17', vacation: true }],
  ]);
  const hints = collectUpcomingExtraShifts([v], map, '2026-03-16', '2026-03-18');
  assert.equal(hints.length, 1);
  assert.equal(hints[0].iso, '2026-03-16');
});

test('Urlaub zählt Soll-Stunden', () => {
  const v = createSettingsVersion('2026-01-01');
  v.assignments[1].germering = { mode: 'full', courseIds: [] };
  const iso = '2026-03-16';
  const bd = computeDayBreakdown(iso, [v], { date: iso, vacation: true });
  assert.ok(bd.totalStatusHours > 0);
  assert.equal(bd.totalWorkedHours, 0);
});

test('Gröbenzell donnerstags: Taekwondo bis 19:15, danach Yoga', () => {
  const starts = coursesForLocationDay('groebenzell', 4).map((c) => c.start);
  assert.deepEqual(starts, ['16:00', '17:15', '18:00', '18:30', '19:45']);
});

test('Gespeicherte Kurs-IDs bleiben nach der Plankorrektur gültig', () => {
  assert.equal(getCourseById('groebenzell-w2-1600-32')?.title, 'Drachen Minis 2,5–4');
});

test('Ganzer Tag: ausgeblendete Einzel-Karenzen zählen nicht', () => {
  const v = createSettingsVersion('2026-01-01');
  const first = allCourseIdsForLocationDay('germering', 1)[0];
  v.assignments[1].germering = {
    mode: 'full', courseIds: [], paddingByCourse: { [first]: 60 }, paddingFullDay: 0,
  };
  assert.equal(computeDayBreakdown('2026-03-16', [v], null).blocks[0].start, '16:00');
});

test('Neuer Einstellungsstand löst bereits geltende spätere Stände ab, geplante bleiben', () => {
  const all = ['2026-11-01', '2026-12-01', '2026-12-20', '2027-01-01'].map((d) => createSettingsVersion(d));
  const plan = planVersionSave(all, createSettingsVersion('2026-12-01'), '2026-11-01', '2026-12-22');
  assert.deepEqual(plan.remove, ['2026-12-20']);
  assert.equal(plan.put.length, 1);
});

test('Abgeschlossene Monate behalten ihren Stand, auch wenn der erste vom Installationstag stammt', () => {
  const first = createSettingsVersion('2026-12-22', { paddingMinutes: 15 });
  const next = createSettingsVersion('2026-12-01', { paddingMinutes: 0 });
  const { put, remove } = planVersionSave([first], next, '2026-09-01', '2026-12-22');
  const after = [first, ...put].filter((v) => !remove.includes(v.gueltigAb));
  assert.equal(pickSettingsVersion(after, '2026-09-15').paddingMinutes, 15);
  assert.equal(pickSettingsVersion(after, '2026-11-30').paddingMinutes, 15);
  assert.equal(pickSettingsVersion(after, '2026-12-01').paddingMinutes, 0);
  assert.equal(pickSettingsVersion(after, '2026-12-22').paddingMinutes, 0);
});

test('Karenz wird auf 0 bis 60 begrenzt, leer bleibt leer', () => {
  assert.deepEqual(['', '0', '999', '-30', 'x'].map(parsePadding), [null, 0, 60, 0, null]);
});

test('Urlaubsanspruch früherer Jahre bleibt erhalten', () => {
  const old = { trackingStart: '2025-10-01', vacationDaysPerYear: 12 };
  const saved = { ...old, vacationDaysPerYear: 20, vacationDaysByYear: freezePastQuotas(old, 2026) };
  assert.equal(vacationQuota(saved, 2025), 12);
  assert.equal(vacationQuota(saved, 2026), 20);
});

test('Zusätzliche Zeit mit Ende vor Beginn zählt nicht negativ', () => {
  const v = createSettingsVersion('2026-01-01');
  const entry = { date: '2026-03-17', extraTimes: [{ start: '14:00', end: '13:00', note: '' }] };
  assert.equal(computeDayBreakdown('2026-03-17', [v], entry).totalWorkedHours, 0);
});

test('Urlaub und krank erscheinen nicht als außerplanmäßiger Einsatz', () => {
  const v = createSettingsVersion('2026-01-01');
  const extraTimes = [{ start: '10:00', end: '12:00', note: '' }];
  const map = new Map([['2026-03-17', { date: '2026-03-17', sick: true, extraTimes }]]);
  assert.equal(collectUpcomingExtraShifts([v], map, '2026-03-16', '2026-03-18').length, 0);
});

test('Rückwirkende Änderung ist auch ohne Tageseinträge gesperrt', () => {
  const v = createSettingsVersion('2020-01-01');
  assert.equal(needsGueltigAbPicker({ trackingStart: '2020-01-01' }, false, v), false);
  v.assignments[1].germering = { mode: 'full', courseIds: [] };
  assert.equal(needsGueltigAbPicker({ trackingStart: '2020-01-01' }, false, v), true);
});

test('Überschneidungen zählen einmal und erzeugen einen Hinweis', () => {
  const v = createSettingsVersion('2026-01-01');
  v.assignments[2].germering = { mode: 'full', courseIds: [] };
  v.assignments[2].groebenzell = { mode: 'full', courseIds: [] };
  const day = '2026-03-17';
  const bd = computeDayBreakdown(day, [v], null);
  assert.equal(bd.totalWorkedHours, 4.75);
  assert.equal(dayHints(bd).length, 1);
  assert.equal(computeDayBreakdown(day, [v], { date: day, vacation: true }).totalStatusHours, 4.75);
});

test('Teilweise Überschneidung zählt nur den überstehenden Teil, Anschluss ist keine', () => {
  const v = createSettingsVersion('2026-01-01');
  const calc = (...times) =>
    computeDayBreakdown('2026-03-17', [v], {
      date: '2026-03-17',
      extraTimes: times.map(([start, end]) => ({ start, end, note: '' })),
    });
  assert.equal(calc(['10:00', '12:00'], ['11:00', '13:00']).totalWorkedHours, 3);
  assert.equal(calc(['10:00', '14:00'], ['11:00', '12:00'], ['13:00', '15:00']).totalWorkedHours, 5);
  const touching = calc(['10:00', '11:00'], ['11:00', '12:00']);
  assert.equal(touching.totalWorkedHours, 2);
  assert.equal(dayHints(touching).length, 0);
});

test('Zusätzliche Zeit an Kranktagen zählt nicht, wird aber gemeldet', () => {
  const v = createSettingsVersion('2026-01-01');
  const day = '2026-03-17';
  const bd = computeDayBreakdown(day, [v], { date: day, sick: true, extraTimes: [{ start: '10:00', end: '12:00' }] });
  assert.equal(bd.totalWorkedHours, 0);
  assert.match(dayHints(bd)[0], /krank/);
});

test('Geplante Änderungen werden als Unterschiede beschrieben', () => {
  const prev = createSettingsVersion('2026-11-01', { paddingMinutes: 15 });
  const next = structuredClone({ ...prev, gueltigAb: '2027-01-01', paddingMinutes: 10 });
  const [first] = coursesForLocationDay('germering', 1);
  next.assignments[1].germering = { mode: 'partial', courseIds: [first.id], paddingByCourse: { [first.id]: 5 }, paddingFullDay: null };
  next.assignments[2].groebenzell.mode = 'full';
  next.teamMeeting = { enabled: true, weekday: 1, start: '09:00', end: '10:00' };
  assert.deepEqual(describeVersionChanges(prev, next), [
    { label: 'Montag, Germering', from: 'kein Einsatz', to: `${first.start}–${first.end} (+ 5 Min vor/nach)` },
    { label: 'Dienstag, Gröbenzell', from: 'kein Einsatz', to: 'ganzer Tag' },
    { label: 'Teammeeting', from: 'keine Teilnahme', to: 'Montag 09:00–10:00' },
    { label: '+ Min vor/nach Unterricht', from: '15', to: '10' },
  ]);
  assert.deepEqual(describeVersionChanges(prev, prev), []);
});

test('Teammeeting: abweichende Dauer am Tag zählt, ungültige oder gleiche Zeiten nicht', () => {
  const v = createSettingsVersion('2026-01-01', {
    teamMeeting: { enabled: true, weekday: 1, start: '09:00', end: '10:00' },
  });
  const day = '2026-03-16';
  const entry = (start, end) => ({ date: day, teamMeetingTime: { start, end } });
  const hours = (e) => computeDayBreakdown(day, [v], e).totalWorkedHours;
  assert.equal(hours(null), 1);
  assert.equal(hours(entry('09:00', '10:30')), 1.5);
  assert.equal(hours(entry('09:15', '09:45')), 0.5);
  assert.equal(hours(entry('11:00', '10:00')), 1);
  assert.ok(pruneDayEntry(day, [v], entry('09:00', '10:30')));
  assert.equal(pruneDayEntry(day, [v], entry('09:00', '10:00')), null);
  assert.equal(collectUpcomingExtraShifts([v], new Map([[day, entry('09:00', '10:30')]]), day, day).length, 0);
});
