import { BACKUP_DB_NAME, DB_NAME, DB_VERSION, MAX_LOCAL_BACKUPS } from './constants.js?v=32';
import { createSettingsVersion } from './settings.js?v=32';
import { todayIso } from './dateutil.js?v=32';
import { SCHEDULE_VERSION } from './data/schedules.js?v=32';

const STORES = {
  meta: 'meta',
  profile: 'profile',
  settingsVersions: 'settingsVersions',
  dayEntries: 'dayEntries',
  monthStatus: 'monthStatus',
};

let dbPromise;

export function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.meta)) db.createObjectStore(STORES.meta);
      if (!db.objectStoreNames.contains(STORES.profile)) db.createObjectStore(STORES.profile);
      if (!db.objectStoreNames.contains(STORES.settingsVersions)) {
        db.createObjectStore(STORES.settingsVersions, { keyPath: 'gueltigAb' });
      }
      if (!db.objectStoreNames.contains(STORES.dayEntries)) {
        db.createObjectStore(STORES.dayEntries, { keyPath: 'date' });
      }
      if (!db.objectStoreNames.contains(STORES.monthStatus)) {
        db.createObjectStore(STORES.monthStatus, { keyPath: 'month' });
      }
    };
    req.onsuccess = () => resolve(req.result);
  });
  return dbPromise;
}

function tx(storeNames, mode = 'readonly') {
  return openDb().then((db) => {
    const t = db.transaction(storeNames, mode);
    return t;
  });
}

function storeGet(storeName, key) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(storeName, 'readonly');
        const req = t.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

function storePut(storeName, value, key) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(storeName, 'readwrite');
        const store = t.objectStore(storeName);
        const req = key !== undefined ? store.put(value, key) : store.put(value);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

function storeGetAll(storeName) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(storeName, 'readonly');
        const req = t.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result ?? []);
        req.onerror = () => reject(req.error);
      }),
  );
}

function storeDelete(storeName, key) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(storeName, 'readwrite');
        const req = t.objectStore(storeName).delete(key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      }),
  );
}

export async function ensureInitialized() {
  const profile = await storeGet(STORES.profile, 'main');
  if (profile) return;

  const trackingStart = todayIso();
  await storePut(
    STORES.profile,
    {
      name: '',
      trackingStart,
      vacationDaysPerYear: 12,
      hintEnabled: false,
      hintLeadDays: 3,
    },
    'main',
  );
  await storePut(STORES.settingsVersions, createSettingsVersion(trackingStart));
  await storePut(
    STORES.meta,
    {
      scheduleVersion: SCHEDULE_VERSION,
      lastExternalBackupAt: null,
      pendingBackupMonth: null,
    },
    'main',
  );
}

export async function getProfile() {
  return storeGet(STORES.profile, 'main');
}

export async function saveProfile(profile) {
  const { id, ...rest } = profile;
  void id;
  return storePut(STORES.profile, rest, 'main');
}

export async function getSettingsVersions() {
  return storeGetAll(STORES.settingsVersions);
}

export async function saveSettingsVersion(version) {
  return storePut(STORES.settingsVersions, version);
}

export async function deleteSettingsVersion(gueltigAb) {
  return storeDelete(STORES.settingsVersions, gueltigAb);
}

export async function getDayEntry(date) {
  return storeGet(STORES.dayEntries, date);
}

export async function saveDayEntry(entry) {
  return storePut(STORES.dayEntries, entry);
}

export async function deleteDayEntry(date) {
  return storeDelete(STORES.dayEntries, date);
}

export async function getAllDayEntries() {
  return storeGetAll(STORES.dayEntries);
}

export async function getDayEntriesMap() {
  const all = await getAllDayEntries();
  return new Map(all.map((e) => [e.date, e]));
}

export async function getMonthStatus(month) {
  return storeGet(STORES.monthStatus, month);
}

export async function saveMonthStatus(status) {
  return storePut(STORES.monthStatus, status);
}

export async function getAllMonthStatus() {
  return storeGetAll(STORES.monthStatus);
}

export async function getMeta() {
  return storeGet(STORES.meta, 'main');
}

export async function saveMeta(meta) {
  const { id, ...rest } = meta;
  void id;
  return storePut(STORES.meta, rest, 'main');
}

export async function hasAnyTrackedData() {
  const entries = await getAllDayEntries();
  if (entries.length > 0) return true;
  const months = await getAllMonthStatus();
  return months.some((m) => m.submitted);
}

export async function exportRawData() {
  const [profile, settingsVersions, dayEntries, monthStatus, meta] = await Promise.all([
    getProfile(),
    getSettingsVersions(),
    getAllDayEntries(),
    getAllMonthStatus(),
    getMeta(),
  ]);
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    profile,
    settingsVersions,
    dayEntries,
    monthStatus,
    meta,
    scheduleVersion: SCHEDULE_VERSION,
  };
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Wirft, wenn die Sicherung unvollständig oder beschädigt ist. */
export function assertValidBackup(data) {
  const lists = [data?.settingsVersions, data?.dayEntries, data?.monthStatus];
  const ok =
    !!data?.schemaVersion &&
    lists.every(Array.isArray) &&
    ISO_DAY.test(data.profile?.trackingStart ?? '') &&
    data.settingsVersions.length > 0 &&
    data.settingsVersions.every((v) => ISO_DAY.test(v?.gueltigAb ?? '') && v.assignments && v.teamMeeting) &&
    data.dayEntries.every((d) => ISO_DAY.test(d?.date ?? '')) &&
    data.monthStatus.every((m) => /^\d{4}-\d{2}$/.test(m?.month ?? ''));
  if (!ok) throw new Error('Die Sicherung ist unvollständig oder beschädigt. Deine Daten wurden nicht verändert.');
}

/** Ersetzt alle Daten. Schlägt etwas fehl, bleibt der bisherige Stand vollständig erhalten. */
export async function importRawData(data) {
  assertValidBackup(data);
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const t = db.transaction(Object.values(STORES), 'readwrite');
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new Error('Import abgebrochen'));
    for (const name of Object.values(STORES)) t.objectStore(name).clear();
    t.objectStore(STORES.profile).put(data.profile, 'main');
    t.objectStore(STORES.meta).put(data.meta ?? {}, 'main');
    for (const v of data.settingsVersions) t.objectStore(STORES.settingsVersions).put(v);
    for (const d of data.dayEntries) t.objectStore(STORES.dayEntries).put(d);
    for (const m of data.monthStatus) t.objectStore(STORES.monthStatus).put(m);
  });
}

/** Eigene Datenbank, damit ein Import die abgelegten Backups nicht mitlöscht. */
let backupDbPromise;

function openBackupDb() {
  backupDbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(BACKUP_DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('backups', { keyPath: 'month' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      backupDbPromise = undefined;
      reject(req.error);
    };
  });
  return backupDbPromise;
}

const newestFirst = (a, b) => b.createdAt.localeCompare(a.createdAt) || b.month.localeCompare(a.month);

/** Backups über der Obergrenze, die ältesten fallen weg. */
export function surplusBackups(list, max = MAX_LOCAL_BACKUPS) {
  return [...list].sort(newestFirst).slice(max);
}

/** Legt ein Backup ab und räumt im selben Schritt überzählige weg. */
export async function saveLocalBackup(backup) {
  const db = await openBackupDb();
  await new Promise((resolve, reject) => {
    const t = db.transaction('backups', 'readwrite');
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new Error('Backup abgebrochen'));
    const store = t.objectStore('backups');
    store.put(backup);
    const all = store.getAll();
    all.onsuccess = () => {
      for (const b of surplusBackups(all.result)) store.delete(b.month);
    };
  });
}

/** Abgelegte Backups, neuestes zuerst. */
export async function getLocalBackups() {
  const db = await openBackupDb();
  const list = await new Promise((resolve, reject) => {
    const req = db.transaction('backups', 'readonly').objectStore('backups').getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return list.sort(newestFirst);
}

export async function requestPersistentStorage() {
  if (navigator.storage?.persist) {
    try {
      await navigator.storage.persist();
    } catch {
      /* ignore */
    }
  }
}