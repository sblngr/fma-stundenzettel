import { EXTRA_LABEL, LOCATIONS } from './constants.js?v=31';
import {
  addDays,
  compareIso,
  durationHours,
  minutesFromTime,
  timeFromMinutes,
} from './dateutil.js?v=31';
import { getCourseById, allCourseIdsForLocationDay } from './data/schedules.js?v=31';
import * as holidays from './data/holidays.js?v=31';
import {
  assignmentForDay,
  isRegularTrainingDay,
  pickSettingsVersion,
  standardLocationState,
  standardTeamMeeting,
} from './settings.js?v=31';

/**
 * @typedef {{ id: string, locationId: string, weekday: number, start: string, end: string, title: string }} Course
 * @typedef {{ start: string, end: string, note?: string }} ExtraTime
 */

/** Zählt nur mit Beginn und Ende in richtiger Reihenfolge. */
export function isValidExtra(e) {
  return !!e?.start && !!e?.end && e.start < e.end;
}

export function resolveDayState(iso, settingsVersions, dayEntry) {
  const settings = pickSettingsVersion(settingsVersions, iso);
  const padding = settings.paddingMinutes ?? 15;

  const locations = {};
  const wd = isoWeekday(iso);
  for (const loc of LOCATIONS) {
    const std = standardLocationState(settings, iso, loc.id, holidays);
    const asn = assignmentForDay(settings, wd)[loc.id] ?? {};
    const ov = dayEntry?.locations?.[loc.id];
    const paddingByCourse = {
      ...(asn.paddingByCourse ?? {}),
      ...(ov?.paddingByCourse ?? {}),
    };
    const paddingFullDay = Number.isFinite(ov?.paddingFullDay)
      ? ov.paddingFullDay
      : Number.isFinite(asn.paddingFullDay)
        ? asn.paddingFullDay
        : null;
    if (ov) {
      let courseIds = ov.courseIds ?? [];
      if (ov.active && ov.mode === 'full') {
        courseIds = allCourseIdsForLocationDay(loc.id, wd);
      }
      locations[loc.id] = {
        active: !!ov.active,
        mode: ov.mode ?? 'none',
        courseIds,
        paddingByCourse,
        paddingFullDay,
      };
    } else {
      locations[loc.id] = { ...std, paddingByCourse, paddingFullDay };
    }
  }

  const tmStd = standardTeamMeeting(settings, iso, holidays);
  let teamMeetingActive = tmStd.active;
  if (dayEntry?.teamMeetingOverride === true) teamMeetingActive = true;
  if (dayEntry?.teamMeetingOverride === false) teamMeetingActive = false;

  const tmTime = isValidExtra(dayEntry?.teamMeetingTime) ? dayEntry.teamMeetingTime : settings.teamMeeting;

  return {
    settings,
    padding,
    locations,
    teamMeeting: {
      scheduled: tmStd.scheduled,
      active: teamMeetingActive,
      start: tmTime.start,
      end: tmTime.end,
    },
    vacation: !!dayEntry?.vacation,
    sick: !!dayEntry?.sick,
    note: dayEntry?.note ?? '',
    extraTimes: (dayEntry?.extraTimes ?? []).filter(isValidExtra).slice(0, 3),
    isRegularDay: isRegularTrainingDay(settings, iso, holidays),
  };
}

function isoWeekday(iso) {
  const wd = new Date(iso + 'T12:00:00').getDay();
  return wd === 0 ? 7 : wd;
}

export function coursesWithPadding(courseIds, padding, paddingByCourse = {}) {
  const courses = courseIds.map((id) => getCourseById(id)).filter(Boolean);
  if (!courses.length) return [];
  const blocks = courses.map((c) => {
    const pad = Number.isFinite(paddingByCourse[c.id]) ? paddingByCourse[c.id] : padding;
    return {
      start: timeFromMinutes(minutesFromTime(c.start) - pad),
      end: timeFromMinutes(minutesFromTime(c.end) + pad),
      label: c.title,
      locationId: c.locationId,
    };
  });
  return mergeTouchingBlocks(blocks);
}

export function mergeTouchingBlocks(blocks) {
  if (!blocks.length) return [];
  const sorted = [...blocks].sort((a, b) => a.start.localeCompare(b.start));
  const out = [{ ...sorted[0], labels: [sorted[0].label] }];
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = out[out.length - 1];
    const cur = sorted[i];
    if (minutesFromTime(cur.start) <= minutesFromTime(prev.end)) {
      if (minutesFromTime(cur.end) > minutesFromTime(prev.end)) prev.end = cur.end;
      prev.labels.push(cur.label);
    } else {
      out.push({ ...cur, labels: [cur.label] });
    }
  }
  return out;
}

export function computeDayBreakdown(iso, settingsVersions, dayEntry) {
  const state = resolveDayState(iso, settingsVersions, dayEntry);

  if (state.vacation || state.sick) {
    const planned = countOverlapsOnce(regularBlocks(state, iso));
    const totalHours = sumHours(planned);
    return {
      state,
      blocks: [],
      statusBlocks: [
        {
          kind: state.vacation ? 'vacation' : 'sick',
          hours: totalHours,
          detail: planned.map((b) => ({ locationLabel: b.locationLabel, hours: b.hours })),
        },
      ],
      totalWorkedHours: 0,
      totalStatusHours: totalHours,
      totalExtraHours: 0,
    };
  }

  const extras = state.extraTimes.map((ex) => ({
    kind: 'extra',
    locationId: '',
    locationLabel: ex.note || EXTRA_LABEL,
    start: ex.start,
    end: ex.end,
    labels: [ex.note || EXTRA_LABEL],
  }));
  const blocks = countOverlapsOnce([...regularBlocks(state, iso), ...extras]);

  return {
    state,
    blocks,
    statusBlocks: [],
    totalWorkedHours: sumHours(blocks),
    totalStatusHours: 0,
    totalExtraHours: sumHours(blocks.filter((b) => b.kind === 'extra')),
  };
}

/** Unterricht und Teammeeting des Tages, ohne unterrichtsfreie Arbeitszeit. */
function regularBlocks(state, iso) {
  const blocks = [];
  for (const loc of LOCATIONS) {
    const ls = state.locations[loc.id];
    if (!ls?.active || ls.mode === 'none') continue;
    const full = ls.mode === 'full';
    const ids = full ? allCourseIdsForLocationDay(loc.id, isoWeekday(iso)) : ls.courseIds;
    const padDefault = full && Number.isFinite(ls.paddingFullDay) ? ls.paddingFullDay : state.padding;
    // Bei "Ganzer Tag" sind die Einzel-Karenzen ausgeblendet und zählen nicht
    for (const b of coursesWithPadding(ids, padDefault, full ? {} : ls.paddingByCourse ?? {})) {
      blocks.push({
        kind: 'work',
        locationId: loc.id,
        locationLabel: loc.label,
        start: b.start,
        end: b.end,
        labels: b.labels,
      });
    }
  }
  if (state.teamMeeting.active) {
    blocks.push({
      kind: 'meeting',
      locationId: '',
      locationLabel: 'Teammeeting',
      start: state.teamMeeting.start,
      end: state.teamMeeting.end,
      labels: ['Teammeeting'],
    });
  }
  return blocks;
}

/** Sortiert nach Beginn. Bereits abgedeckte Zeit zählt beim späteren Block nicht noch einmal. */
function countOverlapsOnce(blocks) {
  const sorted = [...blocks].sort((x, y) => x.start.localeCompare(y.start) || x.end.localeCompare(y.end));
  let coveredUntil = '00:00';
  return sorted.map((b) => {
    const overlap = b.start < coveredUntil && b.start < b.end;
    const hours = durationHours(overlap ? coveredUntil : b.start, b.end);
    if (b.end > coveredUntil) coveredUntil = b.end;
    return { ...b, hours, overlap };
  });
}

function sumHours(blocks) {
  return blocks.reduce((sum, b) => sum + b.hours, 0);
}

/** Hinweise, wenn eingetragene Zeit nicht oder nur teilweise zählt. */
export function dayHints(bd) {
  const hints = [];
  if (bd.blocks.some((b) => b.overlap)) {
    hints.push('Einsätze überschneiden sich. Die gemeinsame Zeit zählt nur einmal.');
  }
  if (bd.statusBlocks.length && bd.state.extraTimes.length) {
    hints.push(`Die unterrichtsfreie Arbeitszeit zählt nicht, weil ${bd.state.vacation ? 'Urlaub' : 'krank'} eingetragen ist.`);
  }
  return hints;
}

export function dayEntryDiffersFromStandard(iso, settingsVersions, dayEntry) {
  if (!dayEntry) return false;
  const empty = {
    locations: undefined,
    teamMeetingOverride: undefined,
    vacation: false,
    sick: false,
    note: '',
    extraTimes: [],
  };
  const stdOnly = resolveDayState(iso, settingsVersions, null);
  const withEntry = resolveDayState(iso, settingsVersions, dayEntry);

  if (dayEntry.vacation || dayEntry.sick) return true;
  if ((dayEntry.note ?? '').trim()) return true;
  if ((dayEntry.extraTimes ?? []).some((e) => e.start || e.end || e.note)) return true;
  if (dayEntry.teamMeetingOverride != null) {
    const stdTm = standardTeamMeeting(
      pickSettingsVersion(settingsVersions, iso),
      iso,
      holidays,
    ).active;
    if (dayEntry.teamMeetingOverride !== stdTm) return true;
  }
  const { start, end } = withEntry.teamMeeting;
  if (start !== stdOnly.teamMeeting.start || end !== stdOnly.teamMeeting.end) return true;
  for (const loc of LOCATIONS) {
    const ov = dayEntry.locations?.[loc.id];
    if (!ov) continue;
    const std = stdOnly.locations[loc.id];
    if (ov.active !== std.active) return true;
    if (ov.mode !== std.mode) return true;
    const ovIds = [...(ov.courseIds ?? [])].sort().join(',');
    const stdIds = [...(std.courseIds ?? [])].sort().join(',');
    if (ovIds !== stdIds) return true;
    if (padMapsDiffer(ov.paddingByCourse, std.paddingByCourse)) return true;
    if ((ov.paddingFullDay ?? null) !== (std.paddingFullDay ?? null)) return true;
  }
  return false;
}

export function pruneDayEntry(iso, settingsVersions, dayEntry) {
  if (!dayEntry) return null;
  if (!dayEntryDiffersFromStandard(iso, settingsVersions, dayEntry)) return null;
  return dayEntry;
}

export function monthWorkedDays(isoDays, settingsVersions, dayEntriesMap) {
  let hours = 0;
  for (const iso of isoDays) {
    const entry = dayEntriesMap.get(iso) ?? null;
    const bd = computeDayBreakdown(iso, settingsVersions, entry);
    hours += bd.totalWorkedHours + bd.totalStatusHours;
  }
  return hours;
}

export function collectUpcomingExtraShifts(settingsVersions, dayEntriesMap, fromIso, toIso) {
  const hints = [];
  let cur = fromIso;
  while (compareIso(cur, toIso) <= 0) {
    const entry = dayEntriesMap.get(cur);
    if (entry && hasNonStandardWork(cur, settingsVersions, entry)) {
      hints.push({ iso: cur, entry });
    }
    cur = addDays(cur, 1);
  }
  return hints;
}

function padMapsDiffer(a = {}, b = {}) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if ((a[k] ?? null) !== (b[k] ?? null)) return true;
  }
  return false;
}

function hasNonStandardWork(iso, settingsVersions, dayEntry) {
  if (!dayEntry || dayEntry.vacation || dayEntry.sick) return false;
  const std = resolveDayState(iso, settingsVersions, null);
  const cur = resolveDayState(iso, settingsVersions, dayEntry);
  if (dayEntry.extraTimes?.some(isValidExtra)) return true;
  for (const loc of LOCATIONS) {
    const a = std.locations[loc.id];
    const b = cur.locations[loc.id];
    if (b.active && (!a.active || b.mode !== a.mode)) return true;
    if (b.active && a.active && [...b.courseIds].sort().join() !== [...a.courseIds].sort().join()) {
      return true;
    }
  }
  if (dayEntry.teamMeetingOverride === true && !std.teamMeeting.active) return true;
  return false;
}
