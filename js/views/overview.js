import { EXTRA_LABEL, WEEKDAY_SHORT } from '../constants.js?v=30';
import {
  addDays,
  compareIso,
  daysInRange,
  formatDateShortDE,
  isoWeekday,
  lastOfMonth,
  monthKey,
  parseIso,
  todayIso,
  yearFromIso,
} from '../dateutil.js?v=30';
import { vacationQuota } from '../settings.js?v=30';
import { computeDayBreakdown, dayHints } from '../timecalc.js?v=30';
import {
  buildTimesheetPdf,
  openPdfPreview,
  rowsForPeriod,
  sharePdf,
} from '../pdf.js?v=30';
import { saveMonthStatus, getMonthStatus } from '../db.js?v=30';
import { shareBackupFile } from '../backup.js?v=30';

const LOC_ABBR = {
  germering: 'GER',
  groebenzell: 'GRÖ',
  graefelfing: 'GRF',
};

/** Aufgeklappte Bereiche bleiben offen, wenn man von einem Tag zurückkehrt. @type {Set<string>} */
const openSections = new Set();
let archiveSeen = false;

export function renderOverview(root, ctx) {
  const year = yearFromIso(todayIso());
  const archive = ctx.overviewSection === 'archiv';
  root.innerHTML = `
    <div class="hero">
      <nav class="subnav" aria-label="Übersicht Bereiche">
        <button type="button" class="chip" data-sec="jahr" aria-pressed="${!archive}">${year}</button>
        <button type="button" class="chip" data-sec="archiv" aria-pressed="${archive}">Archiv</button>
      </nav>
    </div>
    ${archive ? archiveHtml(ctx, year) : yearHtml(ctx, year)}
  `;
  if (!archive) bindPdfForm(root.querySelector('#pdf-form'), ctx);
  bindSections(root, ctx);
}

function yearHtml(ctx, year) {
  const months = listMonths(ctx, year);
  return `
    <section class="card">${vacationHtml(ctx, year)}</section>
    <details class="card" data-open="pdf"${openAttr('pdf')}>
      <summary><span class="sum-title">Stundenzettel erstellen</span></summary>
      <div id="pdf-form"></div>
    </details>
    <section class="card month-list">
      <div class="card-header">
        <span class="card-title">Arbeitsstunden</span>
        <span class="badge">${formatHoursShort(sumHours(months))}</span>
      </div>
      ${monthsHtml(months)}
    </section>`;
}

function archiveHtml(ctx, currentYear) {
  const years = archiveYears(ctx, currentYear);
  if (!years.length) {
    return '<div class="card"><p class="summary-line">Noch keine Vorjahre im Archiv.</p></div>';
  }
  if (!archiveSeen) {
    archiveSeen = true;
    openSections.add(`jahr-${years[0]}`);
  }
  return years
    .map((y) => {
      const months = listMonths(ctx, y);
      return `
      <details class="card" data-open="jahr-${y}"${openAttr(`jahr-${y}`)}>
        <summary>
          <span class="sum-title">${y}</span>
          <span class="badge">${formatHoursShort(sumHours(months))}</span>
        </summary>
        <div class="year-vacation">${vacationHtml(ctx, y)}</div>
        <div class="month-list">${monthsHtml(months)}</div>
      </details>`;
    })
    .join('');
}

function openAttr(key) {
  return openSections.has(key) ? ' open' : '';
}

function sumHours(months) {
  return months.reduce((sum, m) => sum + m.hours, 0);
}

function previousMonthStart() {
  return `${monthKey(addDays(`${monthKey(todayIso())}-01`, -1))}-01`;
}

/** Der Vormonat wird angeboten, solange er erfasst und noch nicht abgegeben ist. */
function prevMonthOpen(ctx) {
  const mk = monthKey(previousMonthStart());
  const tracking = ctx.profile.trackingStart || todayIso();
  return mk >= monthKey(tracking) && !ctx.monthStatusMap.get(mk)?.submitted;
}

function monthName(iso) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { month: 'long' });
}

function bindPdfForm(root, ctx) {
  const now = todayIso();
  const mk = monthKey(now);
  const start = `${mk}-01`;
  const end = lastOfMonth(now);
  const prevFirst = previousMonthStart();
  root.innerHTML = `
      <div class="row">
        <div class="field">
          <label for="pdf-start">Von</label>
          <input type="date" id="pdf-start" value="${start}">
        </div>
        <div class="field">
          <label for="pdf-end">Bis</label>
          <input type="date" id="pdf-end" value="${end}">
        </div>
      </div>
      <p class="summary-line">
        <span data-prev-month ${prevMonthOpen(ctx) ? '' : 'hidden'}><button type="button" class="linkish" data-preset="${prevFirst}">${monthName(prevFirst)}</button> · </span>
        <button type="button" class="linkish" data-preset="${start}">${monthName(start)}</button>
      </p>
      <label>Unterschrift (Pflichtfeld)</label>
      <canvas class="sig" id="sig-canvas" width="400" height="120"></canvas>
      <p class="field-error" id="sig-error" role="alert" hidden>Bitte zuerst unterschreiben. Ohne Unterschrift wird kein Stundenzettel erstellt.</p>
      <button type="button" class="btn ghost btn-block" id="sig-clear">Unterschrift löschen</button>
      <button type="button" class="btn btn-block" id="pdf-create">Erstellen und teilen</button>
  `;

  const canvas = root.querySelector('#sig-canvas');
  initSignature(canvas);
  const sigError = root.querySelector('#sig-error');
  for (const type of ['mousedown', 'touchstart']) {
    canvas.addEventListener(type, () => {
      sigError.hidden = true;
    }, { passive: true });
  }

  const snapPdfRange = (iso) => {
    const first = `${monthKey(iso || todayIso())}-01`;
    root.querySelector('#pdf-start').value = first;
    root.querySelector('#pdf-end').value = lastOfMonth(first);
  };

  root.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => snapPdfRange(btn.dataset.preset));
  });
  root.querySelector('#pdf-start')?.addEventListener('change', (e) => {
    snapPdfRange(e.target.value || todayIso());
  });
  root.querySelector('#sig-clear')?.addEventListener('click', () => {
    const c = root.querySelector('#sig-canvas');
    const cx = c.getContext('2d');
    cx.clearRect(0, 0, c.width, c.height);
  });

  root.querySelector('#pdf-create')?.addEventListener('click', async () => {
    if (isCanvasBlank(canvas)) {
      sigError.hidden = false;
      canvas.scrollIntoView({ block: 'center' });
      return;
    }
    const rawStart = root.querySelector('#pdf-start').value || todayIso();
    const startIso = `${monthKey(rawStart)}-01`;
    const monthLast = lastOfMonth(startIso);
    let endIso = root.querySelector('#pdf-end').value || monthLast;
    if (endIso < startIso || monthKey(endIso) !== monthKey(startIso)) endIso = monthLast;
    const { trackingStart } = ctx.profile;
    const days = daysInRange(compareIso(startIso, trackingStart) < 0 ? trackingStart : startIso, endIso);
    const { rows, sumWorked, sumVacation, sumSick } = rowsForPeriod(
      days,
      ctx.settingsVersions,
      ctx.dayEntriesMap,
    );
    const doc = buildTimesheetPdf({
      employeeName: ctx.profile.name,
      monthLabel: monthKey(startIso),
      periodStart: startIso,
      periodEnd: endIso,
      rows,
      sumWorked,
      sumVacation,
      sumSick,
      signatureDataUrl: canvas.toDataURL('image/png'),
    });
    openPdfPreview(doc);
    await sharePdf(doc, `Stundenzettel-${monthKey(startIso)}.pdf`);
  });
}

function monthsHtml(months) {
  return (
    months
      .map(
        (m) => `
          <details data-month="${m.key}" data-open="${m.key}"${openAttr(m.key)}>
            <summary>
              <span class="sum-title">${m.label}</span>
              <span class="check-ok" data-check role="img" aria-label="abgegeben" ${m.submitted ? '' : 'hidden'}>✓</span>
              <span class="badge">${formatHoursShort(m.hours)}</span>
            </summary>
            <div class="month-submitted">
              <div class="switch">
                <label for="sub-${m.key}">Stundenzettel abgegeben</label>
                <input type="checkbox" id="sub-${m.key}" data-submitted ${m.submitted ? 'checked' : ''}>
              </div>
            </div>
            ${m.days.map((d) => renderDayBlock(d)).join('')}
          </details>`,
      )
      .join('') || '<p class="summary-line">Noch keine Monate im Erfassungszeitraum.</p>'
  );
}

function bindSections(root, ctx) {
  root.querySelectorAll('details[data-open]').forEach((det) => {
    det.addEventListener('toggle', () => {
      if (det.open) openSections.add(det.dataset.open);
      else openSections.delete(det.dataset.open);
    });
  });

  root.querySelectorAll('[data-expand]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const article = btn.closest('.month-day');
      const detail = article?.querySelector('.day-detail');
      if (!detail) return;
      const open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      detail.hidden = open;
    });
  });

  root.querySelectorAll('[data-submitted]').forEach((input) => {
    input.addEventListener('click', (ev) => ev.stopPropagation());
    input.addEventListener('change', (ev) => {
      ev.stopPropagation();
      void onSubmittedChange(ev.target, ctx);
    });
  });
}

async function onSubmittedChange(input, ctx) {
  const det = input.closest('details[data-month]');
  if (!det) return;
  const month = det.dataset.month;
  const submitted = input.checked;
  const prev = (await getMonthStatus(month)) ?? { month, submitted: false, backupDoneAt: null };

  await saveMonthStatus({
    month,
    submitted,
    backupDoneAt: prev.backupDoneAt ?? null,
  });
  ctx.monthStatusMap.set(month, { month, submitted, backupDoneAt: prev.backupDoneAt ?? null });

  const check = det.querySelector('[data-check]');
  if (check) check.hidden = !submitted;
  const prevLink = document.querySelector('#pdf-form [data-prev-month]');
  if (prevLink) prevLink.hidden = !prevMonthOpen(ctx);

  if (submitted && !prev.backupDoneAt) {
    const want = confirm('Monats-Backup erstellen und teilen?');
    if (want) {
      const done = await shareBackupFile(month, '');
      if (!done) return;
      await saveMonthStatus({
        month,
        submitted: true,
        backupDoneAt: new Date().toISOString(),
      });
      ctx.monthStatusMap.set(month, {
        month,
        submitted: true,
        backupDoneAt: new Date().toISOString(),
      });
    }
  }
}

function renderDayBlock(day) {
  const { iso, hours, timeLines, infoRows } = day;
  const wd = WEEKDAY_SHORT[isoWeekday(parseIso(iso))] || '';
  const head = `${wd} ${formatDateShortDE(iso)} - ${formatHoursShort(hours)}`;
  const times = timeLines
    .map(
      (l) =>
        `<div class="time-line"><span class="time-abbr">${escapeHtml(l.abbr)}</span><span>${l.start} - ${l.end}</span></div>`,
    )
    .join('');
  const table =
    infoRows.length > 0
      ? `<table class="day-info">${infoRows
          .map(
            (r) =>
              `<tr><th>${escapeHtml(r.label)}</th><td>${escapeHtml(r.value)}</td></tr>`,
          )
          .join('')}</table>`
      : '';
  const hasDetail = timeLines.length > 0 || infoRows.length > 0;
  return `
    <article class="month-day">
      <div class="day-row">
        <button type="button" class="linkish day-head mono" data-goto="${iso}">${escapeHtml(head)}</button>
        ${
          hasDetail
            ? `<button type="button" class="expand-btn" data-expand aria-expanded="false" aria-label="Details einblenden">›</button>`
            : ''
        }
      </div>
      ${
        hasDetail
          ? `<div class="day-detail" hidden>
        ${times ? `<div class="day-locs mono">${times}</div>` : ''}
        ${table}
      </div>`
          : ''
      }
    </article>`;
}

function buildDayOverview(iso, ctx) {
  const entry = ctx.dayEntriesMap.get(iso) ?? null;
  const bd = computeDayBreakdown(iso, ctx.settingsVersions, entry);
  const hours = bd.totalWorkedHours + bd.totalStatusHours;
  const { timeLines, infoRows } = breakdownDisplay(bd);
  return { iso, hours, timeLines, infoRows };
}

function breakdownDisplay(bd) {
  const infoRows = [];
  if (bd.state.vacation) {
    infoRows.push({ label: 'Status', value: 'Urlaub' });
  } else if (bd.state.sick) {
    infoRows.push({ label: 'Status', value: 'krank' });
  }

  const timeLines = [];
  for (const b of bd.blocks) {
    if (b.kind === 'work' && b.locationId) {
      timeLines.push({ abbr: LOC_ABBR[b.locationId] ?? '', start: b.start, end: b.end });
    } else if (b.kind === 'meeting') {
      timeLines.push({ abbr: 'TM', start: b.start, end: b.end });
    } else if (b.kind === 'extra') {
      timeLines.push({ abbr: 'UFA', start: b.start, end: b.end });
      const note = b.locationLabel && b.locationLabel !== EXTRA_LABEL ? b.locationLabel : '';
      if (note) infoRows.push({ label: 'Unterrichtsfrei', value: note });
    }
  }

  timeLines.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));

  if (bd.state.note) {
    infoRows.push({ label: 'Notiz', value: bd.state.note });
  }

  for (const text of dayHints(bd)) infoRows.push({ label: 'Hinweis', value: text });

  return { timeLines, infoRows };
}

function vacationHtml(ctx, year) {
  const quota = vacationQuota(ctx.profile, year);
  const today = todayIso();
  const days = vacationDaysList(ctx, year);
  const taken = days.filter((iso) => compareIso(iso, today) <= 0).length;
  const share = quota > 0 ? Math.min(100, (taken / quota) * 100) : 0;
  return `
    <div class="card-header">
      <span class="card-title">Urlaub</span>
      <span class="badge">${taken}/${quota}</span>
    </div>
    <div class="meter" aria-hidden="true"><span style="width:${share}%"></span></div>
    ${
      days.length
        ? `<ul class="day-chips">${days
            .map((iso) => {
              const wd = WEEKDAY_SHORT[isoWeekday(parseIso(iso))] || '';
              const planned = compareIso(iso, today) > 0;
              return `<li><button type="button" class="day-chip mono" data-goto="${iso}">${wd} ${formatDateShortDE(iso).slice(0, 6)}${planned ? ' <small>geplant</small>' : ''}</button></li>`;
            })
            .join('')}</ul>`
        : '<p class="summary-line">Keine Urlaubstage eingetragen.</p>'
    }`;
}

/** Monate eines Jahres ab Beginn der Erfassung bis heute, neuester zuerst. */
function listMonths(ctx, year) {
  const today = todayIso();
  const tracking = ctx.profile.trackingStart || today;
  const start = compareIso(tracking, `${year}-01-01`) > 0 ? tracking : `${year}-01-01`;
  const end = compareIso(today, `${year}-12-31`) < 0 ? today : `${year}-12-31`;
  const months = [];
  let cursor = `${monthKey(start)}-01`;
  while (compareIso(cursor, end) <= 0) {
    const mk = monthKey(cursor);
    const days = daysInRange(compareIso(cursor, start) < 0 ? start : cursor, lastOfMonth(cursor));
    const daySummaries = days
      .map((iso) => buildDayOverview(iso, ctx))
      .filter(
        (d) => d.hours > 0 || d.timeLines.length > 0 || d.infoRows.length > 0 || ctx.dayEntriesMap.has(d.iso),
      );
    months.push({
      key: mk,
      label: monthName(cursor),
      hours: daySummaries.reduce((sum, d) => sum + d.hours, 0),
      days: daySummaries,
      submitted: !!ctx.monthStatusMap.get(mk)?.submitted,
    });
    cursor = addDays(lastOfMonth(cursor), 1);
  }
  return months.reverse();
}

function formatHoursShort(h) {
  const rounded = Math.round(h * 100) / 100;
  if (Math.abs(rounded - Math.round(rounded)) < 0.001) {
    return `${Math.round(rounded)} h`;
  }
  return `${rounded.toFixed(2).replace('.', ',')} h`;
}

function archiveYears(ctx, currentYear) {
  const years = [];
  for (let y = currentYear - 1; y >= yearFromIso(ctx.profile.trackingStart || todayIso()); y -= 1) years.push(y);
  return years;
}

function vacationDaysList(ctx, year) {
  const out = [];
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  if (compareIso(ctx.profile.trackingStart, end) > 0) return out;
  let cur = compareIso(start, ctx.profile.trackingStart) < 0 ? ctx.profile.trackingStart : start;
  while (compareIso(cur, end) <= 0) {
    const entry = ctx.dayEntriesMap.get(cur);
    if (entry?.vacation && !out.includes(cur)) out.push(cur);
    cur = addDays(cur, 1);
  }
  return out.sort();
}

function initSignature(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 2;
  let drawing = false;
  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    const t = e.touches?.[0] ?? e;
    return {
      x: ((t.clientX - r.left) / r.width) * canvas.width,
      y: ((t.clientY - r.top) / r.height) * canvas.height,
    };
  };
  const start = (e) => {
    drawing = true;
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    e.preventDefault();
  };
  const move = (e) => {
    if (!drawing) return;
    const p = pos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    e.preventDefault();
  };
  const end = () => {
    drawing = false;
  };
  canvas.addEventListener('mousedown', start);
  canvas.addEventListener('mousemove', move);
  canvas.addEventListener('mouseup', end);
  canvas.addEventListener('touchstart', start, { passive: false });
  canvas.addEventListener('touchmove', move, { passive: false });
  canvas.addEventListener('touchend', end);
}

function isCanvasBlank(canvas) {
  const ctx = canvas.getContext('2d');
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 0) return false;
  }
  return true;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;');
}
