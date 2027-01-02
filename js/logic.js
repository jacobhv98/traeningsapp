// Ren logik uden DOM: bruges af appen og af import-scriptet i data-repoet.

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const now = () => new Date().toISOString();
// Lokal dato (sv-SE = ÅÅÅÅ-MM-DD). toISOString er UTC og gav gårsdagens dato lige efter midnat.
export const today = () => new Date().toLocaleDateString('sv-SE');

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
// Pas, der tæller i ugen: mobilitetsprogrammer og tomme pas holder ikke ugen tilbage.
export const isMobPass = (p) => p?.type === 'mobilitet';
export const weekPasses = (data) => data.program.passes.filter(p => !isMobPass(p) && p.exercises.length);
// Tæller passet som gennemført i træningsuge w? Bruges af både ugeberegningen og forsiden, så de aldrig er uenige.
// Er ugen sat i hånden, tæller kun pas afsluttet fra den dag (så en uge kan laves om).
export function countsIn(data, s, w) {
  const o = data.cycle.weekOverride, last = s.finishedAt ? dayOf(s.finishedAt) : s.date;
  return !s.deleted && !s.imported && s.status === 'done' && s.weekNo === w && (!o || !last || last >= o.setOn);
}
// Den nåede uge gemmes (cycle.reached), så et nyt pas i programmet ikke gør gamle uger ufærdige igen. Gælder kun, til ugen sættes i hånden.
const overrideKey = (c) => (c.weekOverride ? `${c.weekOverride.week}|${c.weekOverride.setOn}` : '');
export function trainingAbsWeek(data) {
  const c = data.cycle, ids = weekPasses(data).map(p => p.id);
  let w = Math.max(c.weekOverride?.week || 1, c.reached?.from === overrideKey(c) ? c.reached.abs : 0);
  if (!ids.length) return w;
  for (let guard = 0; guard < 400; guard++) {
    const done = new Set(data.sessions.filter(x => countsIn(data, x, w)).map(x => x.passId));
    if (ids.every(id => done.has(id))) w++; else break;
  }
  return w;
}
export function markReached(data) {
  const c = data.cycle, abs = trainingAbsWeek(data);
  if (abs <= Math.max(c.weekOverride?.week || 1, c.reached?.from === overrideKey(c) ? c.reached.abs : 0)) return false;
  c.reached = { abs, from: overrideKey(c) }; return true;
}
// Ret ugen i hånden (1..length). Vælges den uge, man allerede er i, sker der intet. Cyklussens nummer bevares.
export function setWeek(data, week, day = today()) {
  const c = data.cycle, len = c.length || 8, cur = trainingAbsWeek(data);
  if (weekInCycle(cur, len) === week) return false;
  c.weekOverride = { week: Math.floor((cur - 1) / len) * len + week, setOn: day }; delete c.reached;
  return true;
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
// Dage, hvor øvelsen blev byttet ud, tæller ikke med. Har pladsen ingen historik endnu, bruges samme øvelse (navn) fra andre pas.
export function historyFor(data, exerciseId, exceptSessionId, name) {
  const find = (ok) => { const out = []; for (const s of data.sessions) { if (s.deleted || s.id === exceptSessionId) continue; for (const e of s.entries) if (e.sets.length && ok(e)) out.push({ session: s, entry: e }); } return out; };
  let out = find(e => e.exerciseId === exerciseId && !e.swappedFrom);
  if (!out.length && name) out = find(e => normName(e.name) === normName(name));
  return out.sort((a, b) => sortKey(b.session) - sortKey(a.session));
}
// ---------- Dato, varianter og navigation i et pas ----------
export const dayOf = (iso) => new Date(iso).toLocaleDateString('sv-SE');
// Et pas kan være åbnet dage før, det laves. Datoen følger derfor det seneste loggede sæt, ikke åbningen.
export function markSet(s, at = now()) {
  const before = s.lastSetAt || s.startedAt;
  if (!before || new Date(at) - new Date(before) > 4 * 3600e3) s.startedAt = at;
  s.lastSetAt = at;
}
// Varighed i minutter. Afsluttes passet først længe efter seneste sæt (glemt åbent), regnes der til seneste sæt.
export function minsOf(s) {
  if (!s.startedAt || !s.finishedAt) return null;
  const fin = new Date(s.finishedAt), last = s.lastSetAt ? new Date(s.lastSetAt) : fin;
  return Math.max(1, Math.round(((fin - last > 3600e3 ? last : fin) - new Date(s.startedAt)) / 60000));
}
export function stampDone(s, absWeek, len, at = now()) {
  if (s.lastSetAt) s.date = dayOf(s.lastSetAt);
  s.weekNo = absWeek; s.week = weekInCycle(absWeek, len); s.status = 'done'; s.finishedAt = at;
}
// Varianter: ex.alts = navne, der kan bruges i stedet (fx Smith machine). Den sidst brugte findes i historikken.
export function lastVariant(data, ex) {
  let best = null;
  for (const s of data.sessions) {
    if (s.deleted || s.status !== 'done') continue;
    for (const e of s.entries) if (e.exerciseId === ex.id && e.sets.length && (!best || sortKey(s) >= sortKey(best.s))) best = { s, e };
  }
  return best?.e.swappedFrom ? (ex.alts || []).find(n => normName(n) === normName(best.e.name)) || null : null;
}
export function setVariant(entry, base, name) {
  if (normName(name) === normName(base)) { entry.name = base; delete entry.swappedFrom; delete entry.swapNote; } else { entry.swappedFrom = base; entry.name = name; }
}
export function newEntry(data, ex) {
  const e = { exerciseId: ex.id, name: ex.name, sets: [], pauseDone: [], note: '' }, v = lastVariant(data, ex);
  if (v) setVariant(e, ex.name, v);
  return e;
}
// Næste/forrige øvelse. partnerOf(i) = supersettets anden halvdel eller -1. Næste springer over partneren, for den skifter man til i parret.
export function stepIdx(n, idx, d, partnerOf) {
  const p = partnerOf(idx); let j = idx + d;
  if (j === p) j += d;
  if (j < 0 || j >= n) return p === idx + d ? p : -1;
  const q = partnerOf(j); return d < 0 && q >= 0 && q < j ? q : j;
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
// Dagsform (session.form): 'frisk' | 'træt' | 'ufokuseret'. Uden mærke regnes passet som friskt.
export const FORMS = { frisk: 'Frisk', 'træt': 'Træt', ufokuseret: 'Ufokuseret' };
export const isOff = (s) => s?.form === 'træt' || s?.form === 'ufokuseret';
// Det pas, dagens forslag bygger på: seneste pas uden dårlig dagsform fra de sidste 28 dage, ellers seneste pas.
// history: fra historyFor(), nyeste først.
export function pickReference(history, now = new Date()) {
  const last = history[0] || null;
  if (!last || !isOff(last.session)) return last;
  return history.find(h => !isOff(h.session) && h.session.date && now - toDate(h.session.date) <= 28 * 864e5) || last;
}
// Tidligere noter til en øvelse, nyeste først (også når øvelsen blev sprunget over).
export function notesFor(data, exerciseId, exceptSessionId, name) {
  const out = [];
  for (const s of data.sessions) {
    if (s.deleted || s.id === exceptSessionId) continue;
    for (const e of s.entries) if (e.note?.trim() && (exerciseId ? e.exerciseId === exerciseId && !e.swappedFrom : normName(e.name) === normName(name))) out.push({ session: s, entry: e });
  }
  return out.sort((a, b) => sortKey(b.session) - sortKey(a.session));
}

export function suggestNext(history, variant, block) {
  const ref = pickReference(history);
  const last = ref?.entry.sets?.filter(x => x.kg > 0 && x.reps > 0);
  if (!last || !last.length) return null;
  const { sets: nTgt, repLo, repHi } = parseTarget(variant?.text || '');
  const n = Math.max(nTgt || last.length, 1);
  const lastAt = (j) => last[Math.min(j, last.length - 1)];
  const top = Math.max(...last.map(x => +x.kg));
  const build = (f) => Array.from({ length: n }, (_, j) => f(lastAt(j), j));
  const from = ref !== history[0] ? `Sidst var du ${history[0].session.form}, så målet bygger på dit pas ${toDate(ref.session.date).toLocaleDateString('da-DK', { day: 'numeric', month: 'short' })} ` : '';
  const wrap = (sets, why) => ({ sets, kg: sets[0].kg, reps: sets[0].reps, why: from ? from + '· ' + why.replace(/ sidst/, ' dér') : why });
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
    ...remote, ...local, // ukendte felter bevares, så en ældre app-version ikke sletter nye data
    schemaVersion: 1,
    cycle: newer(local.cycle, remote.cycle),
    program: newer(local.program, remote.program),
    targets: mergeList(local.targets, remote.targets),
    sessions: mergeList(local.sessions, remote.sessions),
    activities: mergeList(local.activities, remote.activities),
    library: mergeList(local.library, remote.library),
    groups: mergeList(local.groups, remote.groups),
  };
}

// ---------- Øvelsesbibliotek ----------
// data.library = én post pr. øvelse (styrke, mobilitet, skulder) med link, teknik og standarddosis.
// Navnet binder: programmets øvelser, pauseøvelser og opvarmning med samme navn hører til samme post.
// Programmet beholder sin egen kopi af teksterne, så pas virker alene (offline, AI-skills, ældre app).
export const normName = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
export const KINDS = { styrke: 'Styrke', mobilitet: 'Mobilitet', skulder: 'Skulder', opvarmning: 'Opvarmning' };
// Kategorier er faste, grupperne under dem (muskelgrupper) ligger i data.groups og kan tilføjes, omdøbes og slettes i appen.
export const CATS = { push: 'Push', pull: 'Pull', ben: 'Ben', core: 'Core', mobilitet: 'Mobilitet', opvarmning: 'Opvarmning' };
const SEED = { push: ['Bryst', 'Skuldre', 'Triceps'], pull: ['Ryg', 'Bagskulder', 'Biceps', 'Underarme'], ben: ['Eksplosivt', 'Forlår', 'Baglår', 'Baller', 'Lyske', 'Lægge'], core: ['Mave og core'],
  mobilitet: ['Hofte og lyske', 'Ryg og skulder', 'Baglår', 'Ankel og balance', 'Skulder, genoptræning'], opvarmning: ['Overkrop', 'Underkrop', 'Opvarmningssæt'] };
export const REHAB = 'mobilitet-skulder-genoptraening';
export const catGroups = (d, cat) => (d.groups || []).filter(g => !g.deleted && g.cat === cat);
export const groupOf = (d, x) => (d.groups || []).find(g => g.id === x.grp && !g.deleted) || null;
export const catOf = (d, x) => groupOf(d, x)?.cat || (x.kind === 'opvarmning' ? 'opvarmning' : isMob(x) ? 'mobilitet' : 'andet');
export const kindOf = (g) => (g.cat === 'opvarmning' ? 'opvarmning' : g.id === REHAB ? 'skulder' : g.cat === 'mobilitet' ? 'mobilitet' : 'styrke');
export function addGroup(d, cat, name) {
  const n = String(name || '').trim(); if (!n || !CATS[cat]) return null;
  const same = catGroups(d, cat).find(g => normName(g.name) === normName(n)); if (same) return same;
  const id = `${cat}-${slug(n)}`, g = { id: (d.groups ||= []).some(x => x.id === id) ? `${id}-${uid()}` : id, cat, name: n, updatedAt: now() };
  d.groups.push(g); return g;
}
export const isMob = (x) => !!x?.kind && x.kind !== 'styrke';
const TXT = ['video', 'steps', 'focus', 'why', 'whyEx', 'src'];
const slug = (s) => normName(s).replace(/æ/g, 'ae').replace(/ø/g, 'oe').replace(/å/g, 'aa').normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';
export const libItems = (d) => (d.library || []).filter(x => !x.deleted);
export const libFind = (d, name) => libItems(d).find(x => normName(x.name) === normName(name)) || null;
// "2×8/side" bruges som den er; "60 sek" bliver "1 × 60 sek", så antal sæt altid kan læses.
export const normDose = (t) => { const s = String(t || '').trim(); return /\d\s*[×x]\s*\d/i.test(s) ? s : /\d/.test(s) ? `1 × ${s}` : '2 × 8'; };

export function libNew(d, f) {
  const base = 'lib-' + slug(f.name), mob = isMob(f), dose = f.kind === 'opvarmning' ? f.dose || '1 × 10' : normDose(f.dose);
  return {
    id: (d.library || []).some(x => x.id === base) ? `${base}-${uid()}` : base, name: f.name.trim(), kind: f.kind || 'styrke', ...(f.grp || f.kind === 'skulder' ? { grp: f.grp || REHAB } : {}),
    ...Object.fromEntries(TXT.map(k => [k, f[k] || ''])),
    ...(mob ? { dose } : { std: f.std || '3 × 8-10', hyp: f.hyp || '3 × 10-12', deload: f.deload || '2 × 8 @ RPE 6' }),
    restSec: f.restSec ?? (mob ? 0 : 90), updatedAt: now(),
  };
}
// Alle steder en øvelse bruges
export function libUses(d, name) {
  const n = normName(name), out = [];
  for (const p of d.program.passes) {
    for (const w of p.warmup || []) if (normName(w.step) === n) out.push({ as: 'opvarmning', pass: p, o: w });
    for (const e of p.exercises) {
      if (normName(e.name) === n) out.push({ as: 'øvelse', pass: p, ex: e, o: e });
      if (e.pause && normName(e.pause.name) === n) out.push({ as: 'pause', pass: p, ex: e, o: e.pause });
    }
  }
  return out;
}
// Fylder biblioteket op fra programmet og henter tekster, som en AI har rettet direkte i programmet. true = noget blev ændret.
export function ensureLibrary(d) {
  d.library ||= [];
  const seen = new Set(), fresh = new Map(); let changed = false;
  // Fast, gammelt stempel: startgrupperne må aldrig overskrive en gruppe, der er omdøbt eller slettet på en anden enhed.
  if (!d.groups?.length) { d.groups = Object.entries(SEED).flatMap(([cat, ns]) => ns.map(name => ({ id: `${cat}-${slug(name)}`, cat, name, updatedAt: '2026-12-25T00:00:00.000Z' }))); changed = true; }
  const take = (f) => {
    const n = normName(f.name); if (!n) return;
    if (seen.has(n)) { const it = fresh.get(n); if (it?.dose && f.dose && !/\d/.test(it.raw) && /\d/.test(f.dose)) { it.dose = it.kind === 'opvarmning' ? f.dose : normDose(f.dose); it.raw = f.dose; } return; }
    seen.add(n);
    const it = libFind(d, f.name);
    if (!it) {
      const old = d.library.find(x => x.deleted && normName(x.name) === n);
      if (old) { delete old.deleted; old.updatedAt = now(); }
      else { const x = libNew(d, f); if (x.dose) x.raw = f.dose || ''; d.library.push(x); fresh.set(n, x); }
      changed = true; return;
    }
    const diff = TXT.filter(k => f[k] && f[k] !== it[k]);
    if (diff.length) { diff.forEach(k => { it[k] = f[k]; }); it.updatedAt = now(); changed = true; }
  };
  const all = d.program.passes.flatMap(p => p.exercises);
  for (const e of all) take({ ...e, std: e.variants?.std?.text, hyp: e.variants?.hyp?.text, deload: e.variants?.deload?.text, dose: e.variants?.std?.text });
  for (const e of all) if (e.pause?.name) take({ name: e.pause.name, kind: e.pause.kind || 'mobilitet', video: e.pause.link, steps: e.pause.steps, why: e.pause.why, dose: e.pause.dose });
  for (const p of d.program.passes) for (const w of p.warmup || []) take({ name: w.step, kind: 'opvarmning', dose: w.dose });
  for (const x of fresh.values()) delete x.raw;
  return changed;
}
// Ret en post. Kun det, der faktisk blev ændret, skrives ud i passene. Dosis er en standard og ændrer ikke eksisterende pas.
export function libUpdate(d, item, f) {
  const uses = libUses(d, item.name), ch = ['name', 'kind', ...TXT].filter(k => f[k] !== undefined && f[k] !== (item[k] ?? ''));
  for (const u of uses) for (const k of ch) {
    if (u.as === 'opvarmning') { if (k === 'name') u.o.step = f.name; }
    else if (u.as === 'pause') { if (k === 'name') u.o.name = f.name; else if (k === 'video') u.o.link = f.video; else if (k === 'steps' || k === 'why') u.o[k] = f[k]; else if (k === 'kind' && (f.kind === 'mobilitet' || f.kind === 'skulder')) u.o.kind = f.kind; }
    else u.o[k] = f[k];
  }
  Object.assign(item, f, { updatedAt: now() });
  if (isMob(item) && item.kind !== 'opvarmning') item.dose = normDose(item.dose);
  return uses.length && ch.length > 0;
}
export function exFromLib(item, passId) {
  const mob = isMob(item), v = (t) => ({ text: t }), dose = mob ? normDose(item.dose) : '';
  return {
    id: `${passId}-${uid()}`, name: item.name, group: '', restSec: +item.restSec || 0, ...(mob ? { kind: item.kind } : {}),
    ...Object.fromEntries(TXT.map(k => [k, item[k] || ''])),
    variants: mob ? { std: v(dose), hyp: v(dose), deload: v(dose) } : { std: v(item.std), hyp: v(item.hyp), deload: v(item.deload) }, pause: null,
  };
}
export const pauseFromLib = (item, dose) => ({ name: item.name, dose: dose || item.dose || '2×8', link: item.video || '', kind: item.kind === 'skulder' ? 'skulder' : 'mobilitet', steps: item.steps || '', why: item.why || '', when: 'mellem' });
// Flere på én gang: én pr. linje, "navn | link | dosis" (link og dosis i vilkårlig rækkefølge, begge valgfri).
export function parseBulk(text) {
  return String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const video = l.match(/https?:\/\/[^\s|]+/)?.[0] || '', parts = l.replace(video, '|').split('|').map(x => x.trim().replace(/^[-–:,;]+|[-–:,;]+$/g, '').trim()).filter(Boolean);
    return { name: parts[0] || '', video, dose: parts[1] || '' };
  });
}

// ---------- CSV til analyse (AI/regneark). Bruges af appen ved synk og af export-csv.mjs ----------
const q = (v) => (v == null ? '' : /[",;\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
const row = (a) => a.map(q).join(';');
const r1 = (x) => (x ? Math.round(x * 10) / 10 : '');
export function toCsv(d) {
  const passName = (id) => d.program.passes.find(p => p.id === id)?.name || '';
  const done = d.sessions.filter(s => !s.deleted && s.status !== 'active');
  const sets = [row(['dato', 'uge_nr', 'uge_i_cyklus', 'blok', 'pas', 'pas_navn', 'oevelse_id', 'oevelse', 'byttet_fra', 'saet_nr', 'kg', 'reps', 'e1rm_kg', 'volumen_kg', 'pauseoevelse_udfoert', 'mobilitet_saet', 'note_oevelse', 'note_pas', 'kilde', 'session_id'])];
  const sess = [row(['session_id', 'dato', 'start', 'slut', 'varighed_min', 'pas', 'pas_navn', 'uge_nr', 'uge_i_cyklus', 'blok', 'oevelser_logget', 'saet', 'volumen_kg', 'opvarmning_udfoert', 'opvarmning_total', 'opvarmning_sprunget_over', 'mobilitet_saet', 'note', 'kilde', 'dagsform'])];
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
    const mins = minsOf(s) ?? '';
    sess.push(row([s.id, s.date, s.startedAt, s.finishedAt, mins, s.passId, passName(s.passId), s.weekNo, s.week, s.block, logged, nSets, Math.round(vol), s.imported ? '' : wu, s.imported ? '' : wuTot, s.warmupSkipped ? 'ja' : '', mob || '', s.note, kilde, s.form || '']));
  }
  const acts = [row(['dato', 'type', 'minutter', 'km', 'tempo_min_pr_km', 'kcal', 'gns_puls', 'note', 'id'])];
  for (const a of d.activities.filter(a => !a.deleted)) acts.push(row([a.date, a.type, a.minutes, a.km, a.km && a.minutes ? (a.minutes / a.km).toFixed(2) : '', a.kcal, a.hr, a.note, a.id]));
  return { 'program.md': toProgramMd(d), 'sets.csv': '\ufeff' + sets.join('\n'), 'sessions.csv': '\ufeff' + sess.join('\n'), 'activities.csv': '\ufeff' + acts.join('\n') };
}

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
  const lib = libItems(d).sort((a, b) => a.name.localeCompare(b.name, 'da'));
  if (lib.length) L.push('## Øvelsesbibliotek', '| Øvelse | Kategori | Gruppe | Standard | Link |', '|---|---|---|---|---|', ...lib.map(x => `| ${x.name} | ${CATS[catOf(d, x)] || 'Uden gruppe'} | ${groupOf(d, x)?.name || ''} | ${x.dose || x.std || ''} | ${x.video || ''} |`), '');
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
  if ((m = s.match(/(\d+)\s*(?:t|time|timer)\s*(?:og\s*)?(\d+)\s*(?:min\b|minutter)/))) out.minutes = +m[1] * 60 + +m[2];
  else if (!out.minutes && (m = s.match(/(\d+(?:[.,]\d+)?)\s*(?:t\b|time\b|timer\b)/))) out.minutes = Math.round(num(m[1]) * 60);
  if ((m = s.match(/(\d{2,4})\s*kcal/))) out.kcal = +m[1];
  if ((m = s.match(/puls\D{0,6}(\d{2,3})|(\d{2,3})\s*bpm/))) out.hr = +(m[1] || m[2]);
  return out;
}
