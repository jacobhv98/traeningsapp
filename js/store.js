// Lokal lagring (localStorage) + synk mod privat GitHub-repo via Contents API.
import { mergeData, now } from './logic.js';

const KEY = 'traening.data.v1';
const CFG = 'traening.cfg.v1';

export const empty = () => ({
  schemaVersion: 1,
  cycle: { startDate: new Date().toISOString().slice(0, 10), length: 8, deloadWeek: 8, block: 'std', weekOverride: null, updatedAt: '' },
  program: { passes: [], updatedAt: '' },
  targets: [], sessions: [], activities: [],
});

export let data = JSON.parse(localStorage.getItem(KEY) || 'null') || empty();
export const cfg = Object.assign({ owner: 'jacobhv98', repo: 'traening-data', path: 'data.json', token: '', lastSync: '', dirty: false },
  JSON.parse(localStorage.getItem(CFG) || '{}'));

export function save(markDirty = true) {
  localStorage.setItem(KEY, JSON.stringify(data));
  if (markDirty) cfg.dirty = true;
  saveCfg();
}
export const saveCfg = () => localStorage.setItem(CFG, JSON.stringify(cfg));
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

async function gh(method, body) {
  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${cfg.path}`;
  const res = await fetch(url, {
    method, cache: 'no-store',
    headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 404 && method === 'GET') return null;
  if (!res.ok) throw new Error(`GitHub svarede ${res.status}. ${res.status === 401 ? 'Tokenet er ugyldigt eller udløbet.' : res.status === 409 ? 'Filen blev ændret samtidig. Prøv igen.' : ''}`);
  return res.json();
}

// Hent fjern-data, flet med lokale data, skriv det flettede tilbage. Én GET + højst én PUT.
export async function sync() {
  if (!cfg.token) throw new Error('Indsæt et GitHub-token under Indstillinger først.');
  const remote = await gh('GET');
  const remoteData = remote ? JSON.parse(b64decode(remote.content)) : null;
  const merged = mergeData(data, remoteData);
  const text = JSON.stringify(merged, null, 1);
  if (!remoteData || text !== JSON.stringify(remoteData, null, 1)) {
    await gh('PUT', { message: `app: synk ${new Date().toLocaleString('da-DK')}`, content: b64encode(text), sha: remote?.sha });
  }
  data = merged;
  cfg.dirty = false;
  cfg.lastSync = now();
  save(false);
}
