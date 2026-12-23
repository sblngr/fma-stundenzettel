import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeBackup } from '../js/backup.js';
import { assertValidBackup, surplusBackups } from '../js/db.js';
import { createSettingsVersion } from '../js/settings.js';

test('Backup-Zusammenfassung', () => {
  const sum = summarizeBackup({
    exportedAt: '2026-01-01T00:00:00Z',
    dayEntries: [{ date: '2026-01-05' }, { date: '2026-01-10' }],
  });
  assert.equal(sum.dayCount, 2);
  assert.equal(sum.from, '2026-01-05');
  assert.equal(sum.to, '2026-01-10');
});

test('Beschädigte Sicherungen werden vor dem Löschen abgelehnt', () => {
  const good = {
    schemaVersion: 1,
    profile: { trackingStart: '2026-01-01' },
    settingsVersions: [createSettingsVersion('2026-01-01')],
    dayEntries: [{ date: '2026-01-05' }],
    monthStatus: [{ month: '2026-01' }],
  };
  assert.doesNotThrow(() => assertValidBackup(good));
  assert.throws(() => assertValidBackup({ schemaVersion: 1 }));
  assert.throws(() => assertValidBackup({ ...good, dayEntries: [{ note: 'ohne Datum' }] }));
  assert.throws(() => assertValidBackup({ ...good, settingsVersions: [] }));
});

test('Nur die drei neuesten Monatsbackups bleiben erhalten', () => {
  const b = (month, createdAt) => ({ month, createdAt });
  const list = [
    b('2026-10', '2026-11-01T08:00:00Z'),
    b('2026-12', '2027-01-01T08:00:00Z'),
    b('2026-09', '2027-01-05T08:00:00Z'),
    b('2026-11', '2026-12-01T08:00:00Z'),
  ];
  assert.deepEqual(surplusBackups(list).map((x) => x.month), ['2026-10']);
  assert.deepEqual(surplusBackups(list.slice(0, 3)), []);
});
