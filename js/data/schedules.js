/**
 * Stundenpläne von https://fma.bayern/ (Stand Import 12/2025).
 * VERSION gueltigAb bei Planänderung anheben.
 */
export const SCHEDULE_VERSION = {
  gueltigAb: '2020-01-01',
  source: 'fma.bayern',
};

let courseSeq = 0;

function course(locationId, weekday, start, end, title) {
  courseSeq += 1;
  const id = `${locationId}-w${weekday}-${start.replace(':', '')}-${courseSeq}`;
  return { id, locationId, weekday, start, end, title };
}

/** @type {import('../timecalc.js').Course[]} */
export const COURSES = [];

function add(locationId, weekday, start, end, title) {
  COURSES.push(course(locationId, weekday, start, end, title));
}

// —— Germering ——
for (const wd of [1, 2, 4]) {
  add('germering', wd, '16:00', '16:45', 'Kleine Drachen 4–6');
  add('germering', wd, '17:15', '18:00', 'Taekwondo 7–12');
  add('germering', wd, '18:00', '18:30', 'Vertiefung');
  add('germering', wd, '18:30', '19:15', 'Taekwondo 13+ / Erwachsene');
}
add('germering', 1, '19:15', '20:15', 'Taekwondo 13+ / Erwachsene');
add('germering', 2, '19:15', '20:15', 'Kickboxen 13+ / Erwachsene');
add('germering', 4, '19:15', '20:15', 'Kickboxen 13+ / Erwachsene');

add('germering', 3, '16:00', '16:45', 'Drachen Minis 2,5–4');
add('germering', 3, '17:15', '18:00', 'Taekwondo 7–12');
add('germering', 3, '18:00', '18:30', 'Vertiefung');
add('germering', 3, '18:30', '19:15', 'Kickboxen');
add('germering', 3, '19:30', '20:30', 'Taekwondo Rot- & Schwarzgurte');

add('germering', 5, '18:30', '19:15', 'Taekwondo 13+ / Erwachsene');

// —— Gröbenzell ——
for (const wd of [1, 4]) {
  add('groebenzell', wd, '16:00', '16:45', 'Kleine Drachen 4–6');
  add('groebenzell', wd, '17:15', '18:00', 'Taekwondo 7–12');
  add('groebenzell', wd, '18:00', '18:30', 'Vertiefung');
  add('groebenzell', wd, '18:30', '19:15', 'Taekwondo 13+ / Erwachsene');
  if (wd === 1) add('groebenzell', wd, '19:15', '20:15', 'Taekwondo 13+ / Erwachsene');
  // Donnerstags gibt es den Kurs nicht. Nummer trotzdem vergeben, sonst passen gespeicherte Kurs-IDs nicht mehr.
  else courseSeq += 1;
}

add('groebenzell', 2, '16:00', '16:45', 'Drachen Minis 2,5–4');
add('groebenzell', 2, '17:15', '18:00', 'Taekwondo 7–12');
add('groebenzell', 2, '18:00', '18:30', 'Vertiefung');
add('groebenzell', 2, '18:30', '19:15', 'Taekwondo 13+ / Erwachsene');
add('groebenzell', 2, '19:15', '20:15', 'Kickboxen 13+ / Erwachsene');

add('groebenzell', 3, '16:00', '16:45', 'Kleine Drachen 4–6');
add('groebenzell', 3, '17:15', '18:00', 'Taekwondo 7–12');
add('groebenzell', 3, '18:00', '18:30', 'Vertiefung');
add('groebenzell', 3, '18:30', '19:15', 'Kickboxen');
add('groebenzell', 3, '19:45', '21:15', 'Yoga');

add('groebenzell', 4, '19:45', '21:15', 'Yoga');

add('groebenzell', 5, '16:00', '16:45', 'Kleine Drachen 4–6');
add('groebenzell', 5, '17:15', '18:00', 'Taekwondo 7–12');
add('groebenzell', 5, '18:00', '18:30', 'Vertiefung');
add('groebenzell', 5, '18:30', '19:30', 'Taekwondo 13+ / Erwachsene');

// —— Gräfelfing ——
for (const wd of [1, 4, 5]) {
  add('graefelfing', wd, '16:00', '16:45', 'Kleine Drachen 4–6');
  add('graefelfing', wd, '17:15', '18:00', 'Taekwondo 7–12');
  add('graefelfing', wd, '18:00', '18:30', 'Vertiefung');
  add('graefelfing', wd, '18:30', '19:15', 'Taekwondo 13+ / Erwachsene');
}
add('graefelfing', 1, '19:15', '20:15', 'Kickboxen 13+ / Erwachsene');
add('graefelfing', 4, '19:15', '20:15', 'Taekwondo Jugend & Erwachsene');
add('graefelfing', 5, '19:15', '20:15', 'Kickboxen 13+ / Erwachsene');

add('graefelfing', 2, '15:00', '15:45', 'Drachen Minis 2,5–4');
add('graefelfing', 2, '16:00', '16:45', 'Kleine Drachen 4–6');
add('graefelfing', 2, '17:15', '18:00', 'Taekwondo 7–12');
add('graefelfing', 2, '18:00', '18:30', 'Vertiefung');
add('graefelfing', 2, '18:30', '19:15', 'Taekwondo 13+ / Erwachsene');
add('graefelfing', 2, '19:15', '20:15', 'Taekwondo Jugend & Erwachsene');

const courseById = new Map(COURSES.map((c) => [c.id, c]));

export function getCourseById(id) {
  return courseById.get(id);
}

export function coursesForLocationDay(locationId, weekday) {
  return COURSES.filter((c) => c.locationId === locationId && c.weekday === weekday).sort(
    (a, b) => a.start.localeCompare(b.start),
  );
}

export function allCourseIdsForLocationDay(locationId, weekday) {
  return coursesForLocationDay(locationId, weekday).map((c) => c.id);
}