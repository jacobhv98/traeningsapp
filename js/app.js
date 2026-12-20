import { data, cfg, save, saveCfg, upsert, touch, sync, replaceData } from './store.js';
import * as L from './logic.js';

const $ = (s) => document.querySelector(s);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kgTxt = (n) => (n == null ? '–' : String(+n.toFixed(2)).replace('.', ','));
const DAYS = ['søndag', 'mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag'];
const BLOCK = { std: 'Standard', hyp: 'Hypertrofi-blok', deload: 'Deload' };
const passById = (id) => data.program.passes.find(p => p.id === id);
const exById = (id) => { for (const p of data.program.passes) for (const e of p.exercises) if (e.id === id) return e; return null; };
const active = () => data.sessions.find(s => s.status === 'active' && !s.deleted);
const week = () => L.currentWeek(data.cycle);
const block = () => L.activeBlock(data.cycle, week());

let rest = JSON.parse(localStorage.getItem('traening.rest') || 'null'); // { until, exId, setIdx }
let tick = null;

// ---------------- Router ----------------
const routes = {
  '': home, opvarmning: warmup, pas: session, historik: history, aktivitet: activity,
  program: programView, indstillinger: settings,
};
function render() {
  clearInterval(tick); tick = null;
  const [name, ...args] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  (routes[name] || home)(...args);
  document.querySelectorAll('.tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === (name || '')));
  window.scrollTo(0, 0);
}
const go = (h) => { if (location.hash === h) render(); else location.hash = h; };
window.addEventListener('hashchange', render);

// Én klik-handler for hele appen: data-act="navn" + data-* som argumenter
const acts = {};
app.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (el) { ev.preventDefault(); acts[el.dataset.act]?.(el.dataset, el); }
});

// ---------------- Hjem ----------------
function home() {
  const w = week(), b = block(), a = active();
  const dow = new Date().getDay();
  const todays = data.program.passes.find(p => p.weekday === dow);
  const lastAct = data.activities.filter(x => !x.deleted).sort((x, y) => y.date.localeCompare(x.date))[0];
  if (!data.program.passes.length) return onboarding();
  app.innerHTML = `
  <section class="week ${b}">
    <div class="week-num"><span class="big">${w}</span><span class="of">af ${data.cycle.length}</span></div>
    <div class="week-meta"><b>Uge ${w}</b><span>${BLOCK[b]}</span>${b === 'deload' ? '<span class="tag blue">Deload: halve sæt, RPE maks 6</span>' : ''}</div>
  </section>
  <section class="pad">
    ${a ? `<a class="btn primary wide" href="#/pas">Fortsæt ${esc(passById(a.passId)?.name)} (pas ${esc(a.passId)})</a>` : ''}
    <h2 class="h2">${a ? 'Eller skift til et andet pas' : 'Hvad træner du i dag?'}</h2>
    <div class="passes">
      ${data.program.passes.map(p => `
        <button class="pass ${!a && todays === p ? 'today' : ''} ${a?.passId === p.id ? 'running' : ''}" data-act="start" data-pass="${p.id}">
          <span class="letter">${esc(p.id)}</span>
          <span><b>${esc(p.name)}</b><small>${p.exercises.length} øvelser${todays === p ? `, planlagt ${DAYS[p.weekday]}` : ''}</small></span>
        </button>`).join('')}
    </div>
    <h2 class="h2">Seneste aktivitet</h2>
    ${lastAct ? `<p>${esc(lastAct.type)}${lastAct.minutes ? `, ${lastAct.minutes} min` : ''}${lastAct.km ? `, ${kgTxt(lastAct.km)} km` : ''} <small class="muted">${fmtDate(lastAct.date)}</small></p>` : '<p class="muted">Ingen endnu.</p>'}
    <a class="btn" href="#/aktivitet">Registrér aktivitet</a>
    ${syncBox()}
  </section>`;
}
// Første gang: forbind til det private data-repo. Programmet hentes derfra.
function onboarding() {
  const url = 'https://github.com/settings/personal-access-tokens/new?name=Tr%C3%A6ningsapp&description=Synk+af+tr%C3%A6ningsdata&target_name=jacobhv98&expires_in=none&contents=write';
  app.innerHTML = `<section class="pad"><h1 class="display">Forbind din træning</h1>
    <p class="lead">Dit program og dine logs ligger privat på din GitHub. Det skal kun gøres én gang.</p>
    <ol class="steps">
      <li><a class="btn wide" href="${url}" target="_blank" rel="noopener">Opret token på GitHub</a>
        <small>Vælg <b>Only select repositories</b> og <b>traening-data</b>. Contents skal stå på <b>Read and write</b>. Tryk <b>Generate token</b> og kopiér det.</small></li>
      <li><form id="tf" class="form"><label>Indsæt token<input name="token" type="password" autocomplete="off" required placeholder="github_pat_…"></label>
        <button class="btn primary wide">Forbind og hent mit program</button></form></li>
    </ol></section>`;
  $('#tf').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    cfg.token = new FormData(ev.target).get('token').trim(); saveCfg();
    try { await sync(); toast('Program hentet'); } catch (e) { toast(e.message, true); }
    render();
  });
}
// Synk i baggrunden efter vigtige handlinger. Fejler stille (fx offline) og prøves igen næste gang.
async function autoSync() {
  if (!cfg.token || !navigator.onLine) return;
  try { await sync(); } catch { /* prøves igen ved næste handling eller opstart */ }
}
function syncBox() {
  return `<div class="syncbox">
    <span>${cfg.dirty ? 'Ændringer er ikke synket' : cfg.lastSync ? `Synket ${fmtDateTime(cfg.lastSync)}` : 'Aldrig synket'}</span>
    <button class="btn small" data-act="sync">Synk nu</button></div>`;
}
const fmtDate = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('da-DK', { day: 'numeric', month: 'short' }) : 'uden dato');
const fmtDateTime = (iso) => new Date(iso).toLocaleString('da-DK', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

acts.sync = async (_, el) => {
  el.disabled = true; el.textContent = 'Synker…';
  try { await sync(); toast('Synket'); } catch (e) { toast(e.message, true); }
  render();
};
// Tryk på et pas = start det med det samme. Er et andet pas i gang, kan det kasseres (forkert valg).
acts.start = ({ pass }) => {
  const p = passById(pass), a = active();
  if (a && a.passId === pass) return go('#/pas');
  if (a && !discard(a, `Du har pas ${a.passId} i gang. Skift til ${p.name}?`)) return;
  const s = {
    id: L.uid(), date: L.today(), passId: p.id, week: week(), block: block(), status: 'active', cursor: 0, warmupDone: [],
    entries: p.exercises.map(e => ({ exerciseId: e.id, name: e.name, sets: [], pauseDone: [], note: '' })), note: '',
  };
  upsert('sessions', s);
  go('#/pas');
};
// Kassér et pas i gang. Er der logget sæt, nævnes det, så intet forsvinder ved et uheld.
function discard(s, question) {
  const logged = s.entries.reduce((n, e) => n + e.sets.length, 0);
  if (!confirm(`${question}${logged ? `\n\n${logged} loggede sæt i pas ${s.passId} slettes.` : ''}`)) return false;
  s.deleted = true; s.status = 'cancelled'; upsert('sessions', s);
  rest = null; localStorage.removeItem('traening.rest');
  return true;
}
acts.cancel = () => { const s = active(); if (discard(s, `Fortryd pas ${s.passId}: ${passById(s.passId)?.name}?`)) { toast('Passet er fortrudt'); go('#/'); } };

// ---------------- Opvarmning ----------------
function warmup() {
  const s = active(); if (!s) return go('#/');
  const p = passById(s.passId);
  app.innerHTML = `<section class="pad">
    <p class="crumb">Pas ${esc(p.id)}: ${esc(p.name)}</p>
    <h1 class="display">Opvarmning</h1>
    <ol class="checklist">${p.warmup.map((w, i) => `
      <li><button class="check ${s.warmupDone[i] ? 'done' : ''}" data-act="wu" data-i="${i}">
        <span class="box"></span><span><b>${esc(w.step)}</b><small>${esc(w.dose)}</small></span></button></li>`).join('')}
    </ol>
    <a class="btn primary wide" href="#/pas">Start første øvelse</a>
  </section>`;
}
acts.wu = ({ i }) => { const s = active(); s.warmupDone[i] = !s.warmupDone[i]; upsert('sessions', s); render(); };

// ---------------- Session (én øvelse ad gangen) ----------------
function session() {
  const s = active(); if (!s) return go('#/');
  const p = passById(s.passId);
  const idx = Math.min(s.cursor || 0, s.entries.length - 1);
  const entry = s.entries[idx];
  const ex = exById(entry.exerciseId) || { name: entry.name, variants: {}, restSec: 90 };
  const variant = ex.variants?.[s.block] || ex.variants?.std || { text: '' };
  const hist = L.historyFor(data, entry.exerciseId, s.id);
  const last = hist[0];
  const target = data.targets.find(t => t.id === entry.exerciseId && !t.deleted);
  const sugg = L.suggestNext(hist, variant, s.block);
  const planned = L.parseTarget(variant.text).sets;
  const n = entry.sets.length;
  const seed = entry.sets[n - 1] || last?.entry.sets[Math.min(n, last.entry.sets.length - 1)] || { kg: 0, reps: L.parseTarget(variant.text).repLo || 8 };
  const resting = rest && rest.exId === entry.exerciseId && rest.until > Date.now();
  const pz = ex.pause;

  app.innerHTML = `
  <section class="ex">
    <div class="topbar">
      <button class="btn small ghost" data-act="cancel">Forkert pas</button>
      ${p.warmup?.length ? '<a class="btn small ghost" href="#/opvarmning">Opvarmning</a>' : ''}
    </div>
    <div class="ex-top">
      <span class="crumb">${esc(p.name)}, øvelse ${idx + 1} af ${s.entries.length}</span>
      <span class="tag ${s.block === 'deload' ? 'blue' : ''}">Uge ${s.week}</span>
    </div>
    <h1 class="ex-name">${esc(entry.name)}</h1>
    ${entry.swappedFrom ? `<p class="swap">I stedet for ${esc(entry.swappedFrom)}${entry.swapNote ? `: ${esc(entry.swapNote)}` : ''}</p>` : ''}
    <p class="ex-target">${esc(variant.text)}${ex.restSec ? `<span>pause ${fmtRest(ex.restSec)}</span>` : '<span>superset, ingen pause</span>'}</p>
    <dl class="ref">
      <div><dt>Sidst</dt><dd>${last ? `${esc(L.fmtSets(last.entry.sets)) || esc(last.entry.note) || '–'} <small>${last.session.date ? fmtDate(last.session.date) : `uge ${last.session.week}`}</small>` : 'Ingen data'}</dd></div>
      ${target ? `<div><dt>Coach</dt><dd>${esc(target.text)}${target.note ? ` <small>${esc(target.note)}</small>` : ''}</dd></div>` : ''}
      ${sugg ? `<div><dt>Forslag</dt><dd>${esc(sugg)}</dd></div>` : ''}
    </dl>
    ${last?.entry.note ? `<p class="lastnote">Note sidst: ${esc(last.entry.note)}</p>` : ''}

    <ol class="sets">
      ${entry.sets.map((st, i) => `<li class="logged"><span class="sn">${i + 1}</span><span class="val">${kgTxt(st.kg)}<i>kg</i> × ${st.reps}</span>
        <span class="pz ${entry.pauseDone[i] === true ? 'ok' : entry.pauseDone[i] === false ? 'no' : ''}" title="Pauseøvelse"></span>
        <button class="x" data-act="delset" data-i="${i}" aria-label="Slet sæt ${i + 1}">×</button></li>`).join('')}
    </ol>

    ${resting ? restPanel(pz) : `
    <div class="entry">
      <div class="stepper"><button data-act="step" data-f="kg" data-d="-2.5" aria-label="Mindre vægt">−</button>
        <label><input id="kg" inputmode="decimal" value="${kgTxt(seed.kg)}"><span>kg</span></label>
        <button data-act="step" data-f="kg" data-d="2.5" aria-label="Mere vægt">+</button></div>
      <div class="stepper"><button data-act="step" data-f="reps" data-d="-1" aria-label="Færre reps">−</button>
        <label><input id="reps" inputmode="numeric" value="${seed.reps ?? ''}"><span>reps</span></label>
        <button data-act="step" data-f="reps" data-d="1" aria-label="Flere reps">+</button></div>
      <button class="btn primary wide log" data-act="log">Log sæt ${n + 1}${planned ? ` af ${planned}` : ''}</button>
    </div>
    ${pauseCard(pz, false)}`}

    ${ex.notes ? `<p class="fixnote"><b>Dine noter</b>${esc(ex.notes)}</p>` : ''}
    <details class="cue"><summary>Udførelse</summary><p>${esc(ex.cue || '')}</p>${ex.video ? `<a href="${esc(ex.video)}" target="_blank" rel="noopener">Video</a>` : ''}</details>

    <label class="note">Note til i dag <small>gemmes i loggen, Claude læser den</small><textarea id="exnote" rows="2" placeholder="Fx for tungt, ondt i skulderen, ny maskine">${esc(entry.note)}</textarea></label>

    <div class="row">
      <button class="btn" data-act="swap">${entry.swappedFrom ? 'Ret udskiftning' : 'Lavede en anden øvelse'}</button>
      <button class="btn" data-act="skipEx">${entry.skipped ? 'Fortryd spring over' : 'Spring over'}</button>
    </div>
    ${swapOpen ? `<div class="swapform form">
      <label>Øvelse jeg lavede i stedet for ${esc(entry.swappedFrom || entry.name)}<input id="swapname" value="${esc(entry.swappedFrom ? entry.name : '')}" placeholder="Fx DB Bench Press"></label>
      <label>Hvorfor <small>valgfrit</small><input id="swapwhy" value="${esc(entry.swapNote)}" placeholder="Fx bænken var optaget"></label>
      <div class="row"><button class="btn primary" data-act="saveSwap">Gem</button>${entry.swappedFrom ? '<button class="btn" data-act="undoSwap">Fortryd</button>' : ''}</div>
    </div>` : ''}
    <nav class="exnav">
      <button class="btn" data-act="move" data-d="-1" ${idx === 0 ? 'disabled' : ''}>Forrige</button>
      ${idx < s.entries.length - 1 ? '<button class="btn primary" data-act="move" data-d="1">Næste øvelse</button>' : '<button class="btn primary" data-act="finish">Afslut pas</button>'}
    </nav>
    <div class="dots">${s.entries.map((e, i) => `<button class="dot ${i === idx ? 'cur' : ''} ${e.sets.length ? 'has' : ''} ${e.skipped ? 'skip' : ''}" data-act="jump" data-i="${i}" aria-label="${esc(e.name)}"></button>`).join('')}</div>
  </section>`;

  $('#exnote').addEventListener('change', (e) => { entry.note = e.target.value; upsert('sessions', s); });
  if (resting) startTick();
}
const fmtRest = (sec) => (sec >= 60 ? `${Math.floor(sec / 60)}${sec % 60 ? `:${String(sec % 60).padStart(2, '0')}` : ''} min` : `${sec} sek`);

function pauseCard(pz, big) {
  if (!pz) return '';
  return `<div class="pausecard ${pz.kind} ${big ? 'big' : ''}">
    <span class="pk">${pz.kind === 'skulder' ? 'Skulder-genoptræning' : 'Mobilitet'} i pausen</span>
    <b>${esc(pz.name)}</b><span class="dose">${esc(pz.dose)}</span>
    ${pz.link ? `<a href="${esc(pz.link)}" target="_blank" rel="noopener">Se øvelsen</a>` : ''}</div>`;
}
function restPanel(pz) {
  return `<div class="rest">
    <div class="clock" id="clock">${clockText()}</div>
    ${pauseCard(pz, true)}
    <div class="row">
      ${pz ? '<button class="btn ok" data-act="pz" data-v="1">Udført</button><button class="btn" data-act="pz" data-v="0">Sprang over</button>' : ''}
    </div>
    <button class="btn ghost wide" data-act="endrest">Klar til næste sæt</button>
  </div>`;
}
function clockText() {
  const left = Math.max(0, Math.round((rest.until - Date.now()) / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}
// Tæller kun mens pausen vises og skærmen er synlig: ingen baggrundsarbejde.
function startTick() {
  tick = setInterval(() => {
    if (document.hidden) return;
    if (!rest || rest.until <= Date.now()) { clearInterval(tick); rest = null; localStorage.removeItem('traening.rest'); navigator.vibrate?.(300); render(); return; }
    const c = $('#clock'); if (c) c.textContent = clockText();
  }, 1000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && location.hash.startsWith('#/pas')) render(); });

acts.step = ({ f, d }) => {
  const el = $('#' + f);
  const v = parseFloat(el.value.replace(',', '.')) || 0;
  el.value = kgTxt(Math.max(0, v + parseFloat(d)));
};
acts.log = () => {
  const s = active(), entry = s.entries[s.cursor || 0];
  const kg = parseFloat($('#kg').value.replace(',', '.')) || 0;
  const reps = parseInt($('#reps').value, 10);
  if (!reps) return toast('Skriv antal reps', true);
  entry.sets.push({ kg, reps });
  entry.skipped = undefined;
  upsert('sessions', s);
  const ex = exById(entry.exerciseId);
  if (ex?.restSec) { rest = { until: Date.now() + ex.restSec * 1000, exId: entry.exerciseId, setIdx: entry.sets.length - 1 }; localStorage.setItem('traening.rest', JSON.stringify(rest)); }
  render();
};
acts.pz = ({ v }) => {
  const s = active(), entry = s.entries[s.cursor || 0];
  if (rest) entry.pauseDone[rest.setIdx] = v === '1';
  upsert('sessions', s);
  toast(v === '1' ? 'Pauseøvelse udført' : 'Sprunget over');
  render();
};
acts.endrest = () => { swapOpen = false; rest = null; localStorage.removeItem('traening.rest'); render(); };
acts.delset = ({ i }) => {
  const s = active(), entry = s.entries[s.cursor || 0];
  if (!confirm(`Slet sæt ${+i + 1}?`)) return;
  entry.sets.splice(+i, 1); entry.pauseDone.splice(+i, 1);
  upsert('sessions', s); render();
};
acts.move = ({ d }) => { const s = active(); s.cursor = Math.max(0, Math.min(s.entries.length - 1, (s.cursor || 0) + +d)); upsert('sessions', s); acts.endrest(); };
acts.jump = ({ i }) => { const s = active(); s.cursor = +i; upsert('sessions', s); acts.endrest(); };
acts.skipEx = () => { const s = active(), e = s.entries[s.cursor || 0]; e.skipped = e.skipped ? undefined : true; upsert('sessions', s); render(); };
// Udskift: lille felt i passet. Gælder kun i dag; fast ændring sker under Program.
let swapOpen = false;
acts.swap = () => { swapOpen = !swapOpen; render(); setTimeout(() => $('#swapname')?.focus(), 50); };
acts.saveSwap = () => {
  const s = active(), e = s.entries[s.cursor || 0];
  const name = $('#swapname').value.trim(); if (!name) return toast('Skriv hvilken øvelse du lavede', true);
  e.swappedFrom = e.swappedFrom || e.name; e.name = name; e.swapNote = $('#swapwhy').value.trim();
  swapOpen = false; upsert('sessions', s); toast('Udskiftning gemt'); render();
};
acts.undoSwap = () => {
  const s = active(), e = s.entries[s.cursor || 0];
  e.name = e.swappedFrom; delete e.swappedFrom; delete e.swapNote;
  swapOpen = false; upsert('sessions', s); render();
};
acts.finish = () => {
  const s = active();
  const done = s.entries.filter(e => e.sets.length).length;
  if (!confirm(`Afslut pas ${s.passId}? ${done} af ${s.entries.length} øvelser har sæt.`)) return;
  s.status = 'done'; s.finishedAt = L.now(); upsert('sessions', s);
  acts.endrest(); toast('Pas gemt'); go('#/'); autoSync().then(render);
};

// ---------------- Historik ----------------
function history(exId) {
  if (exId) return historyDetail(exId);
  app.innerHTML = `<section class="pad"><h1 class="display">Historik</h1>
    ${data.program.passes.map(p => `<h2 class="h2">Pas ${esc(p.id)}: ${esc(p.name)}</h2><ul class="list">
      ${p.exercises.map(e => { const h = L.historyFor(data, e.id)[0];
        return `<li><a href="#/historik/${e.id}"><b>${esc(e.name)}</b><span>${h ? esc(L.fmtSets(h.entry.sets) || h.entry.note || '–') : '<i class="muted">ingen data</i>'}</span></a></li>`; }).join('')}
    </ul>`).join('')}
    ${pastSessions()}
  </section>`;
}
function pastSessions() {
  const list = data.sessions.filter(s => s.status === 'done' && !s.deleted).sort((a, b) => L.sortKey(b) - L.sortKey(a)).slice(0, 20);
  return `<h2 class="h2">Seneste pas</h2><ul class="list">${list.map(s => `<li><span><b>Pas ${esc(s.passId)}</b> uge ${s.week}${s.block === 'deload' ? ' (deload)' : ''}</span><span class="muted">${fmtDate(s.date)}, ${s.entries.filter(e => e.sets.length).length} øvelser</span></li>`).join('')}</ul>`;
}
function historyDetail(exId) {
  const ex = exById(exId);
  const hist = L.historyFor(data, exId).reverse(); // ældst først til grafen
  const pts = hist.map(h => {
    const best = h.entry.sets.reduce((m, s) => Math.max(m, L.e1rm(s.kg, s.reps)), 0);
    const reps = h.entry.sets.reduce((m, s) => m + (s.reps || 0), 0);
    return { v: best || reps, h };
  }).filter(p => p.v);
  const byReps = pts.length && hist.every(h => h.entry.sets.every(s => !s.kg));
  app.innerHTML = `<section class="pad">
    <a class="crumb" href="#/historik">Historik</a>
    <h1 class="display small">${esc(ex?.name || exId)}</h1>
    ${pts.length > 1 ? chart(pts, byReps ? 'reps i alt' : 'estimeret 1RM, kg') : '<p class="muted">Grafen vises, når der er to eller flere logninger.</p>'}
    <table class="hist"><thead><tr><th>Hvornår</th><th>Sæt</th></tr></thead><tbody>
    ${hist.slice().reverse().map(({ session: s, entry: e }) => `<tr><td>${s.date ? fmtDate(s.date) : '–'}<small>uge ${s.week}${s.block === 'deload' ? ', deload' : ''}</small></td>
      <td>${esc(L.fmtSets(e.sets)) || '–'}${e.swappedFrom ? `<small>byttet: ${esc(e.name)}</small>` : ''}${e.note ? `<small>${esc(e.note)}</small>` : ''}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">Ingen logninger endnu.</td></tr>'}
    </tbody></table></section>`;
}
function chart(pts, label) {
  const W = 320, H = 140, P = 22;
  const vs = pts.map(p => p.v), lo = Math.min(...vs) * 0.95, hi = Math.max(...vs) * 1.05 || 1;
  const x = (i) => P + (i * (W - 2 * P)) / Math.max(1, pts.length - 1);
  const y = (v) => H - P - ((v - lo) / (hi - lo || 1)) * (H - 2 * P);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  return `<figure class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Udvikling i ${label}">
    <path d="${path}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/>
    ${pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="3.5"/>`).join('')}
    <text x="${P}" y="14">${kgTxt(Math.round(hi))}</text><text x="${P}" y="${H - 6}">${kgTxt(Math.round(lo))}</text>
  </svg><figcaption>${label}</figcaption></figure>`;
}

// ---------------- Aktivitet ----------------
const ACT_TYPES = ['Løb', 'Gåtur', 'Fodboldtræning', 'Fodboldkamp', 'Sprint', 'Cykling', 'Svømning', 'Mobilitet'];
function activity() {
  const list = data.activities.filter(a => !a.deleted).sort((a, b) => b.date.localeCompare(a.date));
  app.innerHTML = `<section class="pad"><h1 class="display">Aktivitet</h1>
    <form id="actf" class="form">
      <label>Hvad<input name="type" list="acttypes" required placeholder="Fx løb"></label>
      <datalist id="acttypes">${ACT_TYPES.map(t => `<option value="${t}">`).join('')}</datalist>
      <div class="row"><label>Minutter<input name="minutes" inputmode="numeric"></label><label>Km<input name="km" inputmode="decimal"></label></div>
      <label>Dato<input name="date" type="date" value="${L.today()}"></label>
      <label>Note<textarea name="note" rows="2" placeholder="Fx tunge ben, god tur"></textarea></label>
      <button class="btn primary wide">Gem aktivitet</button>
    </form>
    <ul class="list">${list.map(a => `<li><span><b>${esc(a.type)}</b> ${a.minutes ? `${a.minutes} min` : ''} ${a.km ? `${kgTxt(a.km)} km` : ''}${a.note ? `<small>${esc(a.note)}</small>` : ''}</span>
      <span class="muted">${fmtDate(a.date)} <button class="x" data-act="delact" data-id="${a.id}" aria-label="Slet">×</button></span></li>`).join('')}</ul>
  </section>`;
  $('#actf').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    upsert('activities', { id: L.uid(), date: f.date, type: f.type.trim(), minutes: +f.minutes || null, km: parseFloat(String(f.km).replace(',', '.')) || null, note: f.note.trim() });
    toast('Aktivitet gemt'); render(); autoSync().then(render);
  });
}
acts.delact = ({ id }) => { const a = data.activities.find(x => x.id === id); if (confirm(`Slet ${a.type}?`)) { a.deleted = true; upsert('activities', a); render(); } };

// ---------------- Program-editor ----------------
const saveProgram = () => { touch(data.program); save(); autoSync(); };
function programView(passId, exId) {
  if (passId && exId) return exerciseEditor(passId, exId);
  if (passId) return passEditor(passId);
  if (!data.program.passes.length) return onboarding();
  app.innerHTML = `<section class="pad"><h1 class="display">Program</h1>
    <div class="passes">${data.program.passes.map(p => `<a class="pass" href="#/program/${p.id}"><span class="letter">${esc(p.id)}</span>
      <span><b>${esc(p.name)}</b><small>${DAYS[p.weekday]}, ${p.exercises.length} øvelser</small></span></a>`).join('')}</div>
    <button class="btn wide" data-act="addpass">Tilføj pas</button>
    <a class="btn wide" href="#/indstillinger">Uge, blok og synk</a></section>`;
}
// Pas-siden: se hele passet, start det, og ret alt.
function passEditor(passId) {
  const p = passById(passId); if (!p) return go('#/program');
  const a = active(), b = block();
  app.innerHTML = `<section class="pad"><a class="crumb" href="#/program">Program</a>
    <h1 class="display">Pas ${esc(p.id)}: ${esc(p.name)}</h1>
    ${p.focus ? `<p class="lead">${esc(p.focus)}</p>` : ''}
    ${a ? `<a class="btn primary wide" href="#/pas">${a.passId === p.id ? 'Fortsæt passet' : `Pas ${esc(a.passId)} er i gang. Fortsæt det`}</a>`
        : `<button class="btn primary wide" data-act="start" data-pass="${p.id}">Start pas ${esc(p.id)} nu</button>`}
    <p class="muted">Uge ${week()}, ${BLOCK[b].toLowerCase()}. Tryk på en øvelse for at rette den.</p>
    <ol class="list edit">${p.exercises.map((e, i) => `<li><a href="#/program/${p.id}/${e.id}"><b>${esc(e.name)}</b>
      <span>${esc((e.variants[b] || e.variants.std).text)}</span>${e.pause ? `<span class="pzline ${e.pause.kind}">Pause: ${esc(e.pause.name)}</span>` : ''}${e.notes ? `<span class="muted">Note: ${esc(e.notes)}</span>` : ''}</a>
      <span class="ctl"><button data-act="mv" data-p="${p.id}" data-i="${i}" data-d="-1" aria-label="Flyt op">↑</button><button data-act="mv" data-p="${p.id}" data-i="${i}" data-d="1" aria-label="Flyt ned">↓</button></span></li>`).join('')}</ol>
    <button class="btn wide" data-act="addex" data-p="${p.id}">Tilføj øvelse</button>
    <details class="cue"><summary>Ret pas, ugedag og opvarmning</summary>
    <form id="pf" class="form">
      <label>Navn<input name="name" value="${esc(p.name)}"></label>
      <label>Beskrivelse<input name="focus" value="${esc(p.focus)}"></label>
      <label>Ugedag<select name="weekday">${DAYS.map((d, i) => `<option value="${i}" ${i === p.weekday ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
      <label>Opvarmning <small>én pr. linje: øvelse | dosis</small><textarea name="warmup" rows="5">${esc(p.warmup.map(w => `${w.step} | ${w.dose}`).join('\n'))}</textarea></label>
      <button class="btn primary wide">Gem pas</button>
    </form>
    <button class="btn danger wide" data-act="delpass" data-p="${p.id}">Slet pas ${esc(p.id)}</button></details></section>`;
  $('#pf').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    p.name = f.name.trim(); p.focus = f.focus.trim(); p.weekday = +f.weekday;
    p.warmup = f.warmup.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [step, dose = ''] = l.split('|').map(x => x.trim()); return { step, dose }; });
    saveProgram(); toast('Pas gemt'); render();
  });
}
acts.addpass = () => {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter(l => !passById(l));
  const p = { id: letters[0], name: 'Nyt pas', focus: '', weekday: 2, warmup: [], exercises: [] };
  data.program.passes.push(p); saveProgram(); go(`#/program/${p.id}`);
};
acts.delpass = ({ p }) => {
  if (!confirm(`Slet pas ${p} fra programmet? Dine logs fra passet bevares.`)) return;
  data.program.passes = data.program.passes.filter(x => x.id !== p); saveProgram(); go('#/program');
};
acts.mv = ({ p, i, d }) => {
  const ex = passById(p).exercises, a = +i, b = a + +d;
  if (b < 0 || b >= ex.length) return;
  [ex[a], ex[b]] = [ex[b], ex[a]]; saveProgram(); render();
};
acts.addex = ({ p }) => {
  const e = { id: `${p}-${L.uid()}`, name: 'Ny øvelse', group: '', restSec: 90, cue: '', video: '', variants: { std: { text: '3 × 8-10' }, hyp: { text: '3 × 10-12' }, deload: { text: '2 × 8 @ RPE 6' } }, pause: null };
  passById(p).exercises.push(e); saveProgram(); go(`#/program/${p}/${e.id}`);
};
function exerciseEditor(passId, exId) {
  const p = passById(passId), e = p?.exercises.find(x => x.id === exId); if (!e) return go('#/program');
  const pz = e.pause || { name: '', dose: '', link: '', kind: 'mobilitet' };
  app.innerHTML = `<section class="pad"><a class="crumb" href="#/program/${p.id}">Pas ${esc(p.id)}: ${esc(p.name)}</a>
    <form id="ef" class="form">
      <label>Navn<input name="name" value="${esc(e.name)}" required></label>
      <label>Standard (sæt × reps)<input name="std" value="${esc(e.variants.std.text)}"></label>
      <label>Hypertrofi-blok<input name="hyp" value="${esc(e.variants.hyp?.text)}"></label>
      <label>Deload<input name="deload" value="${esc(e.variants.deload?.text)}"></label>
      <label>Pause mellem sæt, sekunder <small>0 = superset</small><input name="restSec" inputmode="numeric" value="${e.restSec}"></label>
      <fieldset><legend>Øvelse i pausen</legend>
        <label>Navn<input name="pzname" value="${esc(pz.name)}"></label>
        <label>Dosis<input name="pzdose" value="${esc(pz.dose)}"></label>
        <label>Link<input name="pzlink" value="${esc(pz.link)}"></label>
        <label>Type<select name="pzkind"><option value="mobilitet">Mobilitet</option><option value="skulder" ${pz.kind === 'skulder' ? 'selected' : ''}>Skulder-genoptræning</option></select></label>
      </fieldset>
      <label>Udførelse og fokus<textarea name="cue" rows="3">${esc(e.cue)}</textarea></label>
      <label>Mine faste noter <small>vises hver gang, og Claude læser dem</small><textarea name="notes" rows="3" placeholder="Fx brug maskine 2, sæde i hul 4, skulder ok under 30 kg">${esc(e.notes)}</textarea></label>
      <label>Gruppe<input name="group" value="${esc(e.group)}"></label>
      <label>Video-link<input name="video" value="${esc(e.video)}"></label>
      <button class="btn primary wide">Gem øvelse</button>
    </form>
    <button class="btn danger wide" data-act="delex" data-p="${p.id}" data-e="${e.id}">Slet øvelse fra pas ${esc(p.id)}</button></section>`;
  $('#ef').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    if (f.name.trim() !== e.name) (e.replaced ||= []).push({ from: e.name, date: L.today() });
    Object.assign(e, { name: f.name.trim(), restSec: +f.restSec || 0, cue: f.cue.trim(), video: f.video.trim(), notes: f.notes.trim(), group: f.group.trim() });
    e.variants = { std: { text: f.std.trim() }, hyp: { text: f.hyp.trim() }, deload: { text: f.deload.trim() } };
    e.pause = f.pzname.trim() ? { name: f.pzname.trim(), dose: f.pzdose.trim(), link: f.pzlink.trim(), kind: f.pzkind } : null;
    saveProgram(); toast('Øvelse gemt'); go(`#/program/${p.id}`);
  });
}
acts.delex = ({ p, e }) => {
  const pass = passById(p), ex = pass.exercises.find(x => x.id === e);
  if (!confirm(`Slet ${ex.name} fra programmet? Historikken bevares.`)) return;
  pass.exercises = pass.exercises.filter(x => x.id !== e); saveProgram(); go(`#/program/${p}`);
};

// ---------------- Indstillinger ----------------
function settings() {
  const c = data.cycle;
  app.innerHTML = `<section class="pad"><h1 class="display">Indstillinger</h1>
    <form id="cf" class="form">
      <label>Denne uge er uge<select name="week">${Array.from({ length: c.length }, (_, i) => `<option ${i + 1 === week() ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>
      <label>Blok<select name="block"><option value="std">Standard</option><option value="hyp" ${c.block === 'hyp' ? 'selected' : ''}>Hypertrofi-blok</option></select></label>
      <button class="btn primary wide">Gem uge og blok</button>
    </form>
    <h2 class="h2">Synk med GitHub</h2>
    <form id="gf" class="form">
      <label>Token <small>fine-grained, kun dette repo</small><input name="token" type="password" autocomplete="off" value="${esc(cfg.token)}"></label>
      <label>Repo<input name="repo" value="${esc(cfg.owner)}/${esc(cfg.repo)}"></label>
      <button class="btn primary wide">Gem og synk</button>
    </form>
    ${syncBox()}
    <h2 class="h2">Backup</h2>
    <div class="row"><button class="btn" data-act="export">Eksportér JSON</button>
    <label class="btn">Importér JSON<input type="file" id="imp" accept="application/json" hidden></label></div>
  </section>`;
  $('#cf').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    c.weekOverride = { week: +f.week, setOn: L.today() }; c.block = f.block;
    touch(c); save(); toast(`Uge ${f.week} gemt`); render();
  });
  $('#gf').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    const [owner, repo] = f.repo.split('/');
    Object.assign(cfg, { token: f.token.trim(), owner: owner.trim(), repo: (repo || '').trim() }); saveCfg();
    try { await sync(); toast('Synket'); } catch (e) { toast(e.message, true); }
    render();
  });
  $('#imp').addEventListener('change', async (ev) => {
    const file = ev.target.files[0]; if (!file) return;
    try { replaceData(L.mergeData(data, JSON.parse(await file.text()))); toast('Importeret og flettet'); render(); } catch { toast('Filen er ikke gyldig JSON', true); }
  });
}
acts.export = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  a.download = `traening-${L.today()}.json`; a.click();
};

// ---------------- Toast ----------------
function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = err ? 'show err' : 'show';
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.className = ''), err ? 4500 : 1800);
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');
render();
// Hent Claudes ændringer ved opstart, men ikke midt i et pas (sparer net og strøm).
if (cfg.token && !location.hash.startsWith('#/pas')) autoSync().then(render);
