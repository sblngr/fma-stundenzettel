/** @param {string} iso YYYY-MM-DD */
export function parseIso(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** @param {Date} date */
export function toIso(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** ISO weekday 1=Mon … 7=Sun. Accepts Date or YYYY-MM-DD. */
export function isoWeekday(date) {
  const d = typeof date === 'string' ? parseIso(date) : date;
  const wd = d.getDay();
  return wd === 0 ? 7 : wd;
}

export function todayIso() {
  return toIso(new Date());
}

export function addDays(iso, n) {
  const d = parseIso(iso);
  d.setDate(d.getDate() + n);
  return toIso(d);
}

export function firstOfMonth(isoOrDate) {
  const d = typeof isoOrDate === 'string' ? parseIso(isoOrDate) : new Date(isoOrDate);
  return toIso(new Date(d.getFullYear(), d.getMonth(), 1));
}

export function lastOfMonth(iso) {
  const d = parseIso(iso);
  return toIso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

export function monthKey(iso) {
  return iso.slice(0, 7);
}

export function formatDateDE(iso) {
  const d = parseIso(iso);
  return d.toLocaleDateString('de-DE', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatDateShortDE(iso) {
  const d = parseIso(iso);
  return d.toLocaleDateString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function compareIso(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function minutesFromTime(t) {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export function timeFromMinutes(mins) {
  const h = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function durationHours(start, end) {
  const diff = minutesFromTime(end) - minutesFromTime(start);
  return Math.max(0, diff) / 60;
}

export function daysInRange(startIso, endIso) {
  const out = [];
  let cur = startIso;
  while (compareIso(cur, endIso) <= 0) {
    out.push(cur);
    cur = addDays(cur, 1);
  }
  return out;
}

export function yearFromIso(iso) {
  return parseIso(iso).getFullYear();
}