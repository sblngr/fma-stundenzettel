import { EMPLOYER, WEEKDAY_SHORT } from './constants.js?v=27';
import { formatDateShortDE, parseIso } from './dateutil.js?v=27';
import { computeDayBreakdown } from './timecalc.js?v=27';
import { shareOrDownload } from './share.js?v=27';

const PAGE_BOTTOM = 280;
const CLOSING_HEIGHT = 74;
const LINE = 3.6;
const COLUMNS = [
  { title: 'Datum', x: 14 },
  { title: 'Tag', x: 32 },
  { title: 'Tätigkeit / Ort', x: 41, width: 49 },
  { title: 'Beginn', x: 92 },
  { title: 'Ende', x: 105 },
  { title: 'Pause', x: 117 },
  { title: 'Std.', x: 129 },
  { title: 'Vermerk', x: 141, width: 55 },
];

const hoursText = (h) => `${h.toFixed(2).replace('.', ',')} h`;

export function buildTimesheetPdf({
  employeeName,
  monthLabel,
  periodStart,
  periodEnd,
  rows,
  sumWorked,
  sumVacation,
  sumSick,
  signatureDataUrl,
}) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const period = `${formatDateShortDE(periodStart)} – ${formatDateShortDE(periodEnd)} (${monthLabel})`;
  let y = 14;

  doc.setFontSize(14);
  doc.text('Aufzeichnung der täglichen Arbeitszeit', 14, y);
  y += 6;
  doc.setFontSize(10);
  doc.text('(geringfügige Beschäftigung / Minijob)', 14, y);
  y += 8;
  for (const line of [
    `Arbeitgeber: ${EMPLOYER.name}`,
    `${EMPLOYER.street}, ${EMPLOYER.city}`,
    `Arbeitnehmer/in: ${employeeName || '—'}`,
    `Zeitraum: ${period}`,
  ]) {
    doc.text(line, 14, y);
    y += 5;
  }
  y += 3;

  const tableHead = () => {
    doc.setFontSize(8);
    doc.setFont(undefined, 'bold');
    for (const c of COLUMNS) doc.text(c.title, c.x, y);
    doc.setFont(undefined, 'normal');
    y += 2;
    doc.line(14, y, 196, y);
    y += 4;
  };
  const nextPage = () => {
    doc.addPage();
    y = 14;
    doc.setFontSize(9);
    doc.text(`${employeeName || '—'} · ${period}`, 14, y);
    y += 7;
  };

  tableHead();
  for (const row of rows) {
    const cells = [
      formatDateShortDE(row.date),
      WEEKDAY_SHORT[row.weekday],
      row.activity,
      row.start,
      row.end,
      row.breakMin != null ? String(row.breakMin) : '—',
      row.hours.toFixed(2).replace('.', ','),
      row.remark ?? '',
    ].map((text, i) =>
      COLUMNS[i].width ? doc.splitTextToSize(String(text), COLUMNS[i].width) : [String(text)],
    );
    const height = Math.max(...cells.map((c) => c.length)) * LINE + 1;
    if (y + height > PAGE_BOTTOM) {
      nextPage();
      tableHead();
    }
    cells.forEach((lines, i) => lines.forEach((t, n) => doc.text(t, COLUMNS[i].x, y + n * LINE)));
    y += height;
  }

  // Summen und Unterschriften gehören zusammen auf eine Seite
  if (y + CLOSING_HEIGHT > PAGE_BOTTOM + 5) nextPage();
  y += 4;
  doc.setFontSize(9);
  doc.setFont(undefined, 'bold');
  const sums = [`Summe gearbeitet: ${hoursText(sumWorked)}`];
  if (sumVacation > 0) sums.push(`zuzüglich Urlaub (Soll): ${hoursText(sumVacation)}`);
  if (sumSick > 0) sums.push(`zuzüglich krank (Soll): ${hoursText(sumSick)}`);
  if (sums.length > 1) sums.push(`Gesamt: ${hoursText(sumWorked + sumVacation + sumSick)}`);
  for (const line of sums) {
    doc.text(line, 14, y);
    y += 5;
  }
  doc.setFont(undefined, 'normal');
  y += 4;
  doc.text('Ich bestätige die Richtigkeit der Angaben gemäß § 17 Mindestlohngesetz.', 14, y);
  y += 11;

  const lineStart = 64;
  const signLine = (label) => {
    doc.text(label, 14, y);
    doc.line(lineStart, y + 0.8, lineStart + 70, y + 0.8);
  };
  signLine('Ort, Datum:');
  y += 17;
  signLine('Unterschrift Arbeitnehmer/in:');
  if (signatureDataUrl) {
    try {
      doc.addImage(signatureDataUrl, 'PNG', lineStart, y - 14, 50, 15);
    } catch {
      /* ohne Unterschrift ausgeben */
    }
  }
  y += 14;
  signLine('Unterschrift Arbeitgeber:');

  return doc;
}

export function rowsForPeriod(isoDays, settingsVersions, dayEntriesMap) {
  /** @type {Array<{date:string,weekday:number,activity:string,start:string,end:string,breakMin:number|null,hours:number,remark:string}>} */
  const rows = [];
  let sumWorked = 0;
  let sumVacation = 0;
  let sumSick = 0;

  for (const date of isoDays) {
    const entry = dayEntriesMap.get(date) ?? null;
    const bd = computeDayBreakdown(date, settingsVersions, entry);
    const wd = parseIso(date).getDay();
    const isoWd = wd === 0 ? 7 : wd;

    if (bd.statusBlocks.length) {
      for (const st of bd.statusBlocks) {
        const remark = st.kind === 'vacation' ? 'Urlaub' : 'krank';
        sumVacation += st.kind === 'vacation' ? st.hours : 0;
        sumSick += st.kind === 'sick' ? st.hours : 0;
        rows.push({
          date,
          weekday: isoWd,
          activity: remark,
          start: '—',
          end: '—',
          breakMin: null,
          hours: st.hours,
          remark: bd.state.note || remark,
        });
      }
      continue;
    }

    if (!bd.blocks.length && !bd.state.note) continue;

    for (const [i, b] of bd.blocks.entries()) {
      sumWorked += b.hours;
      rows.push({
        date,
        weekday: isoWd,
        activity: b.locationLabel,
        start: b.start,
        end: b.end,
        breakMin: 0,
        hours: b.hours,
        remark: [i === 0 && bd.state.note, b.overlap && 'Überschneidung, nur einmal gezählt'].filter(Boolean).join('; '),
      });
    }
    if (!bd.blocks.length && bd.state.note) {
      rows.push({
        date,
        weekday: isoWd,
        activity: '—',
        start: '—',
        end: '—',
        breakMin: null,
        hours: 0,
        remark: bd.state.note,
      });
    }
  }

  return { rows, sumWorked, sumVacation, sumSick };
}

export function openPdfPreview(doc) {
  const blob = doc.output('blob');
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank');
  return blob;
}

export async function sharePdf(doc, filename) {
  const blob = doc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });
  return shareOrDownload(file, filename);
}
