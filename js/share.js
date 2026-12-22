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
