import { LOCATIONS, WEEKDAY_LABELS, DEFAULT_PADDING_MINUTES, MAX_LOCAL_BACKUPS } from '../constants.js?v=31';
import {
  earliestGueltigAb,
  needsGueltigAbPicker,
  createSettingsVersion,
  assignmentForDay,
  emptyAssignments,
  planVersionSave,
  pickSettingsVersion,
  describeVersionChanges,
  freezePastQuotas,
  parsePadding,
} from '../settings.js?v=31';
import { addDays, formatDateShortDE, monthKey, todayIso } from '../dateutil.js?v=31';
import { coursesForLocationDay } from '../data/schedules.js?v=31';
import { SCHEDULE_VERSION } from '../data/schedules.js?v=31';
import { saveProfile, saveSettingsVersion, deleteSettingsVersion, getLocalBackups } from '../db.js?v=31';
import { shareBackupFile, shareLocalBackup, monthTitle, summarizeBackup, parseBackupFile, restoreBackup } from '../backup.js?v=31';
import { requestHintPermission } from '../notify.js?v=31';

export async function renderSettings(root, ctx) {
  const localBackups = await getLocalBackups().catch(() => []);
  const profile = ctx.profile;
  const settings = ctx.currentSettings;
  const showGueltig = needsGueltigAbPicker(profile, ctx.hasTrackedData, settings);
  const gueltigDefault = showGueltig ? earliestGueltigAb() : settings.gueltigAb;
  const planned = ctx.settingsVersions
    .map((v) => v.gueltigAb)
    .filter((iso) => iso > todayIso())
    .sort();

  root.innerHTML = `
    <div class="hero">
      <h1>Einstellungen</h1>
      <p class="day-hint">Änderungen werden erst wirksam, wenn du sie unten mit „Einstellungen speichern“ gespeichert hast.</p>
    </div>
    <div id="settings-form">
    <div class="card">
      <div class="field"><label for="set-name">Name</label>
      <input id="set-name" type="text" autocomplete="name" value="${escapeAttr(profile.name)}"></div>
      <div class="field"><label for="set-start">Beginn Zeiterfassung</label>
      <input id="set-start" type="date" value="${profile.trackingStart}"></div>
      <div class="field">
        <label for="set-vacation">Urlaubstage pro Jahr</label>
        <input id="set-vacation" type="number" min="0" max="40" value="${profile.vacationDaysPerYear}">
      </div>
      <div class="field">
        <label for="set-hint-days">Vorlauf für außerplanmäßige Einsätze (Tage)</label>
        <input id="set-hint-days" type="number" min="0" max="30" value="${profile.hintLeadDays ?? 3}">
      </div>
      <div class="switch">
        <label for="set-hint">Sperrbildschirm und Zahl am Home-Bildschirm-Icon</label>
        <input type="checkbox" id="set-hint" ${profile.hintEnabled ? 'checked' : ''}>
      </div>
      <p class="summary-line">Nur wenn die App auf dem Home-Bildschirm liegt. Mitteilung und Zahl werden beim Öffnen der App aktualisiert, nicht bei geschlossener App. Ohne Netz funktioniert die App, sobald sie einmal geladen wurde.</p>
      <div class="field">
        <label for="set-padding">+ Min vor/nach Unterricht</label>
        <input id="set-padding" type="number" min="0" max="60" value="${settings.paddingMinutes ?? DEFAULT_PADDING_MINUTES}">
      </div>
    </div>

    <h2>Regelmäßige Einsätze</h2>
    ${WEEKDAY_LABELS.slice(1, 6)
      .map((label, i) => renderWeekdayBlock(i + 1, label, settings))
      .join('')}

    <div class="card">
      <div class="switch">
        <label for="set-tm">Regelmäßige Teilnahme am Teammeeting</label>
        <input type="checkbox" id="set-tm" ${settings.teamMeeting.enabled ? 'checked' : ''}>
      </div>
      <div id="tm-fields" ${settings.teamMeeting.enabled ? '' : 'hidden'}>
        <div class="field">
          <label for="set-tm-day">Wochentag</label>
          <select id="set-tm-day">
            ${WEEKDAY_LABELS.slice(1, 8)
              .map(
                (l, idx) =>
                  `<option value="${idx + 1}" ${
                    settings.teamMeeting.weekday === idx + 1 ? 'selected' : ''
                  }>${l}</option>`,
              )
              .join('')}
          </select>
        </div>
        <div class="row">
          <div class="field"><label for="set-tm-start">Beginn</label>
          <input type="time" id="set-tm-start" value="${settings.teamMeeting.start}"></div>
          <div class="field"><label for="set-tm-end">Ende</label>
          <input type="time" id="set-tm-end" value="${settings.teamMeeting.end}"></div>
        </div>
      </div>
    </div>

    ${
      showGueltig
        ? `<div class="card" id="gueltig-card">
      <label for="set-gueltig">Änderungen gültig ab</label>
      <input type="date" id="set-gueltig" min="${earliestGueltigAb()}" value="${gueltigDefault}">
      <p class="summary-line">Gilt nicht rückwirkend für abgeschlossene Monate.</p>
    </div>`
        : ''
    }
    ${
      planned.length
        ? `<p class="summary-line">Oben stehen die heute gültigen Werte.</p>
    ${planned.map((iso) => renderPlannedVersion(iso, ctx.settingsVersions)).join('')}`
        : ''
    }

    <button type="button" class="btn btn-block" id="save-settings" disabled>Einstellungen speichern</button>
    </div>

    <h2>Stundenplan</h2>
    <p class="summary-line">Standorte: Germering, Gröbenzell, Gräfelfing · übernommen von ${SCHEDULE_VERSION.source}</p>

    <h2>Datensicherung</h2>
    ${renderLocalBackups(localBackups)}
    <div class="card">
      <p class="summary-line">Letzte externe Sicherung: ${
        ctx.meta?.lastExternalBackupAt
          ? new Date(ctx.meta.lastExternalBackupAt).toLocaleString('de-DE')
          : 'noch keine'
      }</p>
      <div class="field">
        <label class="course-pick"><input type="checkbox" id="backup-encrypt"> Backup mit Passwort verschlüsseln</label>
        <input type="password" id="backup-pass" placeholder="Passwort" aria-label="Passwort" hidden>
      </div>
      <button type="button" class="btn secondary btn-block" id="backup-now">Jetzt sichern</button>
      <label class="btn ghost btn-block">
        Backup importieren
        <input type="file" id="backup-import" accept="application/json,.json" hidden>
      </label>
    </div>
  `;

  bindSettings(root, ctx, showGueltig);
  bindLocalBackups(root, ctx, localBackups);
}

function renderLocalBackups(list) {
  return `
    <div class="card">
      <span class="card-title">Monatsbackups auf diesem Gerät</span>
      <p class="summary-line">Werden automatisch in der App abgelegt, wenn du einen Monat als abgegeben markierst, und beim ersten Öffnen nach dem Monatsende. Jedes enthält alle Daten, die letzten ${MAX_LOCAL_BACKUPS} bleiben erhalten. Löschst du die App, sind auch diese Backups weg.</p>
      ${
        list.length
          ? `<ul class="plan-list backup-list">${list
              .map(
                (b) => `<li><b>${monthTitle(b.month)}</b>Stand ${new Date(b.createdAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}
                <span class="backup-actions">
                  <button type="button" class="linkish" data-backup-share="${b.month}">Teilen</button>
                  <button type="button" class="linkish" data-backup-restore="${b.month}">Wiederherstellen</button>
                </span></li>`,
              )
              .join('')}</ul>`
          : '<p class="summary-line">Noch keine vorhanden.</p>'
      }
    </div>`;
}

function bindLocalBackups(root, ctx, list) {
  const find = (month) => list.find((b) => b.month === month);
  root.querySelectorAll('[data-backup-share]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (await shareLocalBackup(find(btn.dataset.backupShare))) await ctx.reload(true);
    });
  });
  root.querySelectorAll('[data-backup-restore]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const backup = find(btn.dataset.backupRestore);
      try {
        const data = await parseBackupFile(backup.json, '');
        const sum = summarizeBackup(data);
        const ok = confirm(
          `Backup ${monthTitle(backup.month)} wiederherstellen?\n${sum.dayCount} Tage (${sum.from} – ${sum.to})\nAktuelle Daten werden ersetzt.`,
        );
        if (!ok) return;
        await restoreBackup(data);
        await ctx.reload(true);
      } catch (err) {
        alert(err.message || 'Wiederherstellen fehlgeschlagen');
      }
    });
  });
}

function renderPlannedVersion(iso, versions) {
  const next = versions.find((v) => v.gueltigAb === iso);
  const changes = describeVersionChanges(pickSettingsVersion(versions, addDays(iso, -1)), next);
  return `
    <details class="card">
      <summary><span class="sum-title">Geplant ab ${formatDateShortDE(iso)}</span></summary>
      ${
        changes.length
          ? `<ul class="plan-list">${changes
              .map((c) => `<li><b>${c.label}</b>${c.from} → ${c.to}</li>`)
              .join('')}</ul>`
          : '<p class="summary-line">Keine Unterschiede zu den Werten davor.</p>'
      }
      <button type="button" class="btn ghost btn-block" data-discard-plan="${iso}">Geplante Änderung verwerfen</button>
    </details>`;
}

function renderWeekdayBlock(wd, label, settings) {
  const asn = assignmentForDay(settings, wd);
  const defaultPad = settings.paddingMinutes ?? DEFAULT_PADDING_MINUTES;
  return `
    <details class="card">
      <summary><span class="sum-title">${label}</span></summary>
      ${LOCATIONS.map((loc) => {
        const a = asn[loc.id];
        const courses = coursesForLocationDay(loc.id, wd);
        const active = a.mode !== 'none';
        const fullDay = a.mode === 'full';
        return `
          <div class="loc-block" data-weekday="${wd}" data-loc="${loc.id}">
            <div class="switch">
              <label for="loc-${wd}-${loc.id}">${loc.label}</label>
              <input type="checkbox" id="loc-${wd}-${loc.id}" data-loc-on ${active ? 'checked' : ''} ${
                courses.length ? '' : 'disabled'
              }>
            </div>
            ${
              courses.length
                ? `<div class="loc-details" data-loc-details ${active ? '' : 'hidden'}>
              <ul class="course-list">
                <li>
                  <label class="course-pick">
                    <input type="checkbox" id="full-${wd}-${loc.id}" data-asn-full ${fullDay ? 'checked' : ''}>
                    Ganzer Tag
                  </label>
                  <label class="karenz-mini">+ Min vor/nach
                    <input type="number" data-asn-padding-full min="0" max="60" placeholder="${defaultPad}" value="${
                      a.paddingFullDay != null ? a.paddingFullDay : ''
                    }">
                  </label>
                </li>
              </ul>
              <ul class="course-list asn-courses" data-hour-table ${fullDay ? 'hidden' : ''}>
                ${courses
                  .map((c) => {
                    const padVal = a.paddingByCourse?.[c.id];
                    const padAttr = padVal != null ? String(padVal) : '';
                    return `
                  <li>
                    <label class="course-pick">
                      <input type="checkbox" data-asn-course value="${c.id}" ${
                        !fullDay && a.courseIds.includes(c.id) ? 'checked' : ''
                      }>
                      <span class="course-text"><b>${c.start}–${c.end}</b>${escapeHtml(c.title)}</span>
                    </label>
                    <label class="karenz-mini">+ Min vor/nach
                      <input type="number" data-asn-padding data-course="${c.id}" min="0" max="60" placeholder="${defaultPad}" value="${padAttr}">
                    </label>
                  </li>`;
                  })
                  .join('')}
              </ul>
            </div>`
                : '<p class="summary-line">Kein Unterricht.</p>'
            }
          </div>`;
      }).join('')}
    </details>`;
}

function bindSettings(root, ctx, showGueltig) {
  root.querySelector('#set-hint')?.addEventListener('change', async (e) => {
    if (e.target.checked) {
      const perm = await requestHintPermission();
      if (perm !== 'granted') {
        alert(
          'Mitteilungen wurden nicht erlaubt. Badge am Icon kann trotzdem erscheinen, wenn die App auf dem Home-Bildschirm liegt.',
        );
      }
    }
  });
  root.querySelector('#set-tm')?.addEventListener('change', (e) => {
    const w = root.querySelector('#tm-fields');
    if (w) w.hidden = !e.target.checked;
  });
  root.querySelector('#backup-encrypt')?.addEventListener('change', (e) => {
    const p = root.querySelector('#backup-pass');
    if (p) p.hidden = !e.target.checked;
  });

  root.querySelectorAll('[data-loc-on]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const wrap = cb.closest('[data-loc]');
      const details = wrap?.querySelector('[data-loc-details]');
      if (details) details.hidden = !cb.checked;
    });
  });
  root.querySelectorAll('[data-asn-full]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const wrap = cb.closest('[data-loc]');
      const table = wrap?.querySelector('[data-hour-table]');
      if (table) table.hidden = cb.checked;
    });
  });

  // „Gültig ab“ allein ist keine Änderung und zählt deshalb nicht mit
  const form = root.querySelector('#settings-form');
  const saved = readForm(root);
  const savedText = JSON.stringify(saved);
  const save = root.querySelector('#save-settings');
  const updateSave = () => {
    save.disabled = JSON.stringify(readForm(root)) === savedText;
  };
  form.addEventListener('input', updateSave);
  form.addEventListener('change', updateSave);
  save.addEventListener('click', async () => {
    if (await saveSettingsFromForm(root, ctx, showGueltig, saved)) await ctx.reload(true);
  });

  root.querySelectorAll('[data-discard-plan]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const iso = btn.dataset.discardPlan;
      const unsaved = save.disabled ? '' : '\nNicht gespeicherte Eingaben gehen dabei verloren.';
      if (!confirm(`Geplante Änderung ab ${formatDateShortDE(iso)} verwerfen?${unsaved}`)) return;
      await deleteSettingsVersion(iso);
      await ctx.reload(true);
    });
  });

  root.querySelector('#backup-now')?.addEventListener('click', async () => {
    const enc = root.querySelector('#backup-encrypt')?.checked;
    const pass = enc ? root.querySelector('#backup-pass')?.value : '';
    if (enc && !pass) {
      alert('Bitte ein Passwort eingeben oder die Verschlüsselung ausschalten.');
      return;
    }
    await shareBackupFile(pass);
    await ctx.reload(true);
  });

  root.querySelector('#backup-import')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      let data;
      try {
        data = await parseBackupFile(text, '');
      } catch (err) {
        if (err.message !== 'Passwort erforderlich') throw new Error('Diese Datei ist keine lesbare Sicherung.');
        const pass = prompt('Passwort für verschlüsseltes Backup:');
        if (!pass) return;
        data = await parseBackupFile(text, pass).catch(() => {
          throw new Error('Das Passwort passt nicht oder die Datei ist beschädigt.');
        });
      }
      const sum = summarizeBackup(data);
      const ok = confirm(
        `Backup importieren?\n${sum.dayCount} Tage (${sum.from} – ${sum.to})\nAktuelle Daten werden ersetzt.`,
      );
      if (!ok) return;
      await restoreBackup(data);
      await ctx.reload(true);
    } catch (err) {
      alert(err.message || 'Import fehlgeschlagen');
    } finally {
      e.target.value = '';
    }
  });
}

/** Eingaben des Formulars, getrennt nach Profil und zeitlich gültigen Werten. */
function readForm(root) {
  const value = (sel) => root.querySelector(sel)?.value ?? '';
  const assignments = emptyAssignments();
  for (let wd = 1; wd <= 7; wd += 1) {
    for (const loc of LOCATIONS) {
      const block = root.querySelector(`[data-weekday="${wd}"][data-loc="${loc.id}"]`);
      const locOn = !!block?.querySelector('[data-loc-on]')?.checked;
      const fullDay = !!block?.querySelector('[data-asn-full]')?.checked;
      const courseIds = [];
      if (locOn && !fullDay) {
        block?.querySelectorAll('[data-asn-course]:checked').forEach((cb) => {
          courseIds.push(cb.value);
        });
      }
      const paddingByCourse = {};
      block?.querySelectorAll('[data-asn-padding]').forEach((inp) => {
        const n = parsePadding(inp.value);
        if (n !== null) paddingByCourse[inp.dataset.course] = n;
      });
      assignments[wd][loc.id] = {
        mode: !locOn ? 'none' : fullDay ? 'full' : 'partial',
        courseIds,
        paddingByCourse,
        paddingFullDay: parsePadding(block?.querySelector('[data-asn-padding-full]')?.value),
      };
    }
  }
  return {
    profile: {
      name: value('#set-name').trim(),
      trackingStart: value('#set-start'),
      vacationDaysPerYear: Number(value('#set-vacation')) || 0,
      hintEnabled: !!root.querySelector('#set-hint')?.checked,
      hintLeadDays: Number(value('#set-hint-days')) || 0,
    },
    version: {
      paddingMinutes: parsePadding(value('#set-padding')) ?? DEFAULT_PADDING_MINUTES,
      teamMeeting: {
        enabled: !!root.querySelector('#set-tm')?.checked,
        weekday: Number(value('#set-tm-day')) || 1,
        start: value('#set-tm-start') || '09:00',
        end: value('#set-tm-end') || '10:00',
      },
      assignments,
    },
  };
}

async function saveSettingsFromForm(root, ctx, showGueltig, saved) {
  const form = readForm(root);
  const { trackingStart } = form.profile;
  if (!trackingStart) {
    alert('Bitte den Beginn der Zeiterfassung eintragen.');
    return false;
  }
  const tm = form.version.teamMeeting;
  if (tm.enabled && tm.start >= tm.end) {
    alert('Das Ende des Teammeetings muss nach dem Beginn liegen.');
    return false;
  }
  if (
    monthKey(trackingStart) > monthKey(ctx.profile.trackingStart) &&
    monthKey(ctx.profile.trackingStart) < monthKey(todayIso()) &&
    !confirm(
      `Der Beginn liegt dann später als bisher. Die Zeit vor dem ${formatDateShortDE(trackingStart)} erscheint nicht mehr in der Übersicht. Trotzdem speichern?`,
    )
  ) {
    return false;
  }
  await saveProfile({
    ...ctx.profile,
    ...form.profile,
    vacationDaysByYear: freezePastQuotas(ctx.profile, new Date().getFullYear()),
  });
  if (form.profile.hintEnabled) await requestHintPermission();

  // Ein geänderter Name darf weder den laufenden Monat neu datieren noch einen geplanten Stand ersetzen
  if (JSON.stringify(form.version) === JSON.stringify(saved.version)) return true;

  // min am Feld verhindert getippte Werte nicht, daher hier noch einmal begrenzen
  const earliest = earliestGueltigAb();
  const chosen = root.querySelector('#set-gueltig')?.value || earliest;
  const gueltigAb = showGueltig
    ? chosen < earliest ? earliest : chosen
    : ctx.currentSettings.gueltigAb || ctx.profile.trackingStart;

  const version = createSettingsVersion(gueltigAb, form.version);
  const start = trackingStart < ctx.profile.trackingStart ? trackingStart : ctx.profile.trackingStart;
  const { put, remove } = planVersionSave(ctx.settingsVersions, version, start);
  for (const v of put) await saveSettingsVersion(v);
  for (const key of remove) await deleteSettingsVersion(key);
  return true;
}

function escapeAttr(s) {
  return String(s).replace(/"/g, '&quot;');
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;');
}