const NOTIFY_PREFIX = 'fma-extra-';
const NOTIFIED_KEY = 'fma-stundenzettel-notified';

export async function requestHintPermission() {
  if (typeof Notification === 'undefined') return 'denied';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export async function syncDeviceAlerts(hints, enabled) {
  if (!enabled) {
    await clearBadge();
    await closeExtraNotifications();
    saveNotified([]);
    return;
  }

  if (hints.length) {
    if (navigator.setAppBadge) {
      await navigator.setAppBadge(hints.length).catch(() => undefined);
    }
  } else {
    await clearBadge();
  }

  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (!('serviceWorker' in navigator)) return;

  let reg;
  try {
    reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => {
        setTimeout(() => reject(new Error('sw-timeout')), 1500);
      }),
    ]);
  } catch {
    return;
  }
  if (!reg?.showNotification) return;

  const upcoming = hints.map((h) => h.iso);
  const upcomingSet = new Set(upcoming);
  let notified = loadNotified().filter((iso) => upcomingSet.has(iso));

  try {
    const existing = await reg.getNotifications();
    for (const n of existing) {
      if (n.tag?.startsWith(NOTIFY_PREFIX) && !upcomingSet.has(n.tag.slice(NOTIFY_PREFIX.length))) {
        n.close();
      }
    }
  } catch {
    /* ignore */
  }

  for (const h of hints) {
    if (notified.includes(h.iso)) continue;
    try {
      await reg.showNotification('Außerplanmäßiger Einsatz', {
        body: h.label,
        tag: `${NOTIFY_PREFIX}${h.iso}`,
        icon: './icons/icon-180.png',
        badge: './icons/icon-180.png',
        data: { url: `./index.html#/tag/${h.iso}` },
      });
      notified.push(h.iso);
    } catch {
      /* iOS may block until installed to Home Screen */
    }
  }
  saveNotified(notified);
}

function loadNotified() {
  try {
    const raw = localStorage.getItem(NOTIFIED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveNotified(list) {
  try {
    localStorage.setItem(NOTIFIED_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

async function clearBadge() {
  if (navigator.clearAppBadge) {
    await navigator.clearAppBadge().catch(() => undefined);
  }
}

async function closeExtraNotifications() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.getNotifications();
    for (const n of existing) {
      if (n.tag?.startsWith(NOTIFY_PREFIX)) n.close();
    }
  } catch {
    /* ignore */
  }
}