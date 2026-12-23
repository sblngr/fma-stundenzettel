/**
 * Datei über das Teilen-Menü weitergeben, sonst herunterladen.
 * @returns {Promise<boolean>} false, wenn das Teilen abgebrochen wurde
 */
export async function shareOrDownload(file, title) {
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return true;
    } catch (err) {
      if (err?.name === 'AbortError') return false;
      // z. B. NotAllowedError, wenn iOS das Antippen nicht mehr zuordnet: herunterladen
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

/**
 * Rückfrage mit eigenen Knöpfen: iOS öffnet das Teilen-Menü nur direkt aus einem Antippen heraus,
 * nach einem confirm() oder beim App-Start gibt es keines.
 * @returns {Promise<'shared'|'cancelled'|'declined'>}
 */
export function askShare(title, text, share) {
  return new Promise((resolve, reject) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'ask';
    dlg.setAttribute('aria-labelledby', 'ask-title');
    dlg.innerHTML = `
      <h2 id="ask-title"></h2>
      <p class="summary-line"></p>
      <button type="button" class="btn btn-block" data-yes>Teilen</button>
      <button type="button" class="btn ghost btn-block" data-no>Nicht teilen</button>`;
    dlg.querySelector('h2').textContent = title;
    dlg.querySelector('p').textContent = text;
    let answer = Promise.resolve('declined');
    dlg.querySelector('[data-yes]').addEventListener('click', () => {
      answer = share().then((done) => (done ? 'shared' : 'cancelled'));
      dlg.close();
    });
    dlg.querySelector('[data-no]').addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => {
      dlg.remove();
      answer.then(resolve, reject);
    });
    document.body.append(dlg);
    dlg.showModal();
  });
}
