export const APP_ID = 'fma-stundenzettel';
export const DB_NAME = 'fma-stundenzettel-db';
export const DB_VERSION = 1;
export const BACKUP_DB_NAME = 'fma-stundenzettel-backups';
/** Jedes Monatsbackup enthält alle Daten, ältere dienen nur als Rückfallebene. */
export const MAX_LOCAL_BACKUPS = 3;

export const EMPLOYER = {
  name: 'First Martial Arts Süd GmbH',
  street: 'Pasinger Str. 4',
  city: '82166 Gräfelfing',
};

export const LOCATIONS = [
  { id: 'germering', label: 'Germering', short: 'GER' },
  { id: 'groebenzell', label: 'Gröbenzell', short: 'GRZ' },
  { id: 'graefelfing', label: 'Gräfelfing', short: 'GRF' },
];

/** Montag = 1 … Sonntag = 7 (ISO) */
export const WEEKDAY_LABELS = [
  '',
  'Montag',
  'Dienstag',
  'Mittwoch',
  'Donnerstag',
  'Freitag',
  'Samstag',
  'Sonntag',
];

export const WEEKDAY_SHORT = ['', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

export const DEFAULT_PADDING_MINUTES = 15;
export const DEFAULT_TEAM_MEETING = {
  enabled: false,
  weekday: 1,
  start: '09:00',
  end: '10:00',
};

export const MAX_EXTRA_TIMES = 3;
export const EXTRA_LABEL = 'Unterrichtsfreie Arbeitszeit';
