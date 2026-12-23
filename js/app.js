import {
  ensureInitialized,
  getProfile,
  getSettingsVersions,
  getDayEntry,
  getDayEntriesMap,
  getAllMonthStatus,
  getMeta,
  getAllDayEntries,
  requestPersistentStorage,
  saveMeta,
} from './db.js?v=30';
import { pickSettingsVersion } from './settings.js?v=30';
import { todayIso, toIso, lastOfMonth, addDays, formatDateShortDE, isoWeekday, monthKey, parseIso } from './dateutil.js?v=30';
import { WEEKDAY_SHORT } from './constants.js?v=30';
import { collectUpcomingExtraShifts } from './timecalc.js?v=30';
import { renderCalendar } from './views/calendar.js?v=30';
import { renderSettings } from './views/settings.js?v=30';
import { renderOverview } from './views/overview.js?v=30';
import { shareBackupFile } from './backup.js?v=30';
import { syncDeviceAlerts } from './notify.js?v=30';

const appEl = document.getElementById('app');
const bannerEl = document.getElementById('banner');
const tabsEl = document.getElementById('tabs');

const state = {
  route: 'kalender',
  routeDate: todayIso(),
  overviewSection: 'jahr',
  ctx: null,
  renderGen: 0,
};

function parseHash() {
  const hash = location.hash.replace(/^#\/?/, '') || 'kalender';
  const parts = hash.split('/').filter(Boolean);
  const head = parts[0] || 'kalender';
  if (head === 'tag' && parts[1]) {
    return { route: 'kalender', routeDate: parts[1], overviewSection: state.overviewSection };
  }
  if (head === 'uebersicht') {
    return {
      route: 'uebersicht',
      routeDate: state.routeDate,
      overviewSection: parts[1] === 'archiv' ? 'archiv' : 'jahr',
    };
  }
  if (head === 'einstellungen') {
    return { route: 'einstellungen', routeDate: state.routeDate, overviewSection: state.overviewSection };
  }
  return { route: 'kalender', routeDate: state.routeDate, overviewSection: state.overviewSection };
}

function setHash(hash) {
  const next = hash.startsWith('#') ? hash : `#/${hash}`;
  if (location.hash === next) {
    applyHash();
    return;
  }
  location.hash = next;
}

async function applyHash() {
  const parsed = parseHash();
  state.route = parsed.route;
  state.routeDate = parsed.routeDate;
  state.overviewSection = parsed.overviewSection;
  setTab(state.route);
  await render();
  window.scrollTo(0, 0);
}

function setTab(route) {
  tabsEl.querySelectorAll('button').forEach((b) => {
    b.setAttribute('aria-selected', b.dataset.route === route ? 'true' : 'false');
  });
}

async function buildCtx() {
  const [profile, settingsVersions, dayEntriesMap, monthStatuses, meta] = await Promise.all([
    getProfile(),
    getSettingsVersions(),
    getDayEntriesMap(),
    getAllMonthStatus(),
    getMeta(),
  ]);
  const allEntries = await getAllDayEntries();
  const hasTrackedData = allEntries.length > 0 || monthStatuses.some((m) => m.submitted);
  const currentSettings = pickSettingsVersion(settingsVersions, todayIso());
  const dayEntry = (await getDayEntry(state.routeDate)) ?? null;
  const monthStatusMap = new Map(monthStatuses.map((m) => [m.month, m]));

  return {
    profile,
    settingsVersions,
    currentSettings,
    dayEntriesMap,
    monthStatusMap,
    meta,
    hasTrackedData,
    dayEntry,
    routeDate: state.routeDate,
    overviewSection: state.overviewSection,
    navigate: (iso) => {
      state.route = 'kalender';
      state.routeDate = iso;
      setHash(`#/tag/${iso}`);
    },
    navigateToDay: (iso) => {
      state.route = 'kalender';
      state.routeDate = iso;
      setHash(`#/tag/${iso}`);
    },
    setOverviewSection: (sec) => {
      state.route = 'uebersicht';
      state.overviewSection = sec;
      setHash(`#/uebersicht/${sec}`);
    },
    reload: async (fullRender = true) => {
      state.ctx = await buildCtx();
      if (fullRender) await render();
      else {
        paintBanner(state.ctx);
        syncDeviceAlerts(
          collectHintList(state.ctx),
          !!state.ctx.profile.hintEnabled,
        ).catch(() => undefined);
      }
      return state.ctx;
    },
  };
}

async function render() {
  const gen = (state.renderGen += 1);
  const ctx = await buildCtx();
  if (gen !== state.renderGen) return;
  state.ctx = ctx;
  paintBanner(ctx);
  if (gen !== state.renderGen) return;
  setTab(state.route);
  if (state.route === 'einstellungen') await renderSettings(appEl, ctx);
  else if (state.route === 'uebersicht') renderOverview(appEl, ctx);
  else renderCalendar(appEl, ctx);
  syncDeviceAlerts(
    collectHintList(ctx),
    !!ctx.profile.hintEnabled,
  ).catch(() => undefined);
}

function hintLabel(iso) {
  const wd = WEEKDAY_SHORT[isoWeekday(parseIso(iso))] || '';
  return `${wd} ${formatDateShortDE(iso)}`;
}

function collectHintList(ctx) {
  const lead = ctx.profile.hintLeadDays ?? 3;
  const to = addDays(todayIso(), lead);
  const hints = collectUpcomingExtraShifts(ctx.settingsVersions, ctx.dayEntriesMap, todayIso(), to);
  return hints.map((h) => ({ ...h, label: hintLabel(h.iso) }));
}

function paintBanner(ctx) {
  const labeled = collectHintList(ctx);
  if (!labeled.length) {
    bannerEl.hidden = true;
    document.body.classList.remove('has-banner');
    return labeled;
  }
  const first = labeled[0];
  const rest = labeled.slice(1);
  bannerEl.hidden = false;
  document.body.classList.add('has-banner');
  bannerEl.innerHTML = `
      <div class="banner-row">
        <button type="button" class="banner-link" data-goto="${first.iso}">Außerplanmäßiger Einsatz: <b>${escapeHtml(first.label)}</b></button>
        ${
          rest.length
            ? `<button type="button" class="banner-expand" data-banner-expand aria-expanded="false" aria-label="Weitere Termine">›</button>`
            : ''
        }
      </div>
      ${
        rest.length
          ? `<ul class="banner-more" data-banner-more hidden>
          ${rest
            .map(
              (h) =>
                `<li><button type="button" class="banner-link" data-goto="${h.iso}">${escapeHtml(h.label)}</button></li>`,
            )
            .join('')}
        </ul>`
          : ''
      }`;
  return labeled;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;');
}

async function maybePromptMonthBackup({ meta, monthStatusMap, profile }) {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  const lastMonth = monthKey(
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-15`,
  );
  if (meta?.pendingBackupMonth === lastMonth) return;
  if (lastMonth < monthKey(profile.trackingStart)) return;
  // Eine Sicherung vor Monatsende enthält spätere Änderungen nicht
  const doneAt = monthStatusMap.get(lastMonth)?.backupDoneAt;
  if (doneAt && toIso(new Date(doneAt)) > lastOfMonth(`${lastMonth}-01`)) {
    await saveMeta({ ...meta, pendingBackupMonth: lastMonth });
    return;
  }
  const ask = confirm(
    `Der Monat ${lastMonth} ist abgeschlossen. Jetzt eine externe Sicherungskopie erstellen und teilen?`,
  );
  if (ask) {
    const done = await shareBackupFile(lastMonth, '');
    if (!done) return;
    await saveMeta({
      ...meta,
      pendingBackupMonth: lastMonth,
      lastExternalBackupAt: new Date().toISOString(),
    });
  } else {
    await saveMeta({ ...meta, pendingBackupMonth: lastMonth });
  }
}

async function boot() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js?v=30', { updateViaCache: 'none' }).catch(() => undefined);
  }
  await requestPersistentStorage();
  await ensureInitialized();

  window.addEventListener('hashchange', () => {
    applyHash().catch(console.error);
  });

  bannerEl.addEventListener('click', (ev) => {
    const expand = ev.target.closest('[data-banner-expand]');
    if (expand) {
      ev.preventDefault();
      const more = bannerEl.querySelector('[data-banner-more]');
      const open = expand.getAttribute('aria-expanded') === 'true';
      expand.setAttribute('aria-expanded', open ? 'false' : 'true');
      if (more) more.hidden = open;
      return;
    }
    const goto = ev.target.closest('[data-goto]');
    if (goto?.dataset.goto) {
      ev.preventDefault();
      setHash(`#/tag/${goto.dataset.goto}`);
    }
  });

  tabsEl.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-route]');
    if (!btn) return;
    ev.preventDefault();
    const route = btn.dataset.route;
    if (route === 'kalender') setHash(`#/tag/${todayIso()}`);
    else if (route === 'uebersicht') setHash(`#/uebersicht/${state.overviewSection}`);
    else setHash(`#/${route}`);
  });

  appEl.addEventListener('click', (ev) => {
    const prev = ev.target.closest('[data-action="prev-day"]');
    if (prev) {
      ev.preventDefault();
      const iso = state.routeDate || todayIso();
      setHash(`#/tag/${addDays(iso, -1)}`);
      return;
    }
    const next = ev.target.closest('[data-action="next-day"]');
    if (next) {
      ev.preventDefault();
      const iso = state.routeDate || todayIso();
      setHash(`#/tag/${addDays(iso, 1)}`);
      return;
    }
    const sec = ev.target.closest('[data-sec]');
    if (sec?.dataset.sec) {
      ev.preventDefault();
      setHash(`#/uebersicht/${sec.dataset.sec}`);
      return;
    }
    const goto = ev.target.closest('[data-goto]');
    if (goto?.dataset.goto) {
      ev.preventDefault();
      setHash(`#/tag/${goto.dataset.goto}`);
    }
  });

  // Bleibt die App über Nacht offen, beim Zurückkehren auf den neuen Tag wechseln
  let lastSeenDay = todayIso();
  document.addEventListener('visibilitychange', () => {
    const today = todayIso();
    if (document.visibilityState !== 'visible' || today === lastSeenDay) return;
    const wasOnToday = state.route === 'kalender' && state.routeDate === lastSeenDay;
    lastSeenDay = today;
    if (wasOnToday) setHash(`#/tag/${today}`);
    else if (state.route === 'uebersicht') render().catch(console.error);
  });

  const ctx = await buildCtx();
  state.ctx = ctx;
  await applyHash();
  // Eine misslungene Sicherung darf die laufende App nicht ersetzen
  await maybePromptMonthBackup(ctx).catch(console.error);
}

boot().catch((err) => {
  appEl.innerHTML = `<p>Startfehler: ${err.message}</p>`;
});
