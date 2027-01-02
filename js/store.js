// Lokal lagring (localStorage) + synk mod privat GitHub-repo via Contents API.
import { toCsv, mergeData, now } from './logic.js';

const KEY = 'traening.data.v1';
const CFG = 'traening.cfg.v1';

export const empty = () => ({
  schemaVersion: 1,
  cycle: { startDate: new Date().toISOString().slice(0, 10), length: 8, deloadWeek: 8, block: 'std', weekOverride: null, updatedAt: '' },
  program: { passes: [], updatedAt: '' },
  targets: [], sessions: [], activities: [], library: [], groups: [],
});

// Korrupt lager må ikke give hvid skærm: start tomt, og hent fra skyen ved næste synk.
const readJson = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const stored = readJson(KEY);
export let data = Array.isArray(stored?.sessions) && Array.isArray(stored.program?.passes) && stored.cycle ? stored : empty();
export const cfg = Object.assign({ owner: 'jacobhv98', repo: 'traening-data', path: 'data.json', token: '', lastSync: '', dirty: false },
  readJson(CFG) || {});

export function save(markDirty = true) {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { document.getElementById('toast')?.replaceChildren('Telefonens lager er fuldt. Synk nu, og frigør plads.'); document.getElementById('toast')?.setAttribute('class', 'show err'); }
  if (markDirty) { cfg.dirty = true; rev++; queueSync(); }
  saveCfg();
}
export const saveCfg = () => { try { localStorage.setItem(CFG, JSON.stringify(cfg)); } catch { /* fuldt lager: save() har sagt det */ } };
// Er appen åben to steder på samme enhed, flettes den andens ændringer ind. Ellers overskriver den sidste den første.
let external = () => {};
export const onExternal = (fn) => { external = fn; };
addEventListener('storage', (e) => { if (e.key !== KEY || !e.newValue) return; try { data = mergeData(data, JSON.parse(e.newValue)); external(); } catch { /* ulæselig: behold vores */ } });
export function replaceData(d) { data = d; save(); }

// Små hjælpere der altid stempler updatedAt, så synk-fletningen virker
export const touch = (obj) => { obj.updatedAt = now(); return obj; };
export function upsert(list, item) {
  touch(item);
  const i = data[list].findIndex(x => x.id === item.id);
  if (i >= 0) data[list][i] = item; else data[list].push(item);
  save();
}

// ---- GitHub ----
function b64encode(s) {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const b64decode = (b) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\n/g, '')), c => c.charCodeAt(0)));

const NO_ACCESS = 'Tokenet har ikke adgang til traening-data. Ret tokenet på GitHub: Repository access → Only select repositories → traening-data, og Contents → Read and write.';
async function gh(method, body, path = cfg.path) {
  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${path}`;
  const res = await fetch(url, {
    method, cache: 'no-store',
    headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 404 && method === 'GET') {
    // 404 på data.json skyldes næsten altid, at tokenet ikke har adgang til repoet (GitHub skjuler private repoer).
    if (path === cfg.path) { const r = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}`, { headers: { Authorization: `Bearer ${cfg.token}` }, cache: 'no-store' }); if (r.status === 404) throw new Error(NO_ACCESS); }
    return null;
  }
  if (!res.ok) throw new Error(`GitHub svarede ${res.status}. ${res.status === 401 ? 'Tokenet er ugyldigt eller udløbet.' : res.status === 409 ? 'Filen blev ændret samtidig. Prøv igen.' : res.status === 404 || res.status === 403 ? NO_ACCESS : ''}`);
  const j = await res.json();
  // GitHub sender tomt indhold for filer over 1 MB: hent dem råt, så synk også virker, når loggen vokser.
  if (method === 'GET' && j.encoding === 'none') {
    const raw = await fetch(url, { cache: 'no-store', headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github.raw+json' } });
    if (!raw.ok) throw new Error(`GitHub svarede ${raw.status}.`);
    j.content = b64encode(await raw.text());
  }
  return j;
}

// Ernæring: privat fil ernaering.json (skrives kun af AI-skillen, appen læser). Kopi i localStorage, hentes højst hver 6. time.
const ERN = 'traening.ernaering.v3';
export const ernaeringCache = () => { try { return JSON.parse(localStorage.getItem(ERN) || 'null'); } catch { return null; } };
export async function fetchErnaering(force = false) {
  const c = ernaeringCache();
  if (!cfg.token || (!force && c && Date.now() - c.fetchedAt < 6 * 3600e3)) return false;
  try {
    const r = await gh('GET', undefined, 'ernaering.json');
    if (!r) return false;
    const d = JSON.parse(b64decode(r.content));
    localStorage.setItem(ERN, JSON.stringify({ fetchedAt: Date.now(), d }));
    return true;
  } catch { return false; }
}

// Hent fjern-data, flet med lokale data, skriv det flettede tilbage. Én GET + højst én PUT.
// ---- Automatisk synk + bekræftelse ----
// Hver ændring planlægger en synk efter 2,5 sek. Efter upload hentes filen igen og sammenlignes,
// så appen kan vise "Gemt og bekræftet" først når GitHub faktisk har dine sæt.
export const syncStatus = { state: cfg.token ? 'idle' : 'off', at: '', detail: '', msg: '' };
let listener = () => {};
export const onSyncStatus = (fn) => { listener = fn; };
const setStatus = (state, extra = {}) => { Object.assign(syncStatus, { state, msg: '' }, extra); listener(syncStatus); };
let rev = 0, syncing = false, timer;
const hasActive = () => data.sessions.some(s => s.status === 'active' && !s.deleted);

function countOf(d) {
  const ss = d.sessions.filter(x => !x.deleted && !x.imported);
  return `${ss.length} pas, ${ss.reduce((n, x) => n + x.entries.reduce((m, e) => m + e.sets.length, 0), 0)} sæt, ${d.activities.filter(x => !x.deleted).length} aktiviteter`;
}
// Alt lokalt skal findes i skyen med samme eller nyere stempel
function verified(local, remote) {
  if (!remote) return false;
  const ok = (a, b) => a.every(x => { const y = b.find(z => z.id === x.id); return y && (y.updatedAt || '') >= (x.updatedAt || ''); });
  return ok(local.sessions, remote.sessions) && ok(local.activities, remote.activities) && ok(local.targets, remote.targets) && ok(local.library || [], remote.library || []) && ok(local.groups || [], remote.groups || [])
    && (remote.program.updatedAt || '') >= (local.program.updatedAt || '');
}

export async function sync({ pushOnly = false } = {}) {
  if (!cfg.token) throw new Error('Indsæt et GitHub-token under Indstillinger først.');
  const startRev = rev;
  const remote = await gh('GET');
  const remoteData = remote ? JSON.parse(b64decode(remote.content)) : null;
  const merged = mergeData(data, remoteData);
  const text = JSON.stringify(merged, null, 1);
  if (!remoteData || text !== JSON.stringify(remoteData, null, 1)) {
    await gh('PUT', { message: `app: synk ${new Date().toLocaleString('da-DK')}`, content: b64encode(text), sha: remote?.sha });
  }
  // Bekræft: hent igen og tjek, at alle lokale poster ligger i skyen
  const check = await gh('GET');
  const checked = check ? JSON.parse(b64decode(check.content)) : null;
  // Sammenlign med det, der blev sendt. Et sæt logget imens sendes med næste synk.
  if (!verified(JSON.parse(text), checked)) throw new Error('Kunne ikke bekræfte, at data er gemt i skyen.');
  // AI-klare tabeller ved siden af data.json (kun når intet pas er i gang; fejl her stopper ikke synk)
  if (!pushOnly) {
    try {
      for (const [name, text] of Object.entries(toCsv(merged))) {
        const cur = await gh('GET', undefined, name);
        if (cur && b64decode(cur.content) === text) continue;
        await gh('PUT', { message: `app: ${name} ${new Date().toLocaleDateString('da-DK')}`, content: b64encode(text), sha: cur?.sha }, name);
      }
    } catch { /* data.json er allerede gemt og bekræftet */ }
  }
  // Også midt i et pas hentes program, bibliotek og øvrige pas ned. Ellers retter du videre på et gammelt program,
  // som så bliver det nyeste. Kun selve passet i gang beholdes, som det er på telefonen.
  const live = pushOnly ? data.sessions.filter(s => s.status === 'active' && !s.deleted) : [];
  data = mergeData(data, merged);
  // Er passet slettet eller afsluttet i skyen med nyere stempel, gælder skyen.
  for (const s of live) { const i = data.sessions.findIndex(x => x.id === s.id), m = data.sessions[i]; if (i >= 0 && !((m.deleted || m.status !== 'active') && (m.updatedAt || '') > (s.updatedAt || ''))) data.sessions[i] = s; }
  cfg.dirty = rev !== startRev;
  cfg.lastSync = now();
  save(false);
  return countOf(checked);
}

export async function runSync() {
  if (!cfg.token) return setStatus('off');
  if (!navigator.onLine) return setStatus('offline');
  if (syncing) return;
  syncing = true; setStatus('syncing');
  try {
    const detail = await sync({ pushOnly: hasActive() });
    setStatus('ok', { at: now(), detail });
  } catch (e) {
    setStatus('error', { msg: e.message });
    clearTimeout(timer); timer = setTimeout(runSync, 20000);
  } finally {
    syncing = false;
    if (cfg.dirty && syncStatus.state === 'ok') queueSync(1000);
  }
}
export function queueSync(delay = 2500) {
  if (!cfg.token) return;
  clearTimeout(timer);
  setStatus(navigator.onLine ? 'pending' : 'offline');
  timer = setTimeout(runSync, delay);
}
addEventListener('online', () => runSync());
addEventListener('offline', () => setStatus('offline'));
// Ingen ekstra netværkskald ved hvert faneskift: synk kun ved ændringer, eller hvis sidste synk er over 10 min gammel.
document.addEventListener('visibilitychange', () => { if (!cfg.token) return; if (cfg.dirty) runSync(); else if (document.visibilityState === 'visible' && (!cfg.lastSync || Date.now() - new Date(cfg.lastSync) > 600000)) runSync(); });
