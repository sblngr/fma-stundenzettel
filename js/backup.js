import { APP_ID } from './constants.js?v=31';
import { exportRawData, importRawData, getMeta, saveMeta, saveLocalBackup } from './db.js?v=31';
import { askShare, shareOrDownload } from './share.js?v=31';

const BACKUP_TYPE = `${APP_ID}-backup-v1`;

export function summarizeBackup(data) {
  const dates = (data.dayEntries ?? []).map((d) => d.date).sort();
  return {
    dayCount: dates.length,
    from: dates[0] ?? '—',
    to: dates[dates.length - 1] ?? '—',
    exportedAt: data.exportedAt,
  };
}

export async function buildBackupPayload() {
  const data = await exportRawData();
  return { type: BACKUP_TYPE, ...data };
}

export async function backupToJsonString(encryptPassword) {
  const payload = await buildBackupPayload();
  const json = JSON.stringify(payload);
  if (!encryptPassword) {
    return { json, encrypted: false };
  }
  const enc = await encryptString(json, encryptPassword);
  return { json: JSON.stringify({ type: BACKUP_TYPE, encrypted: true, ...enc }), encrypted: true };
}

export async function parseBackupFile(text, password) {
  const outer = JSON.parse(text);
  if (outer.type !== BACKUP_TYPE) throw new Error('Unbekannter Dateityp');
  let data;
  if (outer.encrypted) {
    if (!password) throw new Error('Passwort erforderlich');
    const plain = await decryptString(outer, password);
    data = JSON.parse(plain);
  } else {
    data = outer;
  }
  if (data.type === BACKUP_TYPE) {
    const { type, ...rest } = data;
    return rest;
  }
  return data;
}

async function encryptString(plain, password) {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    enc.encode(plain),
  );
  return {
    salt: bufToB64(salt),
    iv: bufToB64(iv),
    ciphertext: bufToB64(new Uint8Array(cipher)),
  };
}

async function decryptString(payload, password) {
  const salt = b64ToBuf(payload.salt);
  const iv = b64ToBuf(payload.iv);
  const ciphertext = b64ToBuf(payload.ciphertext);
  const key = await deriveKey(password, salt);
  const dec = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  return new TextDecoder().decode(dec);
}

async function deriveKey(password, salt) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function bufToB64(buf) {
  let bin = '';
  for (let i = 0; i < buf.length; i += 1) bin += String.fromCharCode(buf[i]);
  return btoa(bin);
}

function b64ToBuf(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function backupFile(json, suffix) {
  return new File([json], `fma-stundenzettel-backup${suffix}.json`, { type: 'application/json' });
}

async function shareFile(file) {
  const done = await shareOrDownload(file, 'FMA Stundenzettel Backup');
  if (!done) return false;
  const meta = await getMeta();
  await saveMeta({ ...meta, lastExternalBackupAt: new Date().toISOString() });
  return true;
}

export async function shareBackupFile(password) {
  const { json, encrypted } = await backupToJsonString(password || null);
  return shareFile(backupFile(json, encrypted ? '.enc' : ''));
}

export function shareLocalBackup({ month, json }) {
  return shareFile(backupFile(json, `-${month}`));
}

export function monthTitle(month) {
  return new Date(`${month}-01T12:00:00`).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
}

/** Legt den aktuellen Gesamtstand als Backup dieses Monats auf dem Gerät ab. */
export async function createLocalBackup(month) {
  const { json } = await backupToJsonString(null);
  const backup = { month, createdAt: new Date().toISOString(), json };
  await saveLocalBackup(backup);
  return backup;
}

/**
 * Backup still ablegen, dann fragen, ob es zusätzlich geteilt werden soll.
 * @returns {Promise<'shared'|'cancelled'|'declined'>}
 */
export async function backupMonthAndAsk(month) {
  let backup;
  try {
    backup = await createLocalBackup(month);
  } catch (err) {
    alert('Das Monatsbackup konnte nicht auf dem Gerät abgelegt werden. Bitte sichere deine Daten in den Einstellungen mit „Jetzt sichern“.');
    throw err;
  }
  return askShare(
    'Monatsbackup teilen?',
    `Das Backup für ${monthTitle(month)} liegt in der App auf diesem Gerät. Du kannst es zusätzlich extern sichern.`,
    () => shareLocalBackup(backup),
  );
}

export async function restoreBackup(data) {
  await importRawData(data);
}
