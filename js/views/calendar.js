import { EXTRA_LABEL, LOCATIONS, MAX_EXTRA_TIMES, DEFAULT_PADDING_MINUTES } from '../constants.js?v=30';
import { formatDateDE, todayIso } from '../dateutil.js?v=30';
import { coursesForLocationDay } from '../data/schedules.js?v=30';
import { dayAnnotation } from '../data/holidays.js?v=30';
import { deleteDayEntry, saveDayEntry } from '../db.js?v=30';
import { assignmentForDay, parsePadding } from '../settings.js?v=30';
import { computeDayBreakdown, dayHints, isValidExtra, pruneDayEntry, resolveDayState } from '../timecalc.js?v=30';

const PENCIL =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4.5L16.5 4 20 7.5 8.5 19z"/><path d="M14 6.5l3.5 3.5"/></svg>';

export function renderCalendar(root, ctx) {
  const iso = ctx.routeDate || todayIso();
  const ann = dayAnnotation(iso);
  const bd = computeDayBreakdown(iso, ctx.settingsVersions, ctx.dayEntry);
  const state = bd.state;

  root.innerHTML = `
  <div class="hero">
  <div class="day-nav">
    <button type="button" class="btn ghost" data-action="prev-day" aria-label="Vorheriger Tag">‹</button>
    <input type="date" id="day-picker" value="${iso}" aria-label="Datum">
    <button type="button" class="btn ghost" data-action="next-day" aria-label="Nächster Tag">›</button>
  </div>
  <h1>${formatDateDE(iso)}</h1>
  <p class="summary-line mono" data-day-sum>Tagessumme: <strong>${bd.totalWorkedHours.toFixed(2).replace('.', ',')} h</strong> gearbeitet${
    bd.totalStatusHours > 0
      ? ` · ${bd.totalStatusHours.toFixed(2).replace('.', ',')} h Urlaub/krank (Soll)`
      : ''
  }</p>
  <p class="day-hint" data-day-hint role="status" ${dayHints(bd).length ? '' : 'hidden'}>${dayHints(bd).join(' ')}</p>
  ${ann ? `<p class="pill">${ann.label}</p>` : ''}
  </div>
  ${renderLocations(iso, state, resolveDayState(iso, ctx.settingsVersions, null))}
  ${renderTeamMeeting(state)}
  ${renderExtraTimes(ctx.dayEntry?.extraTimes)}
  <div class="card">
    <div class="switch"><label for="day-vacation">Urlaub</label><input type="checkbox" id="day-vacation" data-field="vacation" ${state.vacation ? 'checked' : ''}></div>
    <div class="switch"><label for="day-sick">Krank</label><input type="checkbox" id="day-sick" data-field="sick" ${state.sick ? 'checked' : ''}></div>
    <div class="field">
      <label for="day-note">Notiz</label>
      <textarea id="day-note" data-field="note">${escapeHtml(state.note)}</textarea>
    </div>
  </div>
  `;

  bindCalendar(root, ctx, iso);
}

/**
 * Minuten vor/nach als Text mit Stift; das Feld erscheint erst beim Bearbeiten.
 * Leer bedeutet im Feld: Es gilt der allgemeine Wert aus den Einstellungen.
 */
function paddingHtml(attrs, value, std, general) {
  const fallback = std ?? general;
  return `
              <div class="pad-edit" data-pad>
                <button type="button" class="pad-show" data-pad-open aria-label="Minuten vor und nach dem Unterricht ändern">
                  <span>+ <span data-pad-text>${value ?? fallback}</span> Min vor/nach</span>${PENCIL}
                </button>
                <label class="karenz-mini" hidden>+ Min vor/nach
                  <input type="number" inputmode="numeric" ${attrs} min="0" max="60" data-std="${std ?? ''}" data-fallback="${fallback}" value="${value ?? ''}">
                </label>
              </div>`;
}

function renderLocations(iso, state, stdState) {
  const wd = new Date(iso + 'T12:00:00').getDay();
  const isoWd = wd === 0 ? 7 : wd;
  const defaultPad = state.padding ?? DEFAULT_PADDING_MINUTES;
  return LOCATIONS.map((loc) => {
    const ls = state.locations[loc.id];
    const std = stdState.locations[loc.id];
    const courses = coursesForLocationDay(loc.id, isoWd);
    const active = !!ls.active && ls.mode !== 'none';
    const fullDay = active && ls.mode === 'full';
    const inactiveClass = active ? '' : ' inactive';
    return `
      <section class="card${inactiveClass}" data-location="${loc.id}">
        <div class="switch">
          <label class="card-title" for="loc-${loc.id}">${loc.label}</label>
          <input type="checkbox" id="loc-${loc.id}" data-loc-active ${active ? 'checked' : ''} ${courses.length ? '' : 'disabled'}>
        </div>
        ${
          courses.length
            ? `<div class="loc-details" data-loc-details ${active ? '' : 'hidden'}>
          <ul class="course-list">
            <li>
              <label class="course-pick">
                <input type="checkbox" data-asn-full ${fullDay ? 'checked' : ''}>
                Ganzer Tag
              </label>
              ${paddingHtml('data-day-padding-full', ls.paddingFullDay, std.paddingFullDay, defaultPad)}
            </li>
          </ul>
          <ul class="course-list" data-hour-table ${fullDay ? 'hidden' : ''}>
            ${courses
              .map((c) => {
                const checked = !fullDay && (ls.courseIds ?? []).includes(c.id);
                return `
            <li>
              <label class="course-pick">
                <input type="checkbox" data-course="${c.id}" ${checked ? 'checked' : ''}>
                <span class="course-text"><b>${c.start}–${c.end}</b>${escapeHtml(c.title)}</span>
              </label>
              ${paddingHtml(`data-day-padding data-course="${c.id}"`, ls.paddingByCourse?.[c.id], std.paddingByCourse?.[c.id], defaultPad)}
            </li>`;
              })
              .join('')}
          </ul>
        </div>`
            : '<p class="summary-line">Kein Unterricht an diesem Wochentag.</p>'
        }
      </section>`;
  }).join('');
}

function renderTeamMeeting(state) {
  const tm = state.teamMeeting;
  if (!tm.scheduled && !tm.active) return '';
  return `
    <div class="card" id="tm-card">
      <div class="switch">
        <label class="card-title" for="day-tm">Teammeeting</label>
        <input type="checkbox" id="day-tm" data-field="teamMeeting" ${tm.active ? 'checked' : ''}>
      </div>
      <div data-tm-fields ${tm.active ? '' : 'hidden'}>
        <div class="row">
          <div class="field"><label for="day-tm-start">Beginn</label>
          <input type="time" id="day-tm-start" value="${tm.start}"></div>
          <div class="field"><label for="day-tm-end">Ende</label>
          <input type="time" id="day-tm-end" value="${tm.end}"></div>
        </div>
        <p class="field-error" data-tm-error role="status" hidden></p>
      </div>
    </div>`;
}

function extraError(t) {
  if (isValidExtra(t) || (!t.start && !t.end && !t.note)) return '';
  if (!t.start || !t.end) return 'Zählt erst mit Beginn und Ende.';
  return 'Das Ende muss nach dem Beginn liegen. Diese Zeit zählt nicht.';
}

function extraSlotHtml(t = { start: '', end: '', note: '' }) {
  return `
    <div class="extra-slot">
      <div class="row">
        <input type="time" data-extra-start value="${t.start || ''}" aria-label="Beginn">
        <input type="time" data-extra-end value="${t.end || ''}" aria-label="Ende">
        <button type="button" class="btn ghost extra-remove" data-extra-remove aria-label="Entfernen">×</button>
      </div>
      <input type="text" data-extra-note placeholder="Vermerk" aria-label="Vermerk" value="${escapeHtml(t.note || '')}">
      <p class="field-error" data-extra-error role="status" ${extraError(t) ? '' : 'hidden'}>${extraError(t)}</p>
    </div>`;
}

function renderExtraTimes(times) {
  const filled = (times || []).filter((e) => e?.start || e?.end || e?.note);
  const canAdd = filled.length < MAX_EXTRA_TIMES;
  return `
    <div class="card" id="extra-card">
      <div class="card-header">
        <strong>${EXTRA_LABEL}</strong>
        <button type="button" class="btn extra-add" data-extra-add ${canAdd ? '' : 'disabled'} aria-label="${EXTRA_LABEL} hinzufügen">+</button>
      </div>
      <div data-extra-list>${filled.map((t) => extraSlotHtml(t)).join('')}</div>
    </div>`;
}

function bindCalendar(root, ctx, iso) {
  root.querySelector('#day-picker')?.addEventListener('change', (e) => {
    const value = e.target.value;
    if (value) ctx.navigate(value);
  });

  const persist = () => persistDay(root, ctx, iso);

  root.querySelectorAll('[data-field]').forEach((el) => {
    el.addEventListener('change', persist);
  });
  root.querySelector('#day-note')?.addEventListener('blur', persist);

  root.querySelectorAll('[data-location]').forEach((section) => {
    section.querySelector('[data-loc-active]')?.addEventListener('change', (e) => {
      const on = e.target.checked;
      const details = section.querySelector('[data-loc-details]');
      if (details) details.hidden = !on;
      section.classList.toggle('inactive', !on);
      if (on) {
        const full = section.querySelector('[data-asn-full]');
        if (full) full.checked = false;
        const table = section.querySelector('[data-hour-table]');
        if (table) table.hidden = false;
      }
      persist();
    });
    section.querySelector('[data-asn-full]')?.addEventListener('change', (e) => {
      const table = section.querySelector('[data-hour-table]');
      if (table) table.hidden = e.target.checked;
      persist();
    });
    section.querySelectorAll('[data-course]').forEach((cb) => {
      cb.addEventListener('change', persist);
    });
    section.querySelectorAll('[data-pad]').forEach((box) => bindPadding(box, persist));
  });

  bindTeamMeeting(root, ctx, iso, persist);

  bindExtraCard(root, persist);
}

function bindPadding(box, persist) {
  const open = box.querySelector('[data-pad-open]');
  const label = box.querySelector('label');
  const inp = box.querySelector('input');
  const fallback = Number(inp.dataset.fallback);
  const current = () => parsePadding(inp.value) ?? fallback;
  open.addEventListener('click', () => {
    inp.value = current();
    open.hidden = true;
    label.hidden = false;
    inp.focus();
    inp.select();
  });
  // Schon beim Tippen sichern: iOS verlässt das Feld beim Antippen eines Menüpunkts nicht
  inp.addEventListener('input', persist);
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') inp.blur();
  });
  inp.addEventListener('blur', () => {
    const n = current();
    // Unveränderte Werte nicht am Tag festschreiben, sonst folgen sie den Einstellungen nicht mehr
    inp.value = n === fallback ? inp.dataset.std : n;
    box.querySelector('[data-pad-text]').textContent = n;
    label.hidden = true;
    open.hidden = false;
    persist();
  });
}

function readTeamMeetingTime(root) {
  return {
    start: root.querySelector('#day-tm-start')?.value || '',
    end: root.querySelector('#day-tm-end')?.value || '',
  };
}

function bindTeamMeeting(root, ctx, iso, persist) {
  const card = root.querySelector('#tm-card');
  if (!card) return;
  const std = resolveDayState(iso, ctx.settingsVersions, null).teamMeeting;
  card.querySelector('#day-tm').addEventListener('change', (e) => {
    card.querySelector('[data-tm-fields]').hidden = !e.target.checked;
  });
  card.querySelectorAll('input[type="time"]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const error = card.querySelector('[data-tm-error]');
      error.hidden = isValidExtra(readTeamMeetingTime(root));
      error.textContent = `Das Ende muss nach dem Beginn liegen. Bis dahin zählt ${std.start}–${std.end}.`;
      persist();
    });
  });
}

function bindExtraCard(root, persist) {
  const card = root.querySelector('#extra-card');
  if (!card) return;
  card.querySelector('[data-extra-add]')?.addEventListener('click', () => {
    const list = card.querySelector('[data-extra-list]');
    const count = list.querySelectorAll('.extra-slot').length;
    if (count >= MAX_EXTRA_TIMES) return;
    list.insertAdjacentHTML('beforeend', extraSlotHtml());
    bindExtraSlot(list.lastElementChild, persist);
    const add = card.querySelector('[data-extra-add]');
    if (list.querySelectorAll('.extra-slot').length >= MAX_EXTRA_TIMES && add) add.disabled = true;
  });
  card.querySelectorAll('.extra-slot').forEach((slot) => bindExtraSlot(slot, persist));
}

function bindExtraSlot(slot, persist) {
  slot.querySelectorAll('input').forEach((inp) =>
    inp.addEventListener('change', () => {
      const text = extraError(readExtraSlot(slot));
      const box = slot.querySelector('[data-extra-error]');
      box.textContent = text;
      box.hidden = !text;
      persist();
    }),
  );
  slot.querySelector('[data-extra-remove]')?.addEventListener('click', () => {
    const card = slot.closest('#extra-card');
    slot.remove();
    const add = card?.querySelector('[data-extra-add]');
    if (add) add.disabled = false;
    persist();
  });
}

function readExtraSlot(slot) {
  return {
    start: slot.querySelector('[data-extra-start]')?.value || '',
    end: slot.querySelector('[data-extra-end]')?.value || '',
    note: slot.querySelector('[data-extra-note]')?.value || '',
  };
}

async function persistDay(root, ctx, iso) {
  const entry = collectEntry(root, iso, ctx);
  const pruned = pruneDayEntry(iso, ctx.settingsVersions, entry);
  if (pruned) await saveDayEntry(pruned);
  else await deleteDayEntry(iso);
  const fresh = await ctx.reload(false);
  // Inzwischen wurde ein anderer Tag geöffnet, dessen Summe hier nicht überschrieben werden darf
  if (fresh.routeDate !== iso) return;
  const bd = computeDayBreakdown(iso, fresh.settingsVersions, fresh.dayEntry);
  const hint = root.querySelector('[data-day-hint]');
  if (hint) {
    hint.textContent = dayHints(bd).join(' ');
    hint.hidden = !hint.textContent;
  }
  const sum = root.querySelector('[data-day-sum]');
  if (sum) {
    sum.innerHTML = `Tagessumme: <strong>${bd.totalWorkedHours.toFixed(2).replace('.', ',')} h</strong> gearbeitet${
      bd.totalStatusHours > 0
        ? ` · ${bd.totalStatusHours.toFixed(2).replace('.', ',')} h Urlaub/krank (Soll)`
        : ''
    }`;
  }
}

function collectEntry(root, iso, ctx) {
  const base = resolveDayState(iso, ctx.settingsVersions, null);
  const settings = base.settings;
  const wd = new Date(iso + 'T12:00:00').getDay();
  const isoWd = wd === 0 ? 7 : wd;
  const asnDay = assignmentForDay(settings, isoWd);
  /** @type {Record<string, object>} */
  const locations = {};

  root.querySelectorAll('[data-location]').forEach((section) => {
    const locId = section.dataset.location;
    const locOn = !!section.querySelector('[data-loc-active]')?.checked;
    const fullDay = !!section.querySelector('[data-asn-full]')?.checked;
    const courseIds = [];
    if (locOn && !fullDay) {
      section.querySelectorAll('[data-course]:checked').forEach((cb) => {
        courseIds.push(cb.dataset.course);
      });
    }
    const paddingByCourse = {};
    section.querySelectorAll('[data-day-padding]').forEach((inp) => {
      const n = parsePadding(inp.value);
      if (n !== null) paddingByCourse[inp.dataset.course] = n;
    });
    const paddingFullDay = parsePadding(section.querySelector('[data-day-padding-full]')?.value);
    const mode = !locOn ? 'none' : fullDay ? 'full' : 'partial';
    const std = base.locations[locId];
    const stdAsn = asnDay[locId] ?? {};
    const activeN = locOn;
    const padFull =
      Number.isFinite(paddingFullDay) ? paddingFullDay : null;
    const stdPadFull = Number.isFinite(std.paddingFullDay) ? std.paddingFullDay : null;
    const courseDiff =
      mode === 'partial' &&
      [...courseIds].sort().join() !== [...(std.courseIds ?? [])].sort().join();
    const padDiff = padMapsDiffer(paddingByCourse, std.paddingByCourse ?? stdAsn.paddingByCourse ?? {});
    const fullPadDiff = padFull !== stdPadFull;
    if (activeN !== std.active || mode !== std.mode || courseDiff || padDiff || fullPadDiff) {
      locations[locId] = {
        active: activeN,
        mode,
        courseIds,
        paddingByCourse,
        paddingFullDay: padFull,
      };
    }
  });

  const vacation = root.querySelector('[data-field="vacation"]')?.checked ?? false;
  const sick = root.querySelector('[data-field="sick"]')?.checked ?? false;
  const note = root.querySelector('#day-note')?.value ?? '';
  const tmEl = root.querySelector('[data-field="teamMeeting"]');
  let teamMeetingOverride;
  let teamMeetingTime;
  if (tmEl) {
    const want = tmEl.checked;
    const std = base.teamMeeting.active;
    if (want !== std) teamMeetingOverride = want;
    const time = readTeamMeetingTime(root);
    const changed = time.start !== base.teamMeeting.start || time.end !== base.teamMeeting.end;
    if (want && changed && isValidExtra(time)) teamMeetingTime = time;
  }

  const extraTimes = [];
  root.querySelectorAll('.extra-slot').forEach((slot) => {
    extraTimes.push(readExtraSlot(slot));
  });

  const entry = { date: iso };
  if (Object.keys(locations).length) entry.locations = locations;
  if (vacation) entry.vacation = true;
  if (sick) entry.sick = true;
  if (note.trim()) entry.note = note.trim();
  if (teamMeetingOverride !== undefined) entry.teamMeetingOverride = teamMeetingOverride;
  if (teamMeetingTime) entry.teamMeetingTime = teamMeetingTime;
  if (extraTimes.some((e) => e.start || e.end || e.note)) entry.extraTimes = extraTimes;

  return entry;
}

function padMapsDiffer(a = {}, b = {}) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if ((a[k] ?? null) !== (b[k] ?? null)) return true;
  }
  return false;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}