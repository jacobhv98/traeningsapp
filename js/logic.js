// Ren logik uden DOM: bruges af appen og af import-scriptet i data-repoet.

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const now = () => new Date().toISOString();
export const today = () => new Date().toISOString().slice(0, 10);

const DAY = 86400000;
const toDate = (s) => new Date(s + 'T00:00:00');

// Uge i cyklussen (1..length). Manuel rettelse gælder fra den dag, den blev sat, og tæller videre derfra.
export function currentWeek(cycle, dateStr = today()) {
  const len = cycle.length || 8;
  let base = cycle.startDate, offset = 0;
  if (cycle.weekOverride) { base = cycle.weekOverride.setOn; offset = cycle.weekOverride.week - 1; }
  const days = Math.floor((toDate(dateStr) - toDate(base)) / DAY);
  const weeksSince = Math.max(0, Math.floor(days / 7));
  return ((offset + weeksSince) % len) + 1;
}

// Hvilken variant gælder: deload-ugen vinder, ellers den valgte blok (std/hyp).
export function activeBlock(cycle, week) {
  return week === (cycle.deloadWeek || 8) ? 'deload' : (cycle.block || 'std');
}

// "4 × 5-8 RPE 7-8" -> { sets: 4, repLo: 5, repHi: 8 }
export function parseTarget(text = '') {
  const m = text.match(/(\d+)\s*[×x]\s*(\d+)(?:\s*-\s*(\d+))?/);
  if (!m) return { sets: 3, repLo: null, repHi: null };
  return { sets: +m[1], repLo: +m[2], repHi: +(m[3] || m[2]) };
}

// Én logcelle fra arket: "37,5x4, 37,5x4 (note)" / "12reps" / "V" / "X" / "Skipped"
export function parseLogCell(raw) {
  const cell = (raw || '').trim();
  if (!cell) return null;
  if (/^x(\s*x)*\.?$/i.test(cell) || /^skipped/i.test(cell)) return { skipped: true, sets: [], note: cell };
  const notes = [];
  const body = cell.replace(/\(([^)]*)\)/g, (_, n) => { notes.push(n.trim()); return ''; });
  const sets = [];
  for (const part of body.split(/,(?!\d)/)) {
    const p = part.trim();
    if (!p) continue;
    let m = p.match(/(\d+(?:[.,]\d+)?)\s*x\s*(\d+)(?:\s*-\s*(\d+))?/i);
    if (m && m.index > 0) notes.push(p.slice(0, m.index).replace(/[:\s]+$/, ''));
    if (m) { sets.push({ kg: +m[1].replace(',', '.'), reps: +m[2], note: m[3] ? `${m[2]}-${m[3]}` : '' }); continue; }
    m = p.match(/^(\d+)(?:-(\d+))?\s*reps/i);
    if (m) { sets.push({ kg: 0, reps: +m[1], note: 'kropsvægt' }); continue; }
    if (/^v$/i.test(p)) { sets.push({ kg: null, reps: null, note: 'udført, ingen tal' }); continue; }
    if (/\d+(?:[.,]\d+)?\s*x\s*$/i.test(p)) continue; // ufærdig celle "27,5x"
    notes.push(p);
  }
  return { skipped: false, sets, note: notes.filter(Boolean).join('; ') };
}

// Estimeret 1RM (Epley). Bruges kun til grafen.
export const e1rm = (kg, reps) => (kg && reps ? kg * (1 + reps / 30) : 0);

export function fmtSets(sets) {
  return sets.filter(s => s.reps != null).map(s => `${String(s.kg).replace('.', ',')}×${s.reps}`).join('  ');
}

// Alle tidligere udførte sæt for en øvelse (nyeste først), uden aktiv session.
export function historyFor(data, exerciseId, exceptSessionId) {
  const out = [];
  for (const s of data.sessions) {
    if (s.deleted || s.id === exceptSessionId) continue;
    for (const e of s.entries) {
      if (e.exerciseId === exerciseId && e.sets.length) out.push({ session: s, entry: e });
    }
  }
  return out.sort((a, b) => sortKey(b.session) - sortKey(a.session));
}
export const sortKey = (s) => (s.date ? toDate(s.date).getTime() : 0) + (s.week || 0);

/**
 * Forslag til dagens sæt ud fra seneste gang. Vises under "Sidst" på øvelseskortet.
 * history: liste fra historyFor() (nyeste først), variant: { text } fra programmet, block: 'std'|'hyp'|'deload'
 * Returnér en kort tekst (fx "37,5 × 6") eller null for intet forslag.
 *
 * TODO (Jacob): skriv din progressionsregel her (5-10 linjer). Se forklaringen i chatten.
 */
export function suggestNext(history, variant, block) {
  return null;
}

// ---------- Synk: flet to datasæt pr. post (nyeste updatedAt vinder) ----------
function mergeList(a = [], b = []) {
  const map = new Map();
  for (const x of [...a, ...b]) {
    const cur = map.get(x.id);
    if (!cur || (x.updatedAt || '') > (cur.updatedAt || '')) map.set(x.id, x);
  }
  return [...map.values()];
}
const newer = (a, b) => ((a?.updatedAt || '') >= (b?.updatedAt || '') ? a : b);

export function mergeData(local, remote) {
  if (!remote) return local;
  if (!local) return remote;
  return {
    schemaVersion: 1,
    cycle: newer(local.cycle, remote.cycle),
    program: newer(local.program, remote.program),
    targets: mergeList(local.targets, remote.targets),
    sessions: mergeList(local.sessions, remote.sessions),
    activities: mergeList(local.activities, remote.activities),
  };
}
