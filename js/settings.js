import { LOCATIONS, WEEKDAY_LABELS, DEFAULT_PADDING_MINUTES, DEFAULT_TEAM_MEETING } from './constants.js?v=32';
import { compareIso, firstOfMonth, todayIso } from './dateutil.js?v=32';
import { allCourseIdsForLocationDay, coursesForLocationDay } from './data/schedules.js?v=32';

export function emptyWeekdayAssignments() {
  /** @type {Record<string, { mode: 'none'|'full'|'partial', courseIds: string[], paddingByCourse: Record<string, number> }>} */
  const byLoc = {};
  for (const loc of LOCATIONS) {
    byLoc[loc.id] = { mode: 'none', courseIds: [], paddingByCourse: {}, paddingFullDay: null };
  }
  return byLoc;
}

export function emptyAssignments() {
  /** @type {Record<number, ReturnType<typeof emptyWeekdayAssignments>>} */
  const a = {};
  for (let wd = 1; wd <= 7; wd += 1) a[wd] = emptyWeekdayAssignments();
  return a;
}

export function createSettingsVersion(gueltigAb, overrides = {}) {
  return {
    gueltigAb,
    paddingMinutes: DEFAULT_PADDING_MINUTES,
    teamMeeting: { ...DEFAULT_TEAM_MEETING },
    assignments: emptyAssignments(),
    ...overrides,
  };
}

export function pickSettingsVersion(versions, isoDate) {
  const sorted = [...versions].sort((a, b) => compareIso(b.gueltigAb, a.gueltigAb));
  return sorted.find((v) => compareIso(v.gueltigAb, isoDate) <= 0) ?? sorted[sorted.length - 1];
}

/**
 * Ohne Tageseinträge zählen vergangene Monate trotzdem, weil sie aus den regelmäßigen Einsätzen
 * berechnet werden. Nur solange noch nichts eingerichtet ist, darf rückwirkend gespeichert werden.
 */
export function needsGueltigAbPicker(profile, hasAnyTrackedData, settings) {
  if (!profile?.trackingStart) return false;
  const today = todayIso();
  if (compareIso(profile.trackingStart, today) >= 0) return false;
  if (hasAnyTrackedData) return true;
  return compareIso(profile.trackingStart, firstOfMonth(today)) < 0 && hasRegularWork(settings);
}

export function hasRegularWork(settings) {
  if (!settings) return false;
  if (settings.teamMeeting?.enabled) return true;
  return Object.values(settings.assignments ?? {}).some((day) =>
    Object.values(day ?? {}).some((a) => a?.mode && a.mode !== 'none'),
  );
}

/**
 * Was beim Speichern eines neuen Standes zu schreiben und zu entfernen ist.
 * - Bereits geltende spätere Stände fallen weg, sonst überdecken sie den neuen ab ihrem Datum.
 *   Für die Zukunft geplante Stände bleiben.
 * - Tage vor dem ältesten Stand rechnen mit diesem ältesten Stand. Rückt der neue an diese Stelle,
 *   wird der bisherige auf den Erfassungsbeginn datiert, damit frühere Monate gleich bleiben.
 */
export function planVersionSave(versions, version, trackingStart, today = todayIso()) {
  const { gueltigAb } = version;
  const put = [version];
  const remove = versions
    .filter((v) => compareIso(v.gueltigAb, gueltigAb) > 0 && compareIso(v.gueltigAb, today) <= 0)
    .map((v) => v.gueltigAb);
  const hasEarlier = versions.some((v) => compareIso(v.gueltigAb, gueltigAb) < 0);
  if (versions.length && !hasEarlier && compareIso(trackingStart, gueltigAb) < 0) {
    put.push({ ...pickSettingsVersion(versions, trackingStart), gueltigAb: trackingStart });
  }
  return { put, remove };
}

function describeAssignment(asn, locationId, weekday) {
  if (!asn || asn.mode === 'none') return 'kein Einsatz';
  const margin = (n) => (Number.isFinite(n) ? ` (+ ${n} Min vor/nach)` : '');
  if (asn.mode === 'full') return `ganzer Tag${margin(asn.paddingFullDay)}`;
  const times = coursesForLocationDay(locationId, weekday)
    .filter((c) => asn.courseIds.includes(c.id))
    .map((c) => `${c.start}–${c.end}${margin(asn.paddingByCourse?.[c.id])}`);
  return times.join(', ') || 'keine Stunden gewählt';
}

function describeTeamMeeting(tm) {
  return tm?.enabled ? `${WEEKDAY_LABELS[tm.weekday]} ${tm.start}–${tm.end}` : 'keine Teilnahme';
}

/** Lesbare Unterschiede zwischen zwei Ständen, z. B. für geplante Änderungen. */
export function describeVersionChanges(prev, next) {
  const pad = (v) => String(v.paddingMinutes ?? DEFAULT_PADDING_MINUTES);
  const rows = [];
  for (let wd = 1; wd <= 7; wd += 1) {
    for (const loc of LOCATIONS) {
      const text = (v) => describeAssignment(assignmentForDay(v, wd)[loc.id], loc.id, wd);
      rows.push({ label: `${WEEKDAY_LABELS[wd]}, ${loc.label}`, from: text(prev), to: text(next) });
    }
  }
  rows.push({ label: 'Teammeeting', from: describeTeamMeeting(prev.teamMeeting), to: describeTeamMeeting(next.teamMeeting) });
  rows.push({ label: '+ Min vor/nach Unterricht', from: pad(prev), to: pad(next) });
  return rows.filter((r) => r.from !== r.to);
}

/** Urlaubsanspruch eines Jahres; frühere Jahre behalten ihren damaligen Wert. */
export function vacationQuota(profile, year) {
  return profile.vacationDaysByYear?.[year] ?? profile.vacationDaysPerYear;
}

export function freezePastQuotas(profile, currentYear) {
  const byYear = { ...(profile.vacationDaysByYear ?? {}) };
  const first = Number(String(profile.trackingStart).slice(0, 4)) || currentYear;
  for (let y = first; y < currentYear; y += 1) byYear[y] ??= profile.vacationDaysPerYear;
  return byYear;
}

/** Leeres Feld ergibt null, sonst 0 bis 60 Minuten. */
export function parsePadding(raw) {
  const text = String(raw ?? '').trim();
  const n = Number(text);
  if (text === '' || !Number.isFinite(n)) return null;
  return Math.min(60, Math.max(0, Math.round(n)));
}

export function earliestGueltigAb() {
  return firstOfMonth(todayIso());
}

export function assignmentForDay(settings, weekday) {
  return settings.assignments[weekday] ?? emptyWeekdayAssignments();
}

export function paddingByCourseFor(settings, weekday, locationId) {
  return assignmentForDay(settings, weekday)[locationId]?.paddingByCourse ?? {};
}

export function paddingDefaultForLocation(settings, weekday, locationId, fallback) {
  const asn = assignmentForDay(settings, weekday)[locationId];
  if (asn?.mode === 'full' && Number.isFinite(asn.paddingFullDay)) return asn.paddingFullDay;
  return fallback;
}

export function isRegularTrainingDay(settings, iso, holidays) {
  if (holidays.isTrainingHoliday(iso)) return false;
  const wd = /** @type {number} */ ((
    (d) => (d.getDay() === 0 ? 7 : d.getDay())
  )(new Date(iso + 'T12:00:00')));
  const asn = assignmentForDay(settings, wd);
  return LOCATIONS.some((loc) => asn[loc.id]?.mode !== 'none');
}

export function standardLocationState(settings, iso, locationId, holidays) {
  if (holidays.isTrainingHoliday(iso)) {
    return { active: false, mode: 'none', courseIds: [] };
  }
  const wd = new Date(iso + 'T12:00:00').getDay();
  const isoWd = wd === 0 ? 7 : wd;
  const asn = assignmentForDay(settings, isoWd)[locationId];
  if (!asn || asn.mode === 'none') {
    return { active: false, mode: 'none', courseIds: [] };
  }
  if (asn.mode === 'full') {
    return {
      active: true,
      mode: 'full',
      courseIds: allCourseIdsForLocationDay(locationId, isoWd),
    };
  }
  return {
    active: true,
    mode: 'partial',
    courseIds: [...asn.courseIds],
  };
}

export function standardTeamMeeting(settings, iso, holidays) {
  const tm = settings.teamMeeting;
  if (!tm?.enabled) return { scheduled: false, active: false, start: tm?.start, end: tm?.end };
  if (holidays.isTeamMeetingBlocked(iso)) {
    return { scheduled: false, active: false, start: tm.start, end: tm.end };
  }
  const wd = new Date(iso + 'T12:00:00').getDay();
  const isoWd = wd === 0 ? 7 : wd;
  if (isoWd !== tm.weekday) {
    return { scheduled: false, active: false, start: tm.start, end: tm.end };
  }
  return { scheduled: true, active: true, start: tm.start, end: tm.end };
}