import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeBackup } from '../js/backup.js';
import { assertValidBackup } from '../js/db.js';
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
