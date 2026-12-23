import { compareIso, parseIso, toIso } from '../dateutil.js?v=30';

/** Schulferien Bayern (BayMBl. Nr. 747, Schuljahre 2024/25–2029/30) */
export const SCHOOL_VACATION_RANGES = [
  ['2024-07-29', '2024-09-09'],
  ['2024-10-28', '2024-10-31'],
  ['2024-12-23', '2025-01-03'],
  ['2025-03-03', '2025-03-07'],
  ['2025-04-14', '2025-04-25'],
  ['2025-06-10', '2025-06-20'],
  ['2025-08-01', '2025-09-15'],
  ['2025-11-03', '2025-11-07'],
  ['2025-12-22', '2026-01-05'],
  ['2026-02-16', '2026-02-20'],
  ['2026-03-30', '2026-04-10'],
  ['2026-05-26', '2026-06-05'],
  ['2026-08-03', '2026-09-14'],
  ['2026-11-02', '2026-11-06'],
  ['2026-12-24', '2027-01-08'],
  ['2027-02-08', '2027-02-12'],
  ['2027-03-22', '2027-04-02'],
  ['2027-05-18', '2027-05-28'],
  ['2027-08-02', '2027-09-13'],
  ['2027-11-02', '2027-11-05'],
  ['2027-12-24', '2028-01-07'],
  ['2028-02-28', '2028-03-03'],
  ['2028-04-10', '2028-04-21'],
  ['2028-06-06', '2028-06-16'],
  ['2028-07-31', '2028-09-11'],
  ['2028-10-30', '2028-11-03'],
  ['2028-12-23', '2029-01-05'],
  ['2029-02-12', '2029-02-16'],
  ['2029-03-26', '2029-04-06'],
  ['2029-05-22', '2029-06-01'],
  ['2029-07-30', '2029-09-10'],
  ['2029-10-29', '2029-11-02'],
  ['2029-12-24', '2030-01-04'],
  ['2030-03-04', '2030-03-08'],
  ['2030-04-15', '2030-04-26'],
  ['2030-06-11', '2030-06-21'],
  ['2030-07-29', '2030-09-09'],
];

export const VACATION_DATA_UNTIL = '2030-09-09';

/** Gregorian Easter Sunday */
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function addDaysDate(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function easterIso(year, offset) {
  return toIso(addDaysDate(easterSunday(year), offset));
}

/** Gesetzliche Feiertage in Bayern (überwiegend katholische Region) */
export function publicHolidaysForYear(year) {
  const fixed = [
    `${year}-01-01`,
    `${year}-01-06`,
    `${year}-05-01`,
    `${year}-08-15`,
    `${year}-10-03`,
    `${year}-11-01`,
    `${year}-12-25`,
    `${year}-12-26`,
  ];
  const movable = [
    easterIso(year, -2),
    easterIso(year, 1),
    easterIso(year, 39),
    easterIso(year, 50),
    easterIso(year, 60),
  ];
  return [...fixed, ...movable].sort();
}

const holidayNameMap = {
  '01-01': 'Neujahr',
  '01-06': 'Heilige Drei Könige',
  '05-01': 'Tag der Arbeit',
  '08-15': 'Mariä Himmelfahrt',
  '10-03': 'Tag der Deutschen Einheit',
  '11-01': 'Allerheiligen',
  '12-25': '1. Weihnachtstag',
  '12-26': '2. Weihnachtstag',
};

export function holidayLabel(iso) {
  const y = parseIso(iso).getFullYear();
  const all = publicHolidaysForYear(y);
  if (!all.includes(iso)) return null;
  const md = iso.slice(5);
  if (holidayNameMap[md]) return holidayNameMap[md];
  const easter = toIso(easterSunday(y));
  const off = Math.round((parseIso(iso) - parseIso(easter)) / 86400000);
  const easterNames = {
    [-2]: 'Karfreitag',
    1: 'Ostermontag',
    39: 'Christi Himmelfahrt',
    50: 'Pfingstmontag',
    60: 'Fronleichnam',
  };
  return easterNames[off] ?? 'Feiertag';
}

export function isPublicHoliday(iso) {
  return holidayLabel(iso) !== null;
}

export function isSchoolVacation(iso) {
  for (const [start, end] of SCHOOL_VACATION_RANGES) {
    if (compareIso(iso, start) >= 0 && compareIso(iso, end) <= 0) return true;
  }
  return false;
}

/** Buß- und Bettag: Mittwoch vor dem 23. November. Schulfrei, aber kein gesetzlicher Feiertag. */
export function isBussUndBettag(iso) {
  const d = parseIso(iso);
  return d.getMonth() === 10 && d.getDay() === 3 && d.getDate() >= 16 && d.getDate() <= 22;
}

export function dayAnnotation(iso) {
  const h = holidayLabel(iso);
  if (h) return { type: 'holiday', label: h };
  if (isSchoolVacation(iso)) return { type: 'vacation', label: 'Bayerische Schulferien' };
  if (isBussUndBettag(iso)) return { type: 'vacation', label: 'Buß- und Bettag (schulfrei)' };
  return null;
}

export function isTrainingHoliday(iso) {
  return isPublicHoliday(iso);
}

export function isTeamMeetingBlocked(iso) {
  return isPublicHoliday(iso) || isSchoolVacation(iso) || isBussUndBettag(iso);
}

export function vacationDataCovers(iso) {
  return compareIso(iso, VACATION_DATA_UNTIL) <= 0;
}