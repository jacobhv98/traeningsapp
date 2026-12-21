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
  // Ugerne regnes fra mandag, så cyklusugen og Hjem-skærmens mandag-søndag er den samme uge.
  const mon = (s) => { const d = toDate(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };
  const days = Math.round((mon(dateStr) - mon(base)) / DAY);
  const weeksSince = Math.max(0, Math.floor(days / 7));
  return ((offset + weeksSince) % len) + 1;
}

// Hvilken variant gælder: deload-ugen vinder, ellers den valgte blok (std/hyp).
// Træningsuge efter gennemførte pas, ikke kalenderen: når alle pas i ugen er gennemført, går appen selv videre til næste uge.
export function trainingAbsWeek(data) {
  const c = data.cycle, ids = data.program.passes.map(p => p.id);
  const base = c.weekOverride ? { abs: c.weekOverride.week, since: c.weekOverride.setOn } : { abs: 1, since: c.startDate };
  let w = base.abs;
  if (!ids.length) return w;
  for (let guard = 0; guard < 400; guard++) {
    const done = new Set(data.sessions.filter(x => !x.deleted && !x.imported && x.status === 'done' && x.weekNo === w && (!c.weekOverride || !x.date || x.date >= base.since)).map(x => x.passId));
    if (ids.every(id => done.has(id))) w++; else break;
  }
  return w;
}
export const weekInCycle = (abs, len = 8) => ((abs - 1) % (len || 8)) + 1;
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
 * Standardregel (dobbeltprogression, kan rettes): ramte ALLE sæt øverste rep-mål sidst,
 * så +2,5 kg og start forfra ved nederste rep-mål. Ellers samme vægt, sigt efter +1 rep.
 * Deload: ca. 60 % af sidste vægt.
 */
export function suggestNext(history, variant, block) {
  const last = history[0]?.entry.sets?.filter(x => x.kg > 0 && x.reps > 0);
  if (!last || !last.length) return null;
  const { sets: nTgt, repLo, repHi } = parseTarget(variant?.text || '');
  const n = Math.max(nTgt || last.length, 1);
  const lastAt = (j) => last[Math.min(j, last.length - 1)];
  const top = Math.max(...last.map(x => +x.kg));
  const build = (f) => Array.from({ length: n }, (_, j) => f(lastAt(j), j));
  const wrap = (sets, why) => ({ sets, kg: sets[0].kg, reps: sets[0].reps, why });
  if (block === 'deload') return wrap(build(x => ({ kg: Math.round(+x.kg * 0.6 / 2.5) * 2.5, reps: repLo || x.reps })), 'Deload: ca. 60 % af sidste vægt, let og kontrolleret');
  if (!repHi || !repLo) return null;
  const atTop = last.filter(x => +x.kg === top);
  if (atTop.every(x => +x.reps >= repHi)) return wrap(build(() => ({ kg: top + 2.5, reps: repLo })), `Alle sæt ramte ${repHi} reps sidst, så vægten stiger 2,5 kg`);
  return wrap(build(x => ({ kg: +x.kg, reps: Math.min(+x.reps + 1, repHi) })), `Hvert sæt sigter én rep over sidst (højst ${repHi})`);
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

// ---------- CSV til analyse (AI/regneark). Bruges af appen ved synk og af export-csv.mjs ----------
const q = (v) => (v == null ? '' : /[",;\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
const row = (a) => a.map(q).join(';');
const r1 = (x) => (x ? Math.round(x * 10) / 10 : '');
export function toCsv(d) {
  const passName = (id) => d.program.passes.find(p => p.id === id)?.name || '';
  const done = d.sessions.filter(s => !s.deleted && s.status !== 'active');
  const sets = [row(['dato', 'uge_nr', 'uge_i_cyklus', 'blok', 'pas', 'pas_navn', 'oevelse_id', 'oevelse', 'byttet_fra', 'saet_nr', 'kg', 'reps', 'e1rm_kg', 'volumen_kg', 'pauseoevelse_udfoert', 'mobilitet_saet', 'note_oevelse', 'note_pas', 'kilde', 'session_id'])];
  const sess = [row(['session_id', 'dato', 'start', 'slut', 'varighed_min', 'pas', 'pas_navn', 'uge_nr', 'uge_i_cyklus', 'blok', 'oevelser_logget', 'saet', 'volumen_kg', 'opvarmning_udfoert', 'opvarmning_total', 'opvarmning_sprunget_over', 'mobilitet_saet', 'note', 'kilde'])];
  for (const s of done) {
    const kilde = s.imported ? 'importeret' : 'app';
    let nSets = 0, vol = 0, logged = 0, mob = 0;
    for (const e of s.entries) {
      mob += e.mobDone || 0;
      if (!e.sets.length) { if (e.note || e.skipped) sets.push(row([s.date, s.weekNo, s.week, s.block, s.passId, passName(s.passId), e.exerciseId, e.name, e.swappedFrom, '', '', '', '', '', '', e.mobDone ?? '', e.skipped ? 'SPRUNGET OVER ' + (e.note || '') : e.note, s.note, kilde, s.id])); continue; }
      logged++;
      e.sets.forEach((x, i) => { const v = (+x.kg || 0) * (+x.reps || 0); nSets++; vol += v;
        sets.push(row([s.date, s.weekNo, s.week, s.block, s.passId, passName(s.passId), e.exerciseId, e.name, e.swappedFrom, i + 1, x.kg, x.reps, r1(e1rm(+x.kg, +x.reps)), Math.round(v), e.pauseDone?.[i] ?? '', i === 0 ? (e.mobDone ?? '') : '', i === 0 ? e.note : '', i === 0 ? s.note : '', kilde, s.id])); });
    }
    const wu = (s.warmupDone || []).filter(Boolean).length, wuTot = d.program.passes.find(p => p.id === s.passId)?.warmup?.length || '';
    const mins = s.startedAt && s.finishedAt ? Math.max(1, Math.round((new Date(s.finishedAt) - new Date(s.startedAt)) / 60000)) : '';
    sess.push(row([s.id, s.date, s.startedAt, s.finishedAt, mins, s.passId, passName(s.passId), s.weekNo, s.week, s.block, logged, nSets, Math.round(vol), s.imported ? '' : wu, s.imported ? '' : wuTot, s.warmupSkipped ? 'ja' : '', mob || '', s.note, kilde]));
  }
  const acts = [row(['dato', 'type', 'minutter', 'km', 'tempo_min_pr_km', 'kcal', 'gns_puls', 'note', 'id'])];
  for (const a of d.activities.filter(a => !a.deleted)) acts.push(row([a.date, a.type, a.minutes, a.km, a.km && a.minutes ? (a.minutes / a.km).toFixed(2) : '', a.kcal, a.hr, a.note, a.id]));
  return { 'program.md': toProgramMd(d), 'sets.csv': '\ufeff' + sets.join('\n'), 'sessions.csv': '\ufeff' + sess.join('\n'), 'activities.csv': '\ufeff' + acts.join('\n') };
}

// "50 // 60" = 50 på første øvelse i et superset og 60 på den anden.
export function splitDual(v) { const p = String(v ?? '').split('//').map(x => x.trim()); return p.length === 2 ? p : null; }

// Læsbar udgave af programmet til AI (skrives ved synk som program.md)
export function toProgramMd(d) {
  const L = [`# Træningsprogram (genereres automatisk fra data.json, ret ikke her)`, '', `Cyklus: ${d.cycle.length} uger, deload uge ${d.cycle.deloadWeek || d.cycle.length}. Ret programmet i data.json (se PROGRAM-SKEMA.md).`, ''];
  for (const p of d.program.passes) {
    L.push(`## ${p.id}: ${p.name}`, p.focus ? `Fokus: ${p.focus}` : '', '', '**Opvarmning**', ...(p.warmup || []).map((w, i) => `${i + 1}. ${w.step} (${w.dose})`), '');
    L.push('| Nr | id | Øvelse | Hele året | Hypertrofi | Deload | Pause | Superset med | Pauseøvelse |', '|---|---|---|---|---|---|---|---|---|');
    p.exercises.forEach((e, i) => {
      const code = e.group ? e.group : String(i + 1);
      const partner = e.ssWith ? (p.exercises.find(x => x.id === e.ssWith)?.name || e.ssWith) : (p.exercises.find(x => x.ssWith === e.id)?.name ? '(par med ' + p.exercises.find(x => x.ssWith === e.id).name + ')' : '');
      L.push(`| ${code} | ${e.id} | ${e.name} | ${e.variants?.std?.text || ''} | ${e.variants?.hyp?.text || ''} | ${e.variants?.deload?.text || ''} | ${e.restSec ? e.restSec + ' s' : ''} | ${partner} | ${e.pause ? e.pause.name + ' ' + (e.pause.dose || '') : ''} |`);
    });
    L.push('');
  }
  return L.join('\n');
}

// Finder aktivitetstype og tal i en fri tekst (kun forslag; teksten gemmes altid uændret).
export function parseActivity(t) {
  const s = String(t || '').toLowerCase(), num = (x) => parseFloat(String(x).replace(',', '.'));
  const types = [['Fodboldkamp', /fodboldkamp|kamp/], ['Fodboldtræning', /fodbold/], ['Løb', /løb|jog/], ['Gåtur', /gåtur|gik|gå en tur|walk/], ['Cykling', /cykl/], ['Svømning', /svøm/], ['Sprint', /sprint/], ['Styrketræning', /styrke|løft/], ['Mobilitet', /mobilitet|stræk|yoga/]];
  const out = { type: types.find(([, r]) => r.test(s))?.[0] || 'Andet' };
  let m;
  if ((m = s.match(/(\d+(?:[.,]\d+)?)\s*km\b/))) out.km = num(m[1]);
  if ((m = s.match(/(\d+(?:[.,]\d+)?)\s*(?:min\b|minutter)/))) out.minutes = Math.round(num(m[1]));
  else if ((m = s.match(/(\d+(?:[.,]\d+)?)\s*(?:t\b|time\b|timer\b)/))) out.minutes = Math.round(num(m[1]) * 60);
  if ((m = s.match(/(\d{2,4})\s*kcal/))) out.kcal = +m[1];
  if ((m = s.match(/puls\D{0,6}(\d{2,3})|(\d{2,3})\s*bpm/))) out.hr = +(m[1] || m[2]);
  return out;
}
