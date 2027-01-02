import { data, cfg, save, saveCfg, upsert, touch, sync, replaceData, runSync, syncStatus, onSyncStatus, onExternal, fetchErnaering, ernaeringCache } from './store.js';
import * as L from './logic.js';

const $ = (s) => document.querySelector(s);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Tegnede ikoner (24px, 2px streg), samme stil overalt.
const ICONS = {
  pen: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M4.2 6.2l2.1 2.1M17.7 15.7l2.1 2.1M2.5 12h3M18.5 12h3M4.2 17.8l2.1-2.1M17.7 8.3l2.1-2.1"/>',
  swap: '<path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  chev: '<path d="M9 6l6 6-6 6"/>', chevl: '<path d="M15 6l-6 6 6 6"/>', chevd: '<path d="M6 9l6 6 6-6"/>', link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>', dots: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>', pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
  move: '<circle cx="12" cy="5" r="2"/><path d="M12 7v6l-4 6M12 13l4 6M7 10h10"/>', shield: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/>',
  leaf: '<path d="M5 19c0-8 5-14 15-14 0 9-5 15-13 15M5 19c2-5 5-8 9-10"/>', wave: '<path d="M2 12c2.5-4 4.5-4 7 0s4.5 4 7 0 4-4 6-2"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10.5l5-3v9l-5-3z"/>',
  steps: '<path d="M4 6h2M4 12h2M4 18h2M9 6h11M9 12h11M9 18h7"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8"/>',
  reps: '<path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4"/>',
  book: '<path d="M5 4h9a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h9"/>',
};
// Fri tekst → punkter: deler ved linjeskift eller ny sætning, så teknik kan skimmes i fitnesscentret.
const bullets = (t) => String(t || '').split(/\n+|(?<=\.)\s+(?=[A-ZÆØÅ0-9])/).map(x => x.trim().replace(/\.$/, '')).filter(Boolean);
const ulOf = (t) => { const b = bullets(t); return b.length > 1 ? `<ul class="tips">${b.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p>${esc(t)}</p>`; };
const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const kgTxt = (n) => (n == null ? '–' : String(+n.toFixed(2)).replace('.', ','));
const BLOCK = { std: 'Standard', hyp: 'Hypertrofi-blok', deload: 'Deload' };
const passById = (id) => data.program.passes.find(p => p.id === id);
// Bogstavkode som i arket: afsnitsbogstav fra gruppen + nummer hvis gruppen har flere (D1, D2)
const letterOf = (p, ex) => { const g = ex.group || ''; const L = g.trim()[0] || ''; const same = p.exercises.filter(x => (x.group || '') === g); return L ? L + (same.length > 1 ? same.indexOf(ex) + 1 : '') : ''; };
const pairOf = (p, ex) => {
  if (ex.ssWith) { const o = p.exercises.find(x => x.id === ex.ssWith); return o ? { first: ex, second: o } : null; }
  const f = p.exercises.find(x => x.ssWith === ex.id); return f ? { first: f, second: ex } : null;
};
const partnerIdx = (s, i) => {
  const p = passById(s.passId), x = p && exById(s.entries[i]?.exerciseId), pr = x && pairOf(p, x); if (!pr) return -1;
  const o = pr.first === x ? pr.second : pr.first; return s.entries.findIndex(e => e.exerciseId === o.id);
};
// Pausen i et superset hører til parret: dagens valg ligger på første øvelse, standarden på den anden.
const restInfo = (s, x) => {
  const q = passById(s.passId), pr = x && q ? pairOf(q, x) : null, both = pr && [pr.first, pr.second].every(o => s.entries.some(e => e.exerciseId === o.id)), t = both ? pr.second : x;
  return { key: both ? pr.first.id : x?.id, std: t?.restSec || 0, why: t?.restWhy || '' };
};
const saveRest = () => { try { localStorage.setItem('traening.rest', JSON.stringify(rest)); } catch {} };
const stepFrom = (s, d) => L.stepIdx(s.entries.length, s.cursor || 0, d, (i) => partnerIdx(s, i));
const exById = (id) => { for (const p of data.program.passes) for (const e of p.exercises) if (e.id === id) return e; return null; };
const active = () => data.sessions.find(s => s.status === 'active' && !s.deleted);
const absWeek = () => L.trainingAbsWeek(data);
const week = () => L.weekInCycle(absWeek(), data.cycle.length);
const block = () => L.activeBlock(data.cycle, week());

let rest = JSON.parse(localStorage.getItem('traening.rest') || 'null'); // { until, exId, setIdx }
let tick = null;
const libReady = () => !cfg.token || !!syncStatus.at; // først efter en vellykket synk
let wl = null, audioCtx = null;
const wake = async () => { if (wl || cfg.wake === false || !('wakeLock' in navigator)) return; try { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => { wl = null; }); } catch {} };
const unwake = () => { try { wl?.release(); } catch {} wl = null; };
// Lyd: må aldrig stoppe en lydbog i en anden app. 'ambient' blander bippet med anden lyd, og kanalen er lukket ned undtagen under selve bippet.
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const soundOn = () => cfg.sound !== false && (!isIOS || !!navigator.audioSession);
let beeping = false;
const hushAudio = () => { try { if (audioCtx?.state === 'running') audioCtx.suspend(); } catch {} };
const unlockAudio = () => { if (!soundOn() || audioCtx) return; try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; audioCtx = new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume().then(() => { if (!beeping) hushAudio(); }).catch(() => {}); } catch {} };
const beep = async () => { if (!soundOn() || !audioCtx || document.hidden) return; beeping = true; const end = () => { beeping = false; hushAudio(); }; try { await audioCtx.resume(); const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.frequency.value = 880; g.gain.value = 0.18; o.connect(g); g.connect(audioCtx.destination); o.onended = end; o.start(); o.stop(audioCtx.currentTime + 0.28); } catch { end(); } };
document.addEventListener('visibilitychange', () => { if (document.hidden) { beeping = false; hushAudio(); } });
// Har appen ligget åben i baggrunden til en ny dag, tegnes forsiden igen, så en ny uge vises med det samme.
let shownDay = L.today();
document.addEventListener('visibilitychange', () => { if (!document.hidden && shownDay !== L.today()) { shownDay = L.today(); if (!busy() && !location.hash.startsWith('#/pas')) render(); } });

// ---------------- Router ----------------
const routes = {
  '': home, klar: readyView, opvarmning: warmup, opvarmninger: warmups, pas: session, historik: history, aktivitet: activity,
  program: programView, indstillinger: settings, mere: moreView, bibliotek: library, faerdig: doneView, ernaering: ernaeringView,
};
// Brugeren er i gang med at skrive eller har en dialog åben: tegn ikke hele siden om (tekst og tastatur ville forsvinde).
const busy = () => document.activeElement?.matches?.('input,textarea,select') || !!app.querySelector('dialog[open]');
// Scroll kun til toppen ved sideskift, ikke når samme side tegnes om (fx plus ved mobilitet eller "Tilføj sæt").
let lastHash = null;
function render() {
  clearInterval(tick); tick = null;
  const newPage = location.hash !== lastHash; lastHash = location.hash;
  if (!location.hash.startsWith('#/bibliotek/ny')) sessionStorage.removeItem('lib.to');
  if (newPage) { focusNext = true; editAct = null; hSel = null; }
  const [name, ...args] = location.hash.replace(/^#\/?/, '').split('/').map(x => { try { return decodeURIComponent(x); } catch { return x; } });
  // Samme side tegnes om: husk åbne kort og scroll-position, så intet hopper.
  const sig = (d) => d.className + '|' + (d.querySelector('summary')?.textContent.trim().slice(0, 40) || '');
  const keepOpen = newPage ? [] : [...app.querySelectorAll('details[open]')].map(sig), y = window.scrollY;
  // En fejl i én visning må ikke give hvid skærm midt i et pas.
  try { (routes[name] || home)(...args); } catch (e) {
    console.error(e);
    app.innerHTML = `<section class="pad"><h1 class="display">Siden kunne ikke vises</h1><p class="muted">Dine data er gemt på telefonen. Fejl: ${esc(e.message)}</p><a class="btn primary wide" href="${name ? '#/' : '#/program'}">${name ? 'Til forsiden' : 'Til programmet'}</a></section>`;
  }
  if (!newPage) { app.querySelectorAll('details').forEach(d => { if (keepOpen.includes(sig(d))) d.open = true; }); window.scrollTo(0, y); }
  document.body.dataset.view = name || 'home';
  if (name === 'pas') wake(); else unwake();
  document.querySelectorAll('.tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === ({ program: 'mere', bibliotek: 'mere', indstillinger: 'mere', opvarmning: '', opvarmninger: 'mere', klar: '', faerdig: '', pas: '' }[name] ?? (name || ''))));
  if (newPage) window.scrollTo(0, 0);
}
const go =(h) => { if (location.hash === h) render(); else location.hash = h; };
// Findes siden ikke længere, erstattes den i historikken. Ellers låser tilbage-knappen.
const redirect = (h) => { if (location.hash === h) render(); else location.replace(h); };
window.addEventListener('hashchange', render);

// Én klik-handler for hele appen: data-act="navn" + data-* som argumenter
const acts = {};
app.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (el) { ev.preventDefault(); acts[el.dataset.act]?.(el.dataset, el); }
});

// ---------------- Afslutning ----------------
function doneView(id) {
  const s = data.sessions.find(x => x.id === id); if (!s) return redirect('#/');
  const p = passById(s.passId);
  const nSets = s.entries.reduce((n, e) => n + e.sets.length, 0), vol = Math.round(s.entries.reduce((n, e) => n + e.sets.reduce((m, x) => m + (+x.kg || 0) * (+x.reps || 0), 0), 0));
  const mob = s.entries.reduce((n, e) => n + (e.mobDone || 0), 0);
  const mins = L.minsOf(s);
  const prs = s.entries.map(e => { const prior = L.historyFor(data, e.swappedFrom ? null : e.exerciseId, s.id, e.name).reduce((m, h) => Math.max(m, ...h.entry.sets.map(x => L.e1rm(x.kg, x.reps))), 0); const now = e.sets.reduce((m, x) => Math.max(m, L.e1rm(x.kg, x.reps)), 0); return prior > 0 && now > prior ? e.name : null; }).filter(Boolean);
  const wk = sessionStorage.getItem('traening.wk');
  app.innerHTML = `<section class="pad fin"><div class="fin-ic">${icon('check')}</div><h1 class="display">${esc(p?.name || 'Pas')} er gemt</h1>
    ${wk ? `<p class="fin-wk">Uge ${wk} er færdig. Næste uge starter på mandag.</p>` : ''}
    <div class="stats two"><div><small>Sæt</small><b>${nSets}</b></div><div><small>Samlet løftet</small><b>${vol} kg</b></div><div><small>Tid</small><b>${mins ? mins + ' min' : '–'}</b></div><div><small>Mobilitet</small><b>${mob ? mob + ' sæt' : '–'}</b></div></div>
    ${prs.length ? `<h2 class="h2">Nye rekorder</h2><div class="hcards">${prs.map(n => `<div class="hcard slim"><div class="hc-top"><b>${esc(n)}</b><span class="pill up">PR</span></div></div>`).join('')}</div>` : ''}
    ${(() => { const aw = absWeek(), nx = L.weekPasses(data).find(q => !data.sessions.some(x => x.passId === q.id && L.countsIn(data, x, aw)));
      return nx ? `<p class="fin-next">Næste pas: <b>${esc(nx.id)} ${esc(nx.name)}</b></p>` : ''; })()}
    <div class="syncline">${syncChip()}</div>
    <a class="btn primary wide" href="#/">Tilbage til forsiden</a>
  </section>`;
}

// ---------------- Mere ----------------
function moreView() {
  app.innerHTML = `<section class="pad"><h1 class="display">Mere</h1>
    <div class="menu">
      <a class="mi" href="#/program"><span class="mi-ic">${icon('list')}</span><span class="mi-main"><b>Program</b><small>Byg og ret dine pas</small></span><span class="mi-go">${icon('chev')}</span></a>
      <a class="mi" href="#/bibliotek"><span class="mi-ic">${icon('video')}</span><span class="mi-main"><b>Øvelser</b><small>Efter muskelgruppe, med video-links</small></span><span class="mi-go">${icon('chev')}</span></a>
      <a class="mi" href="#/opvarmninger"><span class="mi-ic">${icon('move')}</span><span class="mi-main"><b>Opvarmning</b><small>Udfør og ret opvarmning til hver dag</small></span><span class="mi-go">${icon('chev')}</span></a>
      <a class="mi" href="#/indstillinger"><span class="mi-ic">${icon('gear')}</span><span class="mi-main"><b>Indstillinger</b><small>Uge, blok og synkronisering</small></span><span class="mi-go">${icon('chev')}</span></a>
    </div>
  </section>`;
}

// ---------------- Ernæring (læsevisning, data fra ernaering.json) ----------------
const MND = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const dkDato = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return d ? `${d}. ${MND[m - 1]} ${y}` : esc(iso); };
const nutCard = (ic, title, sub, body, open = false) => `<details class="gd nut" ${open ? 'open' : ''}><summary><span class="pz-ic">${icon(ic)}</span><span class="pz-main"><b>${title}</b><span>${sub}</span></span><span class="pz-open">${icon('chevd')}</span></summary><div class="pz-body">${body}</div></details>`;
function ernaeringView(sub, dato) {
  const c = ernaeringCache(), d = c?.d;
  if (!d) {
    app.innerHTML = `<section class="pad"><h1 class="display">Ernæring</h1>
      <div class="empty"><b>Ingen ernæring hentet endnu</b><p>${cfg.token ? 'Henter…' : 'Siden henter din kostplan fra din private GitHub. Slå synk til først.'} Bed derefter din personlige træner om "opdatér ernæring i appen".</p>${cfg.token ? '' : '<a class="btn primary wide" href="#/indstillinger">Slå synk til</a>'}</div></section>`;
    fetchErnaering(true).then(ok => { if (ok && location.hash.startsWith('#/ernaering')) render(); });
    return;
  }
  if (sub === 'kost' && dato) return kostView(dato);
  const kl = kostLogs(), k0 = kl[0];
  const li = (arr, cls) => `<ul class="nl ${cls}">${(arr || []).map(x => `<li><b>${esc(x.navn)}</b><span>${esc(x.hvorfor)}</span></li>`).join('')}</ul>`;
  const s = d.systemer || {}, m = d.mindfulness || [], an = d.anbefaling || {}, sn = s.naarSnacksulten || {};
  const anb = `<p>${esc(an.tekst)}</p>
    <div class="nmal">${(an.mål || []).map(x => `<div><small>${esc(x.label)}</small><b>${esc(x.vaerdi)}</b></div>`).join('')}</div>
    <h4 class="nh more">Spis mere</h4>${li(d.spisMere, 'more')}
    <h4 class="nh less">Undgå</h4>${li(d.undgaa, 'less')}`;
  const sys = `<ol class="nsys">${(s.top5 || []).map(x => `<li><b>${esc(x.titel)}</b><span>${esc(x.tekst)}</span></li>`).join('')}</ol>
    <h4 class="nh">Når jeg er snacksulten</h4><p>${esc(sn.test)}</p>
    <p class="nlead">Vælg én, i en skål, ved bordet:</p><ul class="nplain">${(sn.valg || []).map(v => `<li>${esc(v)}</li>`).join('')}</ul>
    <h4 class="nh">Efter et fald</h4><p>${esc(s.efterFald)}</p>`;
  const mind = m.map((x, i) => nutCard('wave', `${i + 1}. ${esc(x.navn)}`, esc(x.hvornaar), `<ol class="nstep">${(x.trin || []).map(t => `<li>${esc(t)}</li>`).join('')}</ol><small class="nsrc">Kilde: ${esc(x.kilde)}</small>`).replace('class="gd nut"', `class="gd nut inner" id="mind${i}"`)).join('');
  app.innerHTML = `<section class="pad"><h1 class="display">Ernæring</h1>
    <p class="nupd">Opdateret ${dkDato(d.updatedAt)}</p>
    ${k0 ? nutCard('list', 'Ernæringsdata', `Kostanalyse ${dkDato(k0.dato)}`, `<p class="nupd">${esc(k0.titel)} · ${esc(k0.periode || '')}</p>${kostBody(k0, kl)}`, sub === 'kost').replace('class="gd nut"', 'class="gd nut kost" id="kostdata"') : ''}
    <div class="trang"><div><b>Trang nu?</b><span>Observer den, sæt 15 minutter på, og gå i seng, hvis du er træt.</span></div><button class="btn" data-act="trang">Vis trin</button></div>
    ${nutCard('leaf', 'Anbefaling', esc(an.titel), anb, true)}
    ${nutCard('list', 'Mine systemer', 'Fem faste regler mod cravings', sys)}
    <details class="gd nut" id="mindsec"><summary><span class="pz-ic">${icon('wave')}</span><span class="pz-main"><b>Top 5 mindfulness</b><span>Når trangen kommer</span></span><span class="pz-open">${icon('chevd')}</span></summary><div class="pz-body">${mind}</div></details>
  </section>`;
  fetchErnaering().then(ok => { if (ok && location.hash.startsWith('#/ernaering') && !busy()) render(); });
}
acts.trang = () => { const sec = $('#mindsec'), first = $('#mind0'); if (sec) sec.open = true; if (first) { first.open = true; first.scrollIntoView({ block: 'center' }); } };

// ---------------- Kostnoter (underside af Ernæring, ét indlæg pr. dato i kostlog) ----------------
const kostLogs = () => [...(ernaeringCache()?.d?.kostlog || [])].sort((a, b) => String(b.dato || '').localeCompare(String(a.dato || '')));
function kostBody(k, logs) {
  // Ét sammenhængende dokument med nummererede afsnit, samme opsætning som kostanalysen i chatten.
  let n = 0;
  const afsnit = (titel, body) => `<h2 class="kh">${++n}. ${titel}</h2>${body}`;
  const sult = k.sult || {}, punkter = (a) => `<ul class="kl">${(a || []).map(x => `<li>${typeof x === 'string' ? esc(x) : `<b>${esc(x.navn)}:</b> ${esc(x.hvorfor)}`}</li>`).join('')}</ul>`;
  const tabel = (a) => `<table class="kt"><thead><tr><th>Mangler</th><th>Derfor</th><th>Madvarer</th></tr></thead><tbody>${(a || []).map(x => `<tr><th scope="row">${esc(x.navn)}</th><td>${esc(x.hvorfor)}</td><td>${esc(x.varer)}</td></tr>`).join('')}</tbody></table>`;
  return `
    ${afsnit('De 5 vigtigste', `<ol class="kl">${(k.vigtigst || []).map(x => `<li>${esc(x)}</li>`).join('')}</ol>`)}
    ${afsnit('Mod sult og overspisning', `<h3 class="ku">Mætter mest</h3>${punkter(sult.madvarer)}<h3 class="ku">Råd</h3>${punkter(sult.raad)}${sult.kilde ? `<p class="kn">Kilde: ${esc(sult.kilde)}</p>` : ''}`)}
    ${afsnit('Bliv ved med at spise', punkter(k.behold))}
    ${afsnit('Det mangler du', tabel(k.mangler))}
    ${afsnit('Spis mindre af', punkter(k.mindre))}
    ${(k.udfordringer || []).map(u => afsnit(esc(u.titel), punkter(u.punkter))).join('')}
    ${k.note ? `<p class="kn"><b>Om tallene:</b> ${esc(k.note)}</p>` : ''}
    ${logs.length > 1 ? `<h2 class="h2">Tidligere</h2><div class="menu">${logs.filter(x => x !== k).map(x => `<a class="mi" href="#/ernaering/kost/${esc(x.dato)}"><span class="mi-main"><b>${esc(x.titel)}</b><small>${dkDato(x.dato)}</small></span><span class="mi-go">${icon('chev')}</span></a>`).join('')}</div>` : ''}
`;
}
// Kun ældre noter har deres egen side. Den nyeste ligger i kassen "Ernæringsdata" øverst på Ernæring.
function kostView(dato) {
  const logs = kostLogs(), k = logs.find(x => x.dato === dato) || logs[0];
  if (!k) { app.innerHTML = `<section class="pad"><a class="crumb" href="#/ernaering">Ernæring</a><h1 class="display">Kostnoter</h1><div class="empty"><b>Ingen noter endnu</b><p>Bed din personlige træner om en kostanalyse.</p></div></section>`; return; }
  app.innerHTML = `<section class="pad kost"><a class="crumb" href="#/ernaering">Ernæring</a><h1 class="display small">${esc(k.titel)}</h1>
    <p class="nupd">${dkDato(k.dato)} · ${esc(k.periode || '')}</p>${kostBody(k, logs)}</section>`;
}

// ---------------- Hjem ----------------
function heroInfo(p) {
  if (!p) return '';
  const sec = p.exercises.reduce((n, e) => { const t = L.parseTarget((e.variants?.[block()] || e.variants?.std || {}).text || ''); return n + (t.sets || 3) * ((e.restSec ?? 90) + 40); }, 0);
  const mins = Math.max(10, Math.round(sec / 300) * 5);
  const names = p.exercises.slice(0, 3).map(e => esc(e.name)).join(', ');
  return `<p class="est"><b>${p.exercises.length} øvelser</b> · ca. ${mins} min</p><p class="peekline">${names}${p.exercises.length > 3 ? ` og ${p.exercises.length - 3} mere` : ''}</p>`;
}
function home() {
  const w = week(), b = block(), a = active();
  if (!data.program.passes.length) return onboarding();
  // Ingen faste dage: du vælger selv. Et pas er grønt, når det er gennemført i denne uge (mandag til søndag).
  const aw = absWeek();
  const doneIn = (pid) => data.sessions.filter(s => s.passId === pid && L.countsIn(data, s, aw)).sort((x, y) => (y.date || '').localeCompare(x.date || ''))[0];
  const startedThisWeek = data.sessions.some(s => !s.deleted && !s.imported && s.weekNo === aw);
  const prevDone = aw > 1 && !startedThisWeek && data.sessions.some(s => !s.deleted && !s.imported && s.weekNo === aw - 1);
  const lastAct = data.activities.filter(x => !x.deleted).sort((x, y) => y.date.localeCompare(x.date))[0];
  const passes = L.weekPasses(data), mobs = data.program.passes.filter(p => L.isMobPass(p) && p.exercises.length);
  const undone = passes.filter(p => !doneIn(p.id));
  const hero = (a && passById(a.passId)) || undone[0];
  const allDone = !hero;
  const rowsOf = allDone ? passes : passes.filter(p => p !== hero);
  const dl = data.cycle.deloadWeek || 8;
  // Sidste gang et pas blev gennemført (alle uger), og om et pas i gang er glemt fra en tidligere dag.
  const lastDone = (pid) => data.sessions.filter(s => s.passId === pid && s.status === 'done' && !s.deleted && s.date).map(s => s.date).sort().pop();
  const stale = a && a.date && (a.lastSetAt ? L.dayOf(a.lastSetAt) : a.date) < L.today();
  const peek = hero ? hero.exercises.slice(0, 4).map(e => `<li>${esc(e.name)}</li>`).join('') + (hero.exercises.length > 4 ? `<li class="more">+ ${hero.exercises.length - 4} øvelser</li>` : '') : '';
  app.innerHTML = `<section class="pad">
    <header class="hd"><h1>Uge ${w}<small>af ${data.cycle.length}</small></h1><span class="hd-r"><a class="syncmini" href="#/mere" aria-label="Synk-status">${syncChip()}</a><span class="pill ${b}">${BLOCK[b]}</span></span></header>
    <div class="weeks" aria-label="Uge ${w} af ${data.cycle.length}">${Array.from({ length: data.cycle.length }, (_, i) => `<i class="${i + 1 < w ? 'past' : i + 1 === w ? 'now' : ''} ${i + 1 === dl ? 'dl' : ''}"></i>`).join('')}</div>
    ${stale ? `<article class="stale"><b>${esc(passById(a.passId)?.name || 'Pas')} fra ${fmtDate(a.date)} er ikke afsluttet</b><span>${a.entries.reduce((n, e) => n + e.sets.length, 0)} sæt logget. Hvad vil du gøre?</span>
      <div class="stale-a"><a class="btn small" href="#/pas">Fortsæt</a><button class="btn small primary" data-act="finish">Afslut og gem</button><button class="btn small danger" data-act="cancel">Slet</button></div></article>` : ''}
    ${prevDone ? `<article class="weekdone"><b>Ny uge: uge ${w}</b><span>Alle pas er klar igen.</span></article>` : ''}
    ${allDone ? `<article class="hero ok"><span class="lab">Denne uge</span><h2>Alle pas er færdige</h2><p class="okp">${passes.length} af ${passes.length} gennemført. Godt arbejde. Næste uge starter på mandag.</p></article>` : `
    <article class="hero">
      <span class="lab">${a ? 'I gang' : 'Næste pas'}</span>
      <h2>${esc(hero.name)}</h2>
      ${heroInfo(hero)}
      ${a ? `<a class="go" href="${a.entries.every(e => !e.sets.length) && hero.warmup?.length && !a.warmupSkipped && !a.warmupDone.some(Boolean) ? '#/opvarmning' : '#/pas'}">Fortsæt passet</a>` : `<button class="go" data-act="start" data-pass="${hero.id}">Start pas</button>`}
    </article>`}
    <h3 class="h3">${allDone ? 'Vælg et pas til ekstra træning' : 'Vælg selv et andet pas'}<span class="cnt">${passes.length - undone.length} af ${passes.length} færdige</span></h3>
    <div class="rows">
      ${rowsOf.map(p => { const d = doneIn(p.id); return `<button class="rw ${d ? 'ok' : ''}" data-act="start" data-pass="${p.id}"><span class="ltr">${esc(p.id)}</span><span class="rw-main"><b>${esc(p.name)}</b><small>${d ? `Gennemført ${fmtDate(d.date)}` : `${p.exercises.length} øvelser${lastDone(p.id) ? ` · sidst ${fmtDate(lastDone(p.id))}` : ''}`}</small></span>${d ? `<span class="okmark">${icon('check')}</span>` : icon('chev')}</button>`; }).join('')}
      ${mobs.filter(p => p !== hero).map(p => `<button class="rw" data-act="start" data-pass="${p.id}"><span class="ltr mob">${icon('move')}</span><span class="rw-main"><b>${esc(p.name)}</b><small>Mobilitet, ${p.exercises.length} øvelser${lastDone(p.id) ? `, sidst ${fmtDate(lastDone(p.id))}` : ''}</small></span>${icon('chev')}</button>`).join('')}
      <a class="rw" href="#/opvarmninger"><span class="ltr mob">${icon('reps')}</span><span class="rw-main"><b>Opvarmning</b><small>Til hver træningsdag, med video</small></span>${icon('chev')}</a>
      <a class="rw" href="#/aktivitet"><span class="ltr act">${icon('pulse')}</span><span class="rw-main"><b>${lastAct ? esc(lastAct.type) : 'Registrér aktivitet'}</b><small>${lastAct ? fmtDate(lastAct.date) + (lastAct.minutes ? `, ${lastAct.minutes} min` : '') : 'Løb, fodbold, gåtur'}</small></span>${icon('chev')}</a>
    </div>
  </section>`;
}
// Første gang: forbind til det private data-repo. Programmet hentes derfra.
const APP_VERSION = 'v37';
const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new?name=Tr%C3%A6ningsapp&description=Synk+af+tr%C3%A6ningsdata&target_name=jacobhv98&expires_in=none&contents=write';
function onboarding() {
  const url = TOKEN_URL;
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
const autoSync = () => runSync();
const hhmm = (iso) => new Date(iso).toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' });
function chipText() {
  const st = syncStatus;
  if (st.state === 'ok') return `Gemt i skyen kl. ${hhmm(st.at)} ✓`;
  if (st.state === 'syncing') return 'Gemmer i skyen…';
  if (st.state === 'pending') return 'Gemmer om et øjeblik…';
  if (st.state === 'offline') return 'Offline. Alt er gemt på telefonen og sendes, når du er online';
  if (st.state === 'error') return `Ikke gemt i skyen endnu. Prøver igen (${st.msg})`;
  if (st.state === 'off') return 'Ikke forbundet til skyen. Indsæt token under Indstillinger';
  return cfg.lastSync ? `Sidst gemt i skyen kl. ${hhmm(cfg.lastSync)}` : 'Venter på første synk';
}
const syncChip = () => `<span class="syncchip ${syncStatus.state}" role="status">${chipText()}</span>`;
onSyncStatus(() => {
  document.querySelectorAll('.syncchip').forEach(el => { el.className = `syncchip ${syncStatus.state}`; el.textContent = chipText(); });
  if (syncStatus.state !== 'ok') return;
  // Er programmet ændret på en anden enhed, følger passet i gang med. Er passet slettet dér, forlades det.
  const changed = syncActive(); if (changed) save();
  if (location.hash.startsWith('#/pas') && !busy() && (changed || !active())) render();
});
onExternal(() => { if (!busy()) render(); });
function syncBox() {
  return `<div class="syncbox">
    <div>${syncChip()}${syncStatus.detail ? `<small>Bekræftet i skyen: ${esc(syncStatus.detail)}</small>` : ''}</div>
    <button class="btn small" data-act="sync">Tjek nu</button></div>`;
}
const fmtDate = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('da-DK', { day: 'numeric', month: 'short' }) : 'uden dato');
const fmtDateTime = (iso) => new Date(iso).toLocaleString('da-DK', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

acts.sync = async () => {
  await runSync();
  toast(syncStatus.state === 'ok' ? 'Gemt og bekræftet i skyen' : chipText(), syncStatus.state !== 'ok');
  if (!location.hash.startsWith('#/pas') && !busy()) render();
};
// Tryk på et pas = start det med det samme. Er et andet pas i gang, kan det kasseres (forkert valg).
acts.start = ({ pass }) => {
  const p = passById(pass), a = active();
  if (!p?.exercises.length) { toast('Læg øvelser i passet først', true); return go(`#/program/${pass}`); }
  if (a && a.passId === pass) return go('#/pas');
  if (a && !discard(a, `Du har pas ${a.passId} i gang. Skift til ${p.name}?`)) return;
  const s = {
    id: L.uid(), date: L.today(), passId: p.id, week: week(), block: block(), status: 'active', startedAt: L.now(), weekNo: absWeek(), cursor: 0, warmupDone: wuToday(p.id),
    entries: p.exercises.map(e => L.newEntry(data, e)), note: '',
  };
  upsert('sessions', s);
  localStorage.removeItem(WU);
  go(L.isMobPass(p) ? afterReady(s) : '#/klar');
};
// Kassér et pas i gang. Er der logget sæt, nævnes det, så intet forsvinder ved et uheld.
function discard(s, question) {
  const logged = s.entries.reduce((n, e) => n + e.sets.length, 0);
  if (!confirm(`${question}${logged ? `\n\n${logged} loggede sæt i pas ${s.passId} slettes.` : ''}`)) return false;
  s.deleted = true; s.status = 'cancelled'; upsert('sessions', s);
  rest = null; localStorage.removeItem('traening.rest');
  return true;
}
acts.cancel = () => { const s = active(); acts.closeSheets(); if (discard(s, `Slet pas ${passById(s.passId)?.name}?`)) { toast('Passet er fortrudt'); go('#/'); } };

// ---------------- Før passet: dine noter og 10 principper ----------------
const afterReady = (s) => (passById(s.passId)?.warmup?.length && !s.warmupSkipped && !s.warmupDone.some(Boolean) && s.entries.every(e => !e.sets.length) ? '#/opvarmning' : '#/pas');
function readyView() {
  const s = active(), p = s && passById(s.passId); if (!p) return redirect('#/');
  const r = L.recapNotes(data, p, s.id), when = (d) => (d ? fmtDate(d) : 'Gammelt ark'), to = afterReady(s);
  app.innerHTML = `<section class="pad ready"><a class="crumb" href="#/">I dag</a><h1 class="display">${esc(p.name)}</h1>
    <h2 class="h2">Dine noter</h2>
    ${r.ex.length || r.pass ? `<ul class="rnotes">${r.pass ? `<li><small>Hele passet · ${when(r.pass.date)}</small><p>${esc(r.pass.text)}</p></li>` : ''}${r.ex.map(x => `<li class="${x.notes[0].husk ? 'husk' : ''}"><b>${esc(x.ex.name)}</b>${x.notes.map(n => `<p>${esc(n.text)}</p><small>${when(n.date)}</small>`).join('')}</li>`).join('')}</ul>` : '<p class="muted">Ingen noter til dette pas endnu.</p>'}
    <p class="muted small">Skriv "husk" i en note til en øvelse, så bliver den ved med at stå her.</p>
    <h2 class="h2">10 ting, der løfter din præstation</h2>
    <ol class="princ">${L.PRINCIPLES.map(([t, x, k]) => `<li><b>${esc(t)}</b><p>${esc(x)}</p><small>${esc(k)}</small></li>`).join('')}</ol>
    <div class="readybar"><a class="btn primary wide" href="${to}">${to === '#/opvarmning' ? 'Videre til opvarmning' : s.entries.some(e => e.sets.length) ? 'Tilbage til øvelsen' : 'Start øvelserne'}</a></div>
  </section>`;
}

// ---------------- Opvarmning ----------------
// Uden et pas i gang (#/opvarmning/A) gemmes afkrydsningen kun for i dag og følger med, hvis du starter passet bagefter.
const WU = 'traening.wu';
const wuToday = (pid) => { try { const w = JSON.parse(localStorage.getItem(WU)); return w && w.pass === pid && w.date === L.today() ? w.done : []; } catch { return []; } };
const wuAlone = () => { const [n, pid] = location.hash.replace(/^#\/?/, '').split('/'), s = active(); return n === 'opvarmning' && pid && s?.passId !== pid ? pid : null; };
function warmup() {
  const s = active(), alone = wuAlone(); if (!s && !alone) return redirect('#/');
  const p = passById(alone || s.passId), list = p?.warmup || []; if (!p) return redirect('#/');
  const done = alone ? wuToday(alone) : s.warmupDone, n = list.filter((_, i) => done[i]).length;
  app.innerHTML = `<section class="pad">
    <a class="crumb" href="#/opvarmninger">Opvarmning</a>
    <h1 class="display">${esc(p.name)}</h1>
    <p class="muted wu-sub">${n} af ${list.length} lavet</p>
    <div class="wu-bar"><i style="width:${list.length ? Math.round(n / list.length * 100) : 0}%"></i></div>
    <ol class="checklist wu">${list.map((w, i) => `
      <li><button class="check ${done[i] ? 'done' : ''}" data-act="wu" data-i="${i}" aria-pressed="${!!done[i]}">
        <span class="box">${done[i] ? icon('check') : ''}</span><span><b>${esc(w.step)}</b><small>${esc(w.dose)}</small></span></button>${videoCard(L.libFind(data, w.step)?.video, true)}</li>`).join('')}
    </ol>
    ${alone ? (s ? '<a class="btn primary wide" href="#/opvarmninger">Færdig</a>' : `<button class="btn primary wide" data-act="start" data-pass="${p.id}">Start ${esc(p.name)}</button><a class="btn ghost wide" href="#/opvarmninger">Færdig, kun opvarmning</a>`)
      : `<button class="btn primary wide" data-act="wuStart">${n === list.length ? 'Start første øvelse' : 'Start øvelserne'}</button>
    <button class="btn ghost wide" data-act="wuSkip">Spring opvarmning over</button>`}
  </section>`;
}
// Opvarmning til hver træningsdag samlet ét sted. Det er samme liste, som passet selv starter med.
let wuOpen = null;
function warmups() {
  ensureLib();
  const ps = data.program.passes.filter(p => !L.isMobPass(p)); wuOpen ??= (active() && passById(active().passId)?.id) || ps[0]?.id;
  if (!ps.some(p => p.id === wuOpen)) wuOpen = ps[0]?.id;
  app.innerHTML = `<section class="pad"><a class="crumb" href="#/mere">Mere</a><h1 class="display">Opvarmning</h1>
    <div class="cats" role="group" aria-label="Træningsdag">${ps.map(p => `<button type="button" class="${p.id === wuOpen ? 'on' : ''}" data-act="wuDay" data-p="${p.id}" aria-pressed="${p.id === wuOpen}">${esc(p.name)}</button>`).join('')}</div>
    ${ps.filter(p => p.id === wuOpen).map(p => `${p.warmup?.length ? `<a class="btn primary wide" href="#/opvarmning/${p.id}">${icon('play')} Udfør opvarmning</a>` : '<p class="muted">Ingen opvarmning endnu. Tilføj den første øvelse herunder.</p>'}
      <div class="libl wul">${(p.warmup || []).map((w, i) => { const x = L.libFind(data, w.step) || { kind: 'opvarmning' }; return `<div class="lib"><a href="${x.id ? '#/bibliotek/' + esc(x.id) : '#/program/' + p.id}" class="wua">${thumb(x)}<span class="lib-m"><b>${esc(w.step)}</b>${x.dead ? '<small class="bad">Videoen findes ikke længere</small>' : x.video ? '' : '<small class="warn">Tryk for at tilføje link</small>'}</span></a>
        <span class="wuc"><button type="button" class="dose" data-act="wmDose" data-p="${p.id}" data-i="${i}" aria-label="Ret dosis">${esc(w.dose) || 'Dosis'}</button>
        <span class="ctl"><button data-act="wm" data-p="${p.id}" data-i="${i}" data-d="-1" aria-label="Flyt op">↑</button><button data-act="wm" data-p="${p.id}" data-i="${i}" data-d="1" aria-label="Flyt ned">↓</button><button class="rm" data-act="wmRm" data-p="${p.id}" data-i="${i}" aria-label="Fjern">${icon('x')}</button></span></span></div>`; }).join('')}</div>
      <button class="btn wide" data-act="openPick" data-p="${p.id}" data-wu="1">${icon('plus')} Tilføj øvelser til ${esc(p.name)}</button>`).join('')}
    <dialog class="sheet" id="pick"></dialog></section>`;
}
acts.wuDay = ({ p }) => { wuOpen = p; render(); };
acts.wmDose = ({ p, i }) => { const w = passById(p).warmup[+i], v = prompt(`Dosis for ${w.step}`, w.dose); if (v == null) return; w.dose = v.trim(); saveProgram(); render(); };
acts.wu = ({ i }) => {
  const pid = wuAlone();
  if (pid) { const done = wuToday(pid); done[i] = !done[i]; localStorage.setItem(WU, JSON.stringify({ pass: pid, date: L.today(), done })); return render(); }
  const s = active(); s.warmupDone[i] = !s.warmupDone[i]; upsert('sessions', s); render();
};
acts.toggleSound = () => { cfg.sound = cfg.sound === false; saveCfg(); if (cfg.sound) unlockAudio(); else { try { audioCtx?.close(); } catch {} audioCtx = null; } render(); };
acts.toggleWake = () => { cfg.wake = cfg.wake === false; saveCfg(); if (!cfg.wake) unwake(); render(); };
acts.wuStart = () => go('#/pas');
acts.wuSkip = () => { const s = active(); if (!s.warmupDone.some(Boolean)) { s.warmupSkipped = true; upsert('sessions', s); } go('#/pas'); };

// ---------------- Session (én øvelse ad gangen) ----------------
let pzKeepOpen = false, focusNext = true;
const ytId = (u) => String(u || '').match(/(?:youtu\.be\/|[?&]v=|embed\/|shorts\/|live\/)([\w-]{11})/)?.[1] || null;
function videoCard(url, inner) {
  if (!url) return '';
  const id = ytId(url);
  if (!id) return `<a class="vid" href="${esc(url)}" target="_blank" rel="noopener">${icon('video')} Se video</a>`;
  return `<details class="gd vd ${inner ? 'inner' : ''}" data-yt="${id}"><summary><span class="pz-ic vi">${icon('video')}</span><span class="pz-main"><b>Video</b><span>Se den her i appen</span></span><span class="pz-open">${icon('chevd')}</span></summary>
    <div class="pz-body"><div class="vbox"></div><a class="vid" href="${esc(url)}" target="_blank" rel="noopener">${icon('video')} Åbn på YouTube</a></div></details>`;
}
document.addEventListener('toggle', (e) => {
  const d = e.target; if (!d.matches?.('details.vd')) return;
  const box = d.querySelector('.vbox'); if (!box) return;
  if (!d.open) { box.innerHTML = ''; return; }
  box.innerHTML = navigator.onLine
    ? `<iframe src="https://www.youtube-nocookie.com/embed/${d.dataset.yt}?playsinline=1&rel=0" title="Video" loading="lazy" allow="fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`
    : '<p class="muted">Videoen kræver net. Linket herunder virker, når du er online.</p>';
}, true);

function session() {
  const s = active(); if (!s) return redirect('#/');
  const p = passById(s.passId);
  if (!p || !s.entries.length) { app.innerHTML = `<section class="pad"><h1 class="display">Passet har ingen øvelser</h1><p class="muted">${p ? 'Læg øvelser i passet, så dukker de op her.' : 'Passet er slettet fra programmet. Loggede sæt kan stadig gemmes.'}</p>${p ? `<a class="btn primary wide" href="#/program/${p.id}">Ret passet</a>` : '<button class="btn primary wide" data-act="finish">Afslut og gem</button>'}<button class="btn danger wide" data-act="cancel">Slet dette pas</button></section>`; return; }
  const idx = Math.min(s.cursor || 0, s.entries.length - 1);
  const entry = s.entries[idx];
  const ex = exById(entry.exerciseId) || { name: entry.name, variants: {}, restSec: 90 };
  const variant = ex.variants?.[s.block] || ex.variants?.std || { text: '' };
  const tgt = L.parseTarget(variant.text);
  const hist = L.historyFor(data, entry.swappedFrom ? null : entry.exerciseId, s.id, entry.name);
  const mob = L.isMob(ex);
  // Teknik og video følger den øvelse, der faktisk laves (også ved udskiftning til en øvelse fra biblioteket).
  const gd = entry.swappedFrom ? (L.libFind(data, entry.name) || {}) : ex;
  const prev = hist[0]?.entry.sets || [];
  const target = entry.swappedFrom ? null : data.targets.find(t => t.id === entry.exerciseId && !t.deleted);
  const sugg = L.suggestNext(hist, variant, s.block);
  const oldNotes = L.notesFor(data, entry.swappedFrom ? null : entry.exerciseId, s.id, entry.name);
  const nRows = Math.max((tgt.sets || 3) + (entry.extra || 0), entry.sets.length);
  // Pausen kører videre, selv om du går til næste øvelse for at stille op.
  const resting = rest && rest.until > Date.now();
  const restHere = resting && rest.exId === entry.exerciseId;
  const rEx = (resting && exById(rest.exId)) || ex, rInfo = restInfo(s, rEx), rNow = s.restToday?.[rInfo.key];
  const pz = ex.pause;
  const pzWhere = pz ? data.program.passes.flatMap(q => q.exercises.filter(x => x.pause?.name === pz.name).map(x => `${x.name} (${q.name})`)) : [];
  const nextI = stepFrom(s, 1), prevI = stepFrom(s, -1), isLast = nextI < 0;
  const baseMob = +((pz?.dose || '').match(/(\d+)\s*[x×]/i)?.[1] || (pz?.dose || '').match(/\d+/)?.[0] || 2);
  const mobTotal = Math.min(Math.max(entry.mobN || baseMob, baseMob, entry.mobDone || 0), 12), mobDone = entry.mobDone || 0;
  const pzKeep = pzKeepOpen; pzKeepOpen = false;
  entry.draft ||= {};
  const show = (v) => (v === '' || v == null ? '' : typeof v === 'number' ? kgTxt(v) : v);
  const rowVal = (i, f) => (i < entry.sets.length ? entry.sets[i][f] : entry.draft[i]?.[f]);
  const goalAi = !!(target?.sets?.length);
  const goalSets = goalAi ? target.sets : (sugg?.sets || []);
  const ph = (i, f) => {
    const g = goalSets[i]; if (g && g[f] != null && g[f] !== '') return show(g[f]);
    const nx = entry.sets.length;
    const v = i === nx ? (i === 0 ? sugg?.[f] ?? prev[0]?.[f] : entry.sets[i - 1]?.[f]) : prev[i]?.[f];
    return show(v ?? prev[prev.length - 1]?.[f] ?? (f === 'reps' ? tgt.repLo : ''));
  };
  const priorBest = hist.reduce((m, h) => Math.max(m, ...h.entry.sets.map(x => L.e1rm(x.kg, x.reps))), 0);
  const pair = ex.id ? pairOf(p, ex) : null;
  const other = pair ? (pair.first === ex ? pair.second : pair.first) : null;
  const partner = other ? s.entries.findIndex(e => e.exerciseId === other.id) : -1;
  const code = (e) => { const x = exById(e.exerciseId); const q = passById(s.passId); return x && q ? letterOf(q, x) : ''; };
  const label = (e) => `${code(e) ? code(e) + ' ' : ''}${e.name}`;

  app.innerHTML = `
  <header class="top">
    <button class="tb back" data-act="openLeave" aria-label="Forlad pas">${icon('chevl')}<span>${esc(p.name)}</span></button>
    <span class="tnav"><button class="tn" data-act="move" data-d="-1" ${prevI < 0 ? 'disabled' : ''} aria-label="Forrige øvelse">${icon('chevl')}</button><button class="tb mid" data-act="openOverview" aria-label="Øvelse ${idx + 1} af ${s.entries.length}. Vis alle øvelser">${idx + 1} af ${s.entries.length}${icon('chevd')}</button><button class="tn" data-act="move" data-d="1" ${isLast ? 'disabled' : ''} aria-label="Næste øvelse">${icon('chev')}</button></span>
    <button class="nb-icon" data-act="openMore" aria-label="Flere valg">${icon('dots')}</button>
  </header>
  <dialog class="sheet" id="leave"><div class="sheet-in">
    <h2>Forlad ${esc(p.name)}</h2>
    <p class="cuetext">Du har ${s.entries.reduce((n, e) => n + e.sets.length, 0)} loggede sæt.</p>
    <div class="sheet-actions">
      <button type="button" class="btn primary" data-act="leave">Gem og luk, fortsæt senere</button>
      <button type="button" class="btn" data-act="switchPass">Forkert pas, vælg et andet</button>
      <button type="button" class="btn" data-act="finish">Afslut pas nu</button>
      <button type="button" class="btn danger" data-act="cancel">Slet dette pas</button>
      <button type="button" class="btn ghost" data-act="closeSheets">Fortsæt træning</button>
    </div></div></dialog>
  <dialog class="sheet" id="sspick"><div class="sheet-in">
    <h2>Superset med ${esc(label(entry))}</h2>
    <p class="cuetext">Du laver et sæt af hver på skift. Pausen kommer efter det andet sæt.</p>
    <div class="ovl">${s.entries.map((e, i) => i === idx ? '' : `<button type="button" class="ov ${i === partner ? 'cur' : ''}" data-act="ssSet" data-i="${i}"><span class="ov-st">${icon('link')}</span><span class="ov-main"><b>${esc(label(e))}</b></span></button>`).join('')}</div>
    <div class="sheet-actions">${partner >= 0 ? '<button type="button" class="btn danger" data-act="ssClear">Fjern superset</button>' : ''}<button type="button" class="btn ghost" data-act="closeSheets">Luk</button></div>
  </div></dialog>
  ${swapSheet(ex, entry)}
  <dialog class="sheet" id="overview"><div class="sheet-in">
    <h2>${esc(p.name)}, alle øvelser</h2>
    <div class="ovl">${(() => {
      const q = p; const out = []; const used = new Set();
      const row = (e, i) => { const x = exById(e.exerciseId); return `<button type="button" class="ov ${i === idx ? 'cur' : ''} ${e.sets.length ? 'has' : ''}" data-act="jumpClose" data-i="${i}"><span class="ov-st">${e.skipped ? '–' : e.sets.length ? icon('check') : i + 1}</span><span class="ov-main"><b>${esc(label(e))}</b><small>${e.skipped ? 'Sprunget over' : e.sets.length ? `${e.sets.length} sæt logget` : 'Ikke startet'}</small>${x?.pause ? `<span class="ov-sub"><em>Mellem sæt</em>${esc(x.pause.name)}</span>` : ''}</span></button>`; };
      s.entries.forEach((e, i) => {
        if (used.has(i)) return;
        const x = exById(e.exerciseId); const pr = x ? pairOf(q, x) : null;
        const oid = pr ? (pr.first === x ? pr.second.id : pr.first.id) : null; const j = oid ? s.entries.findIndex(y => y.exerciseId === oid) : -1;
        if (j >= 0 && !used.has(j)) { const [a1, b1] = i < j ? [i, j] : [j, i]; used.add(a1); used.add(b1); out.push(`<div class="ovpair"><small>Superset, på skift</small>${row(s.entries[a1], a1)}${row(s.entries[b1], b1)}</div>`); }
        else { used.add(i); out.push(row(e, i)); }
      });
      return out.join('');
    })()}</div>
    <div class="sheet-actions"><button type="button" class="btn primary" data-act="finish">Afslut pas</button><button type="button" class="btn ghost" data-act="closeSheets">Luk</button></div>
  </div></dialog>
  ${['error', 'offline'].includes(syncStatus.state) ? `<div class="syncline">${syncChip()}</div>` : ''}
  <div class="prog">${s.entries.map((e, i) => `<button class="${i === idx ? 'cur' : ''} ${e.sets.length ? 'has' : ''} ${e.skipped ? 'skip' : ''}" data-act="jump" data-i="${i}" aria-label="${esc(e.name)}"></button>`).join('')}</div>

  <section class="ex">
    <h1 class="ex-name">${code(entry) ? `<span class="code">${esc(code(entry))}</span>` : ''}${esc(entry.name)}</h1>
    ${partner >= 0 ? `<div class="ssw" role="group" aria-label="Superset, på skift">${[entry, s.entries[partner]].sort((x, y) => s.entries.indexOf(x) - s.entries.indexOf(y)).map(e => { const k = s.entries.indexOf(e), cur = k === idx, tot = Math.max(L.parseTarget(((exById(e.exerciseId)?.variants || {})[s.block] || (exById(e.exerciseId)?.variants || {}).std || {}).text || '').sets || 3, e.sets.length); return `<button class="${cur ? 'on' : ''}" data-act="jump" data-i="${k}" aria-pressed="${cur}"><b>${esc(code(e))}</b><span>${esc(e.name)}</span><small>${e.sets.length} af ${tot} sæt</small></button>`; }).join('')}</div>` : ''}
    <div class="alts" role="group" aria-label="Variant af øvelsen">${ex.alts?.length ? variantsOf(ex).map(n => `<button type="button" class="chip ${L.normName(n) === L.normName(entry.name) ? 'on' : ''}" data-act="swapTo" data-n="${esc(n)}" aria-pressed="${L.normName(n) === L.normName(entry.name)}">${esc(n)}</button>`).join('') : ''}<button type="button" class="chip swp" data-act="openSwap">${icon('swap')} Udskift</button></div>
    <div class="vars">${(mob ? ['std'] : ['std', 'hyp', 'deload']).map(k => ex.variants?.[k]?.text ? `<div class="v var ${(s.block === k || mob) ? 'on' : ''}"><b>${{ std: mob ? 'Dosis' : 'Hele året', hyp: 'Hypertrofi', deload: 'Deload' }[k]}</b><span>${esc(ex.variants[k].text)}</span></div>` : '').join('')}${pair && pair.first === ex && partner >= 0
      ? `<div class="v"><b>Pause</b><span>Direkte videre til ${esc(code(s.entries[partner]) || s.entries[partner].name)}</span></div>`
      : (() => { const k = pair && partner >= 0 ? pair.first.id : ex.id, std = ex.restSec || 0, today = s.restToday?.[k];
          return `<button type="button" class="v vbtn" data-act="openRest" aria-label="Ændr pause"><b>Pause${today != null && today !== std ? ' i dag' : ''}</b><span>${today != null ? fmtRest(today) : std ? fmtRest(std) : 'ingen'}${today != null && today !== std ? ` <small>(standard ${fmtRest(std)})</small>` : ''}</span></button>`; })()}</div>
    <dialog class="sheet" id="restpick"><div class="sheet-in">
      <h2>Pause for ${esc(label(s.entries.find(e => e.exerciseId === rEx.id) || entry))}</h2>
      <p class="cuetext">Standard ${rInfo.std ? fmtRest(rInfo.std) : 'ingen'}${rInfo.why ? `. ${esc(rInfo.why)}` : ''}</p>
      <div class="restgrid">${[60, 90, 120, 150, 180, 240, 300].map(v => `<button type="button" class="chip ${v === (rNow ?? rInfo.std) ? 'on' : ''}" data-act="setRest" data-v="${v}">${fmtRest(v)}${v === rInfo.std ? ' ★' : ''}</button>`).join('')}</div>
      <p class="muted small">Gælder kun resten af dette pas. ★ er den anbefalede standard fra dine kilder.</p>
      <div class="sheet-actions">${rNow != null ? '<button type="button" class="btn" data-act="setRest" data-v="std">Tilbage til standard</button>' : ''}<button type="button" class="btn ghost" data-act="closeSheets">Luk</button></div>
    </div></dialog>
    ${entry.swappedFrom ? `<p class="note-line amber">I stedet for ${esc(entry.swappedFrom)}${entry.swapNote ? `: ${esc(entry.swapNote)}` : ''}</p>` : ''}
    ${target && !goalAi && target.text ? `<p class="note-line acc">Coach: ${esc(target.text)}</p>` : ''}
    ${goalSets.length ? `<div class="goal ${goalAi ? 'ai' : ''}">
      <b class="goal-h">${goalAi ? `Din træner, uge ${target.week ?? L.weekInCycle(absWeek(), data.cycle.length)} (kg × reps)` : 'Mål i dag (kg × reps)'}</b>
      <ol class="goal-l">${goalSets.map((x, i) => `<li><span>Sæt ${i + 1}</span><b>${x.kg ? kgTxt(x.kg) + '×' : ''}${x.reps}${x.kg ? '' : ' reps'}</b></li>`).join('')}</ol>
      <small>${esc(goalAi ? (target.text || '') : ('Appens forslag: ' + (sugg?.why || '')))}</small>
    </div>` : ''}
    ${entry.skipped ? '<p class="note-line red">Sprunget over i dag</p>' : ''}

    <div class="big">
      ${Array.from({ length: nRows }, (_, i) => {
        const done = i < entry.sets.length, pv = prev[i];
        const nx = i === entry.sets.length;
        if (mob) return `<div class="sr mobr ${done ? 'd' : ''} ${nx ? 'nx' : ''}"><span class="n">${i + 1}</span><b class="mob-d">${esc(variant.text.replace(/^\s*\d+\s*[×x]\s*/, ''))}</b><button class="ck" data-act="${done ? 'undo' : 'done'}" data-i="${i}" ${!done && !nx ? 'disabled' : ''} aria-label="${done ? 'Fortryd' : 'Udført'} sæt ${i + 1}">${icon('check')}</button></div>`;
        return `<div class="sr ${done ? 'd' : ''} ${nx ? 'nx' : ''}">
          <span class="n">${i + 1}</span>
          <div class="mid">
            <div class="nums">
              <input class="inp kg" inputmode="decimal" data-row="${i}" data-f="kg" value="${show(rowVal(i, 'kg'))}" placeholder="${ph(i, 'kg') || 'kg'}" aria-label="Kg, sæt ${i + 1}"><span class="u">kg</span>
              <span class="x">×</span>
              <input class="inp rp" inputmode="numeric" data-row="${i}" data-f="reps" value="${rowVal(i, 'reps') ?? ''}" placeholder="${ph(i, 'reps')}" aria-label="Reps, sæt ${i + 1}"><span class="u">reps</span>
            </div>
            <span class="pv">${done && priorBest > 0 && L.e1rm(entry.sets[i].kg, entry.sets[i].reps) > priorBest ? '<em class="prb">Ny rekord</em> ' : ''}${pv ? `Forrige ${kgTxt(pv.kg)} × ${pv.reps}` : 'Ingen tidligere'}</span>
          </div>
          <button class="ck" data-act="${done ? 'undo' : 'done'}" data-i="${i}" ${!done && !nx ? 'disabled' : ''} aria-label="${done ? 'Fortryd' : 'Udfør'} sæt ${i + 1}">${icon('check')}</button>
        </div>`; }).join('')}
      <div class="setbtns"><button class="addset" data-act="addset">${icon('plus')} Tilføj sæt</button>${(entry.extra || 0) > 0 && nRows > entry.sets.length ? `<button class="addset rm" data-act="rmset" aria-label="Fjern det sidste tomme sæt">${icon('x')} Fjern sæt</button>` : ''}</div>
    </div>

    ${pz ? `<details class="pz ${pz.kind}" ${pzKeep ? 'open' : ''}>
      <summary>
        <span class="pz-ic">${icon(pz.kind === 'skulder' ? 'shield' : 'move')}</span>
        <span class="pz-main"><small>Mellem sæt, ${pz.kind === 'skulder' ? 'skulder' : 'mobilitet'}</small><b>${esc(pz.name)}</b><span>${esc(pz.dose)}</span></span>
        <span class="pz-open">${icon('chevd')}</span>
      </summary>
      <div class="pz-body">
        <h4>Udført i dag <span id="mobcnt" class="mobcnt">${mobDone} af ${mobTotal} sæt</span></h4>
        <div class="mob">${Array.from({ length: mobTotal }, (_, i) => `<button type="button" class="mc ${i < mobDone ? 'on' : ''}" data-act="mob" data-n="${i + 1}" aria-label="Sæt ${i + 1} af pauseøvelsen">${i + 1}</button>`).join('')}<button type="button" class="mc plus" data-act="mobAdd" aria-label="Tilføj sæt">${icon('plus')}</button></div>
        ${pz.steps ? `<h4>Sådan gør du</h4><p>${esc(pz.steps)}</p>` : ''}
        ${pz.why ? `<h4>Formål og kilde</h4><p>${esc(pz.why)}</p>` : ''}
        ${pzWhere.length ? `<h4>Køres mellem sæt på</h4><p>${pzWhere.map(w => esc(w)).join('<br>')}</p>` : ''}
        ${videoCard(pz.link, true)}
      </div>
    </details>` : ''}

    ${(gd.steps || gd.focus || ex.notes || gd.video) ? `<details class="gd how"><summary><span class="pz-ic">${icon('steps')}</span><span class="pz-main"><b>Sådan gør du</b><span>Teknik${gd.video ? ' og video' : ''}</span></span><span class="pz-open">${icon('chevd')}</span></summary>
      <div class="pz-body">${gd.steps ? ulOf(gd.steps) : ''}${gd.focus ? `<h4>${icon('target')} Fokus</h4>${ulOf(gd.focus)}` : ''}${ex.notes ? `<h4>Noter</h4><p>${esc(ex.notes)}</p>` : ''}${videoCard(gd.video, true)}</div></details>` : ''}
    ${(gd.whyEx || gd.why) ? `<details class="gd why"><summary><span class="pz-ic">${icon('spark')}</span><span class="pz-main"><b>Hvorfor den er i dit program</b><span>${gd.whyEx ? 'Øvelsen, sæt og reps, kilde' : 'Videnskaben bag'}</span></span><span class="pz-open">${icon('chevd')}</span></summary>
      <div class="pz-body">${gd.whyEx
        ? `<h4>${icon('target')} Hvorfor netop denne øvelse</h4><p>${esc(gd.whyEx)}</p>${ex.whyDose && gd === ex ? `<h4>${icon('reps')} Hvorfor ${esc(ex.variants?.std?.text || 'dette antal')}</h4><p>${esc(ex.whyDose)}</p>` : ''}${ex.restWhy && gd === ex ? `<h4>Hvorfor ${fmtRest(ex.restSec)} pause</h4><p>${esc(ex.restWhy)}</p>` : ''}${gd.src ? `<p class="src">${icon('book')} ${esc(gd.src)}</p>` : ''}`
        : `<p>${esc(gd.why)}</p>`}</div></details>` : ''}

    <section class="exnotes" aria-labelledby="exn-h">
      <h2 id="exn-h">${icon('pen')} Noter</h2>
      <textarea id="exnote" rows="3" aria-label="Note til ${esc(entry.name)} i dag" placeholder="Hvordan føltes øvelsen i dag?">${esc(entry.note || '')}</textarea>
      <div class="formline" role="group" aria-label="Dagsform for hele passet"><small>Dagsform, gælder hele passet</small>
        <div class="chips">${Object.entries(L.FORMS).map(([k, t]) => `<button type="button" class="chip ${s.form === k ? 'on' : ''}" data-act="form" data-v="${k}" aria-pressed="${s.form === k}">${t}</button>`).join('')}</div>
        ${L.isOff(s) ? '<p class="muted small">Dagens vægte bruges ikke som udgangspunkt for næste mål, hvis du har et friskt pas fra de sidste 4 uger.</p>' : ''}</div>
      ${oldNotes.length ? `<h3>Tidligere noter</h3><ul class="oldnotes">${oldNotes.slice(0, 3).map(h => `<li><small>${h.session.date ? fmtDate(h.session.date) : `Gammelt ark${h.session.week ? `, uge ${h.session.week}` : ''}`}${L.isOff(h.session) ? ` · ${L.FORMS[h.session.form]}` : ''}</small><p>${esc(h.entry.note)}</p></li>`).join('')}</ul>${oldNotes.length > 3 && ex.id ? `<a class="btn small" href="#/historik/${ex.id}">Se alle ${oldNotes.length}</a>` : ''}` : ''}
    </section>

    <dialog class="sheet" id="more">
      <form method="dialog" class="sheet-in">
        <h2>${esc(entry.name)}</h2>
        <div class="sheet-actions">
          <button type="button" class="btn primary" data-act="openSwap">${icon('swap')} Udskift øvelsen</button>
          <button class="btn" data-act="skipEx" value="skip">${entry.skipped ? 'Fortryd spring over' : 'Spring øvelsen over'}</button>
          <button type="button" class="btn" data-act="openSsFrom">${icon('link')} ${partner >= 0 ? 'Ret superset' : 'Lav superset'}</button>
          ${ex.id ? `<a class="btn" href="#/program/${p.id}/${ex.id}">Ret øvelsen i programmet</a>` : ''}
          ${L.isMobPass(p) ? '' : '<a class="btn" href="#/klar">Vis noter og principper</a>'}
          ${p.warmup?.length ? '<a class="btn" href="#/opvarmning">Vis opvarmning</a>' : ''}
          <button class="btn ghost" value="close">Luk</button>
        </div>
      </form>
    </dialog>
  </section>

  ${resting ? `<div class="restbar">
    <button class="btn ghost rb15" data-act="rest15" data-d="-15" aria-label="15 sekunder mindre">−15</button>
    <button type="button" class="rb-clock" data-act="openRest" aria-label="Ændr pausens længde"><small>Pause · tryk for at ændre</small><b id="clock">${clockText()}</b></button>
    <button class="btn ghost rb15" data-act="rest15" data-d="15" aria-label="15 sekunder mere">+15</button>
    ${pz && restHere && !rest.pzDone ? `<button class="btn tonal" data-act="pz" data-v="1">${icon('check')} ${pz.kind === 'skulder' ? 'Skulder' : 'Mobilitet'}</button>` : pz && restHere ? `<span class="rb-ok">${icon('check')}</span>` : ''}
    <button class="btn ghost icon" data-act="endrest" aria-label="Stop pausen">${icon('x')}</button>
  </div>` : ''}
  <nav class="exbar">
    <button class="btn icon" data-act="move" data-d="-1" ${prevI < 0 ? 'disabled' : ''} aria-label="Forrige øvelse">${icon('chevl')}</button>
    ${isLast ? '<button class="btn primary" data-act="finish">Afslut pas</button>' : `<button class="btn primary" data-act="move" data-d="1"><span>Næste</span><small>${esc(label(s.entries[nextI]))}</small></button>`}
  </nav>`;

  // Skriv kg og reps: sættet afkrydses automatisk, når begge er udfyldt (ved Enter/forlad felt, eller kort pause i skrivning).
  let tm;
  const rowIn = (i, f) => app.querySelector(`input[data-row="${i}"][data-f="${f}"]`);
  const commit = (i) => {
    const kgI = rowIn(i, 'kg'), rpI = rowIn(i, 'reps'); if (!kgI || !rpI) return;
    if (i < entry.sets.length) {
      const reps = parseInt(rpI.value, 10), kg = num(kgI.value);
      if (kgI.value.trim() === '' || !(kg >= 0) || !(reps > 0)) { kgI.value = kgTxt(entry.sets[i].kg); rpI.value = entry.sets[i].reps; return toast('Skriv både kg og reps. Sættet er uændret', true); }
      if (entry.sets[i] && (reps !== entry.sets[i].reps || (kg || 0) !== entry.sets[i].kg)) { entry.sets[i] = { kg: kg || 0, reps }; upsert('sessions', s); toast('Sæt rettet'); }
      return;
    }
    entry.draft[i] = { kg: kgI.value, reps: rpI.value }; save();
    if (i === entry.sets.length && kgI.value.trim() !== '' && parseInt(rpI.value, 10) > 0) acts.done({ i });
  };
  app.querySelectorAll('input[data-row]').forEach(inp => {
    const i = +inp.dataset.row;
    inp.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { const kgI = rowIn(i, 'kg'), rpI = rowIn(i, 'reps'); if (kgI && rpI && i >= entry.sets.length) { entry.draft[i] = { kg: kgI.value, reps: rpI.value }; save(); } }, 600); });
    inp.addEventListener('change', () => { clearTimeout(tm); commit(i); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
  });
  // Noten gemmes, mens du skriver. Slå passet op igen, for synk kan have udskiftet objektet.
  let nt; const noteEl = $('#exnote'), saveNote = () => { clearTimeout(nt); const cur = data.sessions.find(x => x.id === s.id), e = cur?.entries.find(x => x.exerciseId === entry.exerciseId); if (!e || (e.note || '') === noteEl.value) return; e.note = noteEl.value; upsert('sessions', cur); };
  noteEl.addEventListener('input', () => { clearTimeout(nt); nt = setTimeout(saveNote, 500); });
  noteEl.addEventListener('change', saveNote);
  if (resting) startTick();
  const nm = app.querySelector('.ex-name');
  if (nm) { let x0 = 0, y0 = 0; nm.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    nm.addEventListener('touchend', (e) => { const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; if (Math.abs(dx) > 60 && Math.abs(dy) < 40) acts.move({ d: dx < 0 ? 1 : -1 }); }, { passive: true }); }
  // Rul kun til næste sæt efter et logget sæt eller ved åbning af øvelsen, ikke ved plus/tilføj sæt.
  if (focusNext && entry.sets.length) requestAnimationFrame(() => app.querySelector('.sr.nx')?.scrollIntoView({ block: 'center', behavior: 'auto' }));
  focusNext = false;
}
const shortName = (n) => (n.length > 22 ? n.slice(0, 20) + '…' : n);
const fmtRest = (sec) => (sec >= 60 ? `${Math.floor(sec / 60)}${sec % 60 ? `:${String(sec % 60).padStart(2, '0')}` : ''} min` : `${sec} sek`);
function clockText() {
  const left = Math.max(0, Math.round((rest.until - Date.now()) / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}
// Tæller kun mens pausen vises og skærmen er synlig: ingen baggrundsarbejde.
function startTick() {
  tick = setInterval(() => {
    if (document.hidden) return;
    if (!rest || rest.until <= Date.now()) { clearInterval(tick); rest = null; localStorage.removeItem('traening.rest'); navigator.vibrate?.(300); beep(); if (busy()) { document.querySelector('.restbar')?.remove(); toast('Pausen er slut'); } else render(); return; }
    const c = $('#clock'); if (c) c.textContent = clockText();
  }, 1000);
}
// Tilbage i appen under et pas: tænd skærmlåsen igen, og sig til, hvis pausen udløb mens appen var skjult.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !location.hash.startsWith('#/pas')) return;
  wake();
  if (rest && rest.until <= Date.now()) { rest = null; localStorage.removeItem('traening.rest'); toast('Pausen er slut'); if (!busy()) render(); }
  else if (rest && !busy()) render();
});

const num = (v) => parseFloat(String(v ?? '').replace(',', '.'));
acts.done = ({ i }) => {
  const s = active(), entry = s.entries[s.cursor || 0], ex = exById(entry.exerciseId), mob = L.isMob(ex);
  const val = (f) => { const el = app.querySelector(`input[data-row="${i}"][data-f="${f}"]`); return el.value.trim() !== '' ? el.value : el.placeholder; };
  const kgRaw = mob ? 0 : num(val('kg'));
  if (!(kgRaw >= 0)) return toast('Skriv kg (0 ved kropsvægt)', true);
  const kg = kgRaw || 0;
  const reps = mob ? L.parseTarget(ex.variants?.std?.text || '').repLo || 1 : parseInt(val('reps'), 10);
  if (!(reps > 0)) return toast('Skriv antal reps', true);
  unlockAudio(); s.undoStamp = { ex: entry.exerciseId, i: entry.sets.length, startedAt: s.startedAt, lastSetAt: s.lastSetAt }; L.markSet(s);
  entry.sets.push({ kg, reps }); delete entry.draft?.[i]; entry.skipped = undefined; focusNext = true;
  upsert('sessions', s);
  const pr = ex ? pairOf(passById(s.passId), ex) : null;
  const oEx = pr ? (pr.first === ex ? pr.second : pr.first) : null;
  const j = oEx ? s.entries.findIndex(e => e.exerciseId === oEx.id) : -1;
  const goalSets = (e) => { const x = exById(e.exerciseId); return (L.parseTarget(((x?.variants || {})[s.block] || x?.variants?.std || {}).text || '').sets || 3) + (e.extra || 0); };
  const live = j >= 0 && !s.entries[j].skipped && s.entries[j].sets.length < goalSets(s.entries[j]);
  if (live && pr.first === ex) { s.cursor = j; upsert('sessions', s); toast(`Superset: nu ${s.entries[j].name}`); return render(); }
  const restOn = live ? pr.first.id : entry.exerciseId;
  // Pause: dagens valg (sat via uret) vinder over programmets evidensbaserede standard.
  const secs = s.restToday?.[ex ? restInfo(s, ex).key : restOn] ?? (ex?.restSec || (live ? pr.first.restSec : 0));
  if (secs) {
    rest = { start: Date.now(), until: Date.now() + secs * 1000, exId: restOn, setIdx: entry.sets.length - 1 }; saveRest();
    if (live) { s.cursor = j; upsert('sessions', s); }
  } else if (live) { s.cursor = j; upsert('sessions', s); }
  render();
};
acts.undo = ({ i }) => {
  const s = active(), entry = s.entries[s.cursor || 0];
  if (+i !== entry.sets.length - 1) return toast('Fortryd det seneste sæt først', true);
  const [st] = entry.sets.splice(+i, 1); entry.pauseDone.splice(+i, 1); (entry.draft ||= {})[i] = st;
  const us = s.undoStamp; if (us && us.ex === entry.exerciseId && us.i === +i) { s.startedAt = us.startedAt; s.lastSetAt = us.lastSetAt; } delete s.undoStamp;
  if (rest?.setIdx === +i) { rest = null; localStorage.removeItem('traening.rest'); }
  upsert('sessions', s); render();
};
acts.rmset = () => {
  const s = active(), e = s.entries[s.cursor || 0], ex = exById(e.exerciseId);
  const tgt = L.parseTarget(ex?.variants?.[s.block === 'deload' ? 'deload' : s.block]?.text || '');
  const rows = Math.max((tgt.sets || 3) + (e.extra || 0), e.sets.length);
  if (!(e.extra > 0)) return toast('Kun ekstra sæt kan fjernes her', true);
  if (rows - 1 < e.sets.length) return toast('Fortryd det seneste sæt først', true);
  e.extra -= 1; if (e.draft) delete e.draft[rows - 1];
  upsert('sessions', s); render();
};
acts.addset = () => { const s = active(), e = s.entries[s.cursor || 0]; e.extra = (e.extra || 0) + 1; upsert('sessions', s); render(); };
const setMob = (entry, n) => { entry.mobDone = Math.max(0, n); };
acts.mob = ({ n }) => {
  const s = active(), entry = s.entries[s.cursor || 0];
  setMob(entry, (entry.mobDone || 0) === +n ? +n - 1 : +n);
  upsert('sessions', s);
  app.querySelectorAll('.mc[data-n]').forEach(b => b.classList.toggle('on', +b.dataset.n <= entry.mobDone));
  const c = $('#mobcnt'); if (c) c.textContent = `${entry.mobDone} af ${app.querySelectorAll('.mc[data-n]').length} sæt`;
};
acts.mobAdd = () => {
  const s = active(), entry = s.entries[s.cursor || 0];
  const cur = app.querySelectorAll('.mc[data-n]').length;
  entry.mobN = Math.min(cur + 1, 12); upsert('sessions', s); pzKeepOpen = true; render();
};
acts.pz = ({ v }) => {
  const s = active(), entry = s.entries[s.cursor || 0];
  if (rest) { entry.pauseDone[rest.setIdx] = v === '1'; rest.pzDone = true; saveRest(); }
  if (v === '1') setMob(entry, (entry.mobDone || 0) + 1);
  upsert('sessions', s); toast('Pauseøvelse udført. Pausen kører videre'); render();
};
// Pause-uret: vælg længde for resten af passet (programmets standard røres ikke).
acts.openRest = () => $('#restpick')?.showModal();
acts.setRest = ({ v }) => {
  // Kører uret, gælder valget den pause, der kører, også når en anden øvelse vises.
  const s = active(), entry = s.entries[s.cursor || 0], running = rest && rest.until > Date.now();
  const ri = restInfo(s, exById(running ? rest.exId : entry.exerciseId)), key = ri.key || entry.exerciseId;
  s.restToday ||= {};
  if (v === 'std') delete s.restToday[key]; else s.restToday[key] = +v;
  const secs = s.restToday[key] ?? ri.std;
  if (running) { rest.until = (rest.start || Date.now()) + secs * 1000; saveRest(); }
  upsert('sessions', s); acts.closeSheets(); toast(v === 'std' ? 'Standardpause igen' : `Pause ${fmtRest(+v)} resten af passet`); render();
};
acts.endrest = () => { rest = null; localStorage.removeItem('traening.rest'); render(); };
acts.openMore = () => { $('#more').showModal(); document.activeElement?.blur(); };
acts.openLeave = () => $('#leave').showModal();
acts.openSs = () => $('#sspick').showModal();
acts.openSsFrom = () => { $('#more').close(); $('#sspick').showModal(); };
const clearLinks = (q, ids) => q.exercises.forEach(x => { if (ids.includes(x.id) || ids.includes(x.ssWith)) delete x.ssWith; });
acts.ssSet = ({ i }) => {
  const s = active(), q = passById(s.passId), a = exById(s.entries[s.cursor || 0].exerciseId), b = exById(s.entries[+i].exerciseId);
  if (!a || !b) return;
  clearLinks(q, [a.id, b.id]);
  const [f, g] = q.exercises.indexOf(a) < q.exercises.indexOf(b) ? [a, b] : [b, a];
  f.ssWith = g.id; acts.closeSheets(); saveProgram(); toast('Superset gemt'); render();
};
acts.ssClear = () => { const s = active(), q = passById(s.passId), a = exById(s.entries[s.cursor || 0].exerciseId); clearLinks(q, [a.id]); acts.closeSheets(); saveProgram(); toast('Superset fjernet'); render(); };
acts.openOverview = () => $('#overview').showModal();
acts.closeSheets = () => app.querySelectorAll('dialog[open]').forEach(d => d.close());
acts.openSwap = () => { acts.closeSheets(); const d = $('#swap'); d.showModal(); document.activeElement?.blur(); };
acts.jumpClose = ({ i }) => { acts.closeSheets(); acts.jump({ i }); };
acts.leave = () => { acts.closeSheets(); go('#/'); };
acts.switchPass = () => { const s = active(); acts.closeSheets(); if (discard(s, `Skift fra ${passById(s.passId)?.name}?`)) go('#/'); };
acts.rest15 = ({ d }) => { if (!rest) return; rest.until += +d * 1000; saveRest(); render(); };
acts.why = () => toast('Dobbeltprogression: ramte alle sæt øverste reps sidst, stiger vægten 2,5 kg');
acts.form = ({ v }) => { const s = active(), n = $('#exnote'); if (n) s.entries[s.cursor || 0].note = n.value; s.form = s.form === v ? undefined : v; upsert('sessions', s); render(); };
acts.move = ({ d }) => { focusNext = true; window.scrollTo(0, 0); const s = active(); const j = stepFrom(s, +d); if (j < 0) return; s.cursor = j; upsert('sessions', s); render(); };
acts.jump = ({ i }) => { focusNext = true; window.scrollTo(0, 0); const s = active(); s.cursor = +i; upsert('sessions', s); render(); };
acts.skipEx = () => { const s = active(), e = s.entries[s.cursor || 0]; e.skipped = e.skipped ? undefined : true; upsert('sessions', s); render(); };
// ---- Udskift: varianter af en øvelse. Hver variant har egne vægte, mål og noter (historyFor finder dem på navnet).
const variantsOf = (ex) => [ex.name, ...(ex.alts || [])];
const lastSetsOf = (ex, n) => (L.normName(n) === L.normName(ex.name) && ex.id ? L.historyFor(data, ex.id, active()?.id, n) : L.historyFor(data, null, active()?.id, n))[0]?.entry.sets || [];
function swapSheet(ex, entry) {
  const own = ex.id ? variantsOf(ex) : [entry.name], used = new Set(own.map(L.normName)), grp = L.libFind(data, ex.name)?.grp, mob = L.isMob(ex);
  const row = (n, tag, rm, hide) => { const s = lastSetsOf(ex, n), on = L.normName(n) === L.normName(entry.name);
    return `<div class="swr" data-sw="${esc(L.normName(n))}" ${hide ? 'data-more hidden' : ''}><button type="button" class="ov ${on ? 'cur' : ''}" data-act="swapTo" data-n="${esc(n)}"><span class="ov-st">${icon(on ? 'check' : 'swap')}</span><span class="ov-main"><b>${esc(n)}</b><small>${[tag, s.length ? 'Sidst ' + esc(L.fmtSets(s)) : 'Ikke logget endnu'].filter(Boolean).join(' · ')}</small></span></button>${rm ? `<button type="button" class="nb-icon" data-act="altRm" data-n="${esc(n)}" aria-label="Fjern ${esc(n)} fra listen">${icon('x')}</button>` : ''}</div>`; };
  const lib = sortedLib().filter(x => L.isMob(x) === mob && !used.has(L.normName(x.name))), near = lib.filter(x => grp && x.grp === grp), rest = lib.filter(x => !near.includes(x));
  return `<dialog class="sheet" id="swap"><div class="sheet-in">
    <h2>Udskift ${esc(ex.name)}</h2>
    <label class="field">Søg, eller skriv en ny øvelse<input id="swapq" class="search" autocomplete="off" autocorrect="off" spellcheck="false" autocapitalize="words" placeholder="fx Incline Smith Machine"></label>
    <button type="button" class="btn primary" id="swapnew" data-act="swapNew" hidden></button>
    <div class="ovl swl"><h3>Dine varianter</h3>${own.map((n, i) => row(n, i ? '' : 'Programmets øvelse', i > 0)).join('')}
      ${near.length ? `<h3>Samme muskelgruppe</h3>${near.map(x => row(x.name)).join('')}` : ''}<h3 data-more hidden>Resten af biblioteket</h3>${rest.map(x => row(x.name, '', false, true)).join('')}</div>
    <div class="sheet-actions"><button type="button" class="btn ghost" data-act="closeSheets">Luk</button></div>
  </div></dialog>`;
}
app.addEventListener('input', (ev) => {
  if (ev.target.id !== 'swapq') return;
  const raw = ev.target.value.trim(), q = L.normName(raw), rows = [...app.querySelectorAll('#swap .swr')];
  rows.forEach(r => { r.hidden = q ? !q.split(' ').every(w => r.dataset.sw.includes(w)) : 'more' in r.dataset; });
  app.querySelectorAll('#swap .swl h3').forEach(h => { h.hidden = !!q || 'more' in h.dataset; });
  const b = $('#swapnew'); b.hidden = !q || rows.some(r => r.dataset.sw === q); b.textContent = `Opret "${raw}"`;
});
acts.swapTo = ({ n }) => {
  const s = active(), e = s.entries[s.cursor || 0], ex = exById(e.exerciseId), base = ex?.name || e.swappedFrom || e.name;
  if (L.normName(n) === L.normName(e.name)) return acts.closeSheets();
  if (e.sets.length && !confirm(`Du har logget ${e.sets.length} sæt som ${e.name}. Skal de flyttes med til ${n}?`)) return false;
  L.setVariant(e, base, n); e.draft = {};
  const isNew = ex && L.normName(n) !== L.normName(base) && !(ex.alts || []).some(x => L.normName(x) === L.normName(n));
  if (isNew) (ex.alts ||= []).push(n);
  acts.closeSheets(); if (isNew) saveProgram(); upsert('sessions', s); toast(`Nu: ${n}`); render();
};
acts.swapNew = () => {
  const n = $('#swapq').value.trim(), ex = exById(active().entries[active().cursor || 0].exerciseId); if (!n) return;
  if (acts.swapTo({ n }) === false) return;
  if (!L.libFind(data, n)) { (data.library ||= []).push(L.libNew(data, { name: n, kind: ex?.kind || 'styrke', grp: L.libFind(data, ex?.name)?.grp, std: ex?.variants?.std?.text, hyp: ex?.variants?.hyp?.text, deload: ex?.variants?.deload?.text, dose: ex?.variants?.std?.text, restSec: ex?.restSec })); save(); render(); }
};
acts.altRm = ({ n }) => {
  const s = active(), ex = exById(s.entries[s.cursor || 0].exerciseId); if (!ex || !confirm(`Fjern ${n} fra dine varianter? Historikken bevares.`)) return;
  ex.alts = (ex.alts || []).filter(x => x !== n); if (!ex.alts.length) delete ex.alts;
  acts.closeSheets(); saveProgram(); render();
};
acts.finish = () => {
  const s = active(); if (!s) return;
  const done = s.entries.filter(e => e.sets.length).length;
  const nSets = s.entries.reduce((n, e) => n + e.sets.length, 0), vol = Math.round(s.entries.reduce((n, e) => n + e.sets.reduce((m, x) => m + (+x.kg || 0) * (+x.reps || 0), 0), 0));
  const mob = s.entries.reduce((n, e) => n + (e.mobDone || 0), 0);
  if (!confirm(`Afslut ${passById(s.passId)?.name}?\n\n${done} af ${s.entries.length} øvelser, ${nSets} sæt, ${vol} kg samlet løftet${mob ? `, mobilitet ${mob} sæt` : ''}.`)) return;
  app.querySelectorAll('dialog[open]').forEach(d => d.close());
  // Afsluttes passet først i en ny uge, hører det stadig til ugen med det seneste sæt.
  const left = () => L.weekPasses(data).some(p => !data.sessions.some(x => x.passId === p.id && L.countsIn(data, x, absWeek()))), before = left();
  delete s.undoStamp; L.stampDone(s, L.trainingAbsWeek(data, s.lastSetAt ? L.dayOf(s.lastSetAt) : L.today()), data.cycle.length); upsert('sessions', s);
  acts.endrest(); sessionStorage.setItem('traening.wk', before && !left() ? String(week()) : ''); go('#/faerdig/' + s.id); autoSync();
};

// ---------------- Historik ----------------
const topKg = (sets) => sets.reduce((m, x) => Math.max(m, +x.kg || 0), 0);
const volOf = (sets) => sets.reduce((m, x) => m + (+x.kg || 0) * (+x.reps || 0), 0);
const repsOf = (sets) => sets.reduce((m, x) => m + (+x.reps || 0), 0);
// Én måling pr. logget øvelse, ældst først
function seriesFor(exId, name) {
  return (name ? L.historyFor(data, null, null, name) : L.historyFor(data, exId)).slice().reverse().map(h => ({ h, sets: h.entry.sets, s: h.session }));
}
const METRICS = { kg: ['Topvægt', 'kg', (p) => topKg(p.sets)], e1: ['Est. 1RM', 'kg', (p) => p.sets.reduce((m, x) => Math.max(m, L.e1rm(x.kg, x.reps)), 0)], vol: ['Volumen', 'kg', (p) => volOf(p.sets)] };
let hMetric = 'kg', hRange = 'alle', hSel = null;
function spark(vals) {
  if (vals.length < 2) return '';
  const W = 64, H = 24, lo = Math.min(...vals), hi = Math.max(...vals), x = (i) => 2 + (i * (W - 4)) / (vals.length - 1), y = (v) => H - 3 - ((v - lo) / (hi - lo || 1)) * (H - 6);
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(vals.length - 1).toFixed(1)}" cy="${y(vals[vals.length - 1]).toFixed(1)}" r="2.6"/></svg>`;
}
// Historik: overblik øverst, derefter "Øvelser" (pr. pas, sammenklappelig) eller "Pas" (hver træning foldet ud).
let hTab = 'ex';
acts.hTab = ({ t }) => { hTab = t; render(); };
const durOf = L.minsOf;
const setPills = (all, max = 99) => { const sets = all.filter(x => x.reps != null); return !sets.length && all.length ? '<span>Udført</span>' : sets.slice(0, max).map(x => `<span>${x.kg ? kgTxt(x.kg) + '×' : ''}${x.reps}</span>`).join('') + (sets.length > max ? `<span class="more">+${sets.length - max}</span>` : ''); };
function history(exId, name) {
  if (exId) return historyDetail(exId, name);
  const done = data.sessions.filter(s => s.status === 'done' && !s.deleted);
  const wk = absWeek(), doneWk = done.filter(s => L.countsIn(data, s, wk) && !L.isMobPass(passById(s.passId)));
  const setsWk = doneWk.reduce((n, s) => n + s.entries.reduce((m, e) => m + e.sets.length, 0), 0);
  const volWk = Math.round(doneWk.reduce((n, s) => n + s.entries.reduce((m, e) => m + volOf(e.sets), 0), 0));
  const mon = new Date(L.today() + 'T00:00:00'); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
  const actWk = data.activities.filter(x => !x.deleted && x.date >= mon.toLocaleDateString('sv-SE')).length;
  const nP = L.weekPasses(data).length || 4, isWk = (s) => !s.imported && !L.isMobPass(passById(s.passId));
  const weeks = Array.from({ length: 8 }, (_, i) => wk - 7 + i).filter(w => w >= 1).map(w => ({ w, n: done.filter(s => s.weekNo === w && isWk(s)).length }));
  const strip = `<div class="hweeks" aria-label="Gennemførte pas de seneste uger">${weeks.map(({ w, n }) => `<div class="${w === wk ? 'now' : ''}"><i style="height:${Math.min(100, Math.round(n / nP * 100))}%"></i><small>U${L.weekInCycle(w, data.cycle.length)}</small></div>`).join('')}</div>`;
  const exTab = data.program.passes.map(p => {
    const cards = p.exercises.map(e => {
      const ser = seriesFor(e.id), noKg = ser.every(q => !topKg(q.sets)), vu = noKg ? 'reps' : 'kg', vals = ser.map(q => (noKg ? repsOf : topKg)(q.sets)).filter(v => v > 0), last = ser[ser.length - 1];
      const d = vals.length > 1 ? vals[vals.length - 1] - vals[vals.length - 2] : 0, best = vals.length ? Math.max(...vals) : 0;
      const isPr = vals.length > 1 && vals[vals.length - 1] === best;
      return `<a class="hx" data-n="${esc(e.name.toLowerCase())}" href="#/historik/${e.id}">
        <div class="hx-top"><b>${esc(e.name)}</b>${isPr ? '<span class="pill pr">PR</span>' : vals.length > 1 && d ? `<span class="pill ${d > 0 ? 'up' : 'dn'}">${d > 0 ? '▲ +' : '▼ '}${kgTxt(d)} ${vu}</span>` : ''}</div>
        <div class="hx-body"><div>${last ? `<div class="setpills">${setPills(last.sets, 5)}</div><small class="muted">${last.s.date ? 'Sidst ' + fmtDate(last.s.date) : 'Importeret'}${best ? ` · bedste ${kgTxt(best)} ${vu}` : ''} · ${ser.length} ${ser.length === 1 ? 'gang' : 'gange'}</small>` : '<small class="muted">Ikke logget endnu</small>'}</div>${spark(vals.slice(-8))}</div></a>`;
    }).join('');
    const logged = p.exercises.filter(e => seriesFor(e.id).length).length;
    return `<details class="hpass" open><summary><span class="ltr">${esc(p.id)}</span><span class="hp-main"><b>${esc(p.name)}</b><small>${logged} af ${p.exercises.length} øvelser har historik</small></span><span class="pz-open">${icon('chevd')}</span></summary><div class="hxs">${cards}</div></details>`;
  }).join('');
  const list = done.slice().sort((a, b) => L.sortKey(b) - L.sortKey(a));
  const passTab = list.map(s => {
    const p = passById(s.passId), n = s.entries.reduce((m, e) => m + e.sets.length, 0), vol = Math.round(s.entries.reduce((m, e) => m + volOf(e.sets), 0)), mins = durOf(s);
    const rows = s.entries.filter(e => e.sets.length || e.skipped || e.note).map(e => `<div class="hs-ex"><b>${esc(e.name)}${e.swappedFrom ? ` <small class="muted">(i stedet for ${esc(e.swappedFrom)})</small>` : ''}</b>${(e.skipped ? '<small class="muted">Sprunget over</small>' : '') + (e.sets.length ? `<div class="setpills">${setPills(e.sets)}</div>` : '')}${e.note ? `<small>${esc(e.note)}</small>` : ''}</div>`).join('');
    return `<details class="hsess"><summary><span class="ltr">${esc(s.passId)}</span><span class="hp-main"><b>${esc(p?.name || 'Pas ' + s.passId)}</b><small>${s.date ? fmtDate(s.date) : `Importeret · uge ${s.week}`}${s.block === 'deload' ? ' · deload' : ''}</small></span><span class="hs-meta">${n} sæt${mins ? `<br>${mins} min` : ''}</span></summary>
      <div class="hs-body"><div class="hs-stats"><span><b>${vol}</b> kg løftet</span>${mins ? `<span><b>${mins}</b> min</span>` : ''}<span><b>${s.entries.filter(e => e.sets.length).length}</b> øvelser</span></div>${rows || '<p class="muted">Ingen sæt logget.</p>'}${s.note ? `<p class="anote">${esc(s.note)}</p>` : ''}</div></details>`;
  }).join('') || '<p class="muted">Ingen færdige pas endnu.</p>';
  app.innerHTML = `<section class="pad hpage"><h1 class="display">Historik</h1>
    <div class="hsum four"><div><b>${doneWk.length}<small>/${nP}</small></b><small>pas denne uge</small></div><div><b>${setsWk}</b><small>sæt</small></div><div><b>${volWk >= 1000 ? (volWk / 1000).toFixed(1).replace('.', ',') + ' t' : volWk + ' kg'}</b><small>løftet</small></div><div><b>${actWk}</b><small>aktiviteter</small></div></div>
    ${strip}
    <div class="seg" role="group" aria-label="Visning"><button class="${hTab === 'ex' ? 'on' : ''}" data-act="hTab" data-t="ex">Øvelser</button><button class="${hTab === 'pas' ? 'on' : ''}" data-act="hTab" data-t="pas">Pas</button></div>
    ${hTab === 'ex' ? `<input id="hq" class="search" type="search" placeholder="Søg øvelse" aria-label="Søg øvelse" autocomplete="off">${exTab}` : passTab}
  </section>`;
  $('#hq')?.addEventListener('input', (e) => { const q = e.target.value.trim().toLowerCase(); app.querySelectorAll('.hx[data-n]').forEach(c => { c.hidden = !!q && !c.dataset.n.includes(q); }); app.querySelectorAll('details.hpass').forEach(d => { d.hidden = !!q && !d.querySelector('.hx:not([hidden])'); if (q) d.open = true; }); });
}
acts.hMetric = ({ m }) => { hMetric = m; hSel = null; render(); };
acts.hRange = ({ r }) => { hRange = r; hSel = null; render(); };
acts.hPt = ({ i }) => { hSel = +i; render(); };
function historyDetail(exId, name) {
  const ex = exById(exId);
  const seen = new Map((ex?.alts || []).map(n => [L.normName(n), n]));
  data.sessions.forEach(s => { if (!s.deleted) s.entries.forEach(e => { if (e.exerciseId === exId && e.swappedFrom && e.sets.length && !seen.has(L.normName(e.name))) seen.set(L.normName(e.name), e.name); }); });
  const vars = [...seen.values()];
  let ser = seriesFor(exId, name);
  const noKg = ser.length && ser.every(q => !topKg(q.sets));
  const m = noKg ? { ...METRICS.kg, 1: 'reps' } : METRICS[hMetric];
  let pts = ser.map(q => ({ ...q, v: noKg ? repsOf(q.sets) : m[2](q) })).filter(p => p.v > 0);
  if (hRange !== 'alle') pts = pts.slice(-Math.max(2, +hRange));
  const sel = Math.min(hSel ?? pts.length - 1, pts.length - 1);
  const best = pts.reduce((b, p, i) => (p.v > (pts[b]?.v ?? -1) ? i : b), 0);
  const first = pts[0], last = pts[pts.length - 1];
  const unit = noKg ? 'reps' : 'kg';
  const lab = (p) => (p.s.date ? fmtDate(p.s.date) : `uge ${p.s.week}`);
  app.innerHTML = `<section class="pad">
    <a class="crumb" href="#/historik">Historik</a>
    <h1 class="display small">${esc(name || ex?.name || exId)}</h1>
    ${vars.length ? `<div class="chips alts" role="group" aria-label="Variant">${[ex?.name || exId, ...vars].map((n, i) => `<a class="chip ${(i ? n === name : !name) ? 'on' : ''}" href="#/historik/${esc(exId)}${i ? '/' + encodeURIComponent(n) : ''}">${esc(n)}</a>`).join('')}</div>` : ''}
    ${pts.length ? `<div class="stats two"><div><small>Bedste</small><b>${kgTxt(pts[best].v)} ${unit}</b></div><div><small>Seneste</small><b>${kgTxt(last.v)} ${unit}</b></div><div><small>Siden start</small><b>${pts.length > 1 ? (last.v - first.v > 0 ? '+' : '') + kgTxt(last.v - first.v) : '–'}</b></div><div><small>Logninger</small><b>${pts.length}</b></div></div>` : ''}
    ${noKg ? '' : `<div class="seg" role="group" aria-label="Vis">${Object.entries(METRICS).map(([k, v]) => `<button class="${hMetric === k ? 'on' : ''}" data-act="hMetric" data-m="${k}">${v[0]}</button>`).join('')}</div>`}
    <div class="seg" role="group" aria-label="Periode">${[['8', 'Seneste 8'], ['alle', 'Alle']].map(([k, t]) => `<button class="${hRange === k ? 'on' : ''}" data-act="hRange" data-r="${k}">${t}</button>`).join('')}</div>
    ${pts.length > 1 ? lineChart(pts, sel, best, unit) : '<p class="muted">Grafen vises, når der er to eller flere logninger.</p>'}
    ${pts.length ? `<div class="readout"><b>${esc(lab(pts[sel]))}${pts[sel].s.block === 'deload' ? ', deload' : ''}</b><span>${esc(L.fmtSets(pts[sel].sets))}</span>${pts[sel].h.entry.note ? `<small>${esc(pts[sel].h.entry.note)}</small>` : ''}${sel === best ? '<em>Personlig rekord</em>' : ''}</div>` : ''}
    <h2 class="h2">Alle logninger</h2>
    <div class="hcards">${ser.slice().reverse().map(({ s, h }) => `<div class="hcard slim"><div class="hc-top"><b>${s.date ? fmtDate(s.date) : 'Importeret'}</b><span class="muted">uge ${s.week}${s.block === 'deload' ? ', deload' : ''}</span></div>
      <div class="setpills">${setPills(h.entry.sets) || '<span class="muted">Ingen sæt</span>'}</div>
      ${h.entry.mobDone ? `<small class="muted">Mobilitet: ${h.entry.mobDone} sæt</small>` : ''}${h.entry.swappedFrom ? `<small class="muted">Byttet: ${esc(h.entry.name)}</small>` : ''}${h.entry.note ? `<small>${esc(h.entry.note)}</small>` : ''}</div>`).join('') || '<p class="muted">Ingen logninger endnu.</p>'}</div></section>`;
}

function lineChart(pts, sel, best, unit) {
  const W = 340, H = 200, PL = 36, PR = 12, PT = 14, PB = 26;
  const vs = pts.map(p => p.v), lo0 = Math.min(...vs), hi0 = Math.max(...vs), pad = (hi0 - lo0 || hi0 || 1) * 0.15, lo = Math.max(0, lo0 - pad), hi = hi0 + pad;
  const x = (i) => PL + (i * (W - PL - PR)) / Math.max(1, pts.length - 1);
  const y = (v) => H - PB - ((v - lo) / (hi - lo || 1)) * (H - PT - PB);
  const ticks = [lo, (lo + hi) / 2, hi].map(v => Math.round(v * 2) / 2);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const area = `${line} L${x(pts.length - 1).toFixed(1)},${H - PB} L${x(0).toFixed(1)},${H - PB} Z`;
  const xl = (i) => (pts[i].s.date ? fmtDate(pts[i].s.date).replace(/\s?\d{4}$/, '') : `u${pts[i].s.week}`);
  return `<figure class="chart big"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Udvikling over tid">
    ${ticks.map(t => `<line x1="${PL}" x2="${W - PR}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" class="grid"/><text x="${PL - 6}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end">${kgTxt(t)}</text>`).join('')}
    <path d="${area}" class="area"/><path d="${line}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
    <line x1="${x(sel).toFixed(1)}" x2="${x(sel).toFixed(1)}" y1="${PT}" y2="${H - PB}" class="cursor"/>
    ${pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="${i === sel ? 6 : i === best ? 5 : 3.5}" class="${i === sel ? 'sel' : i === best ? 'pr' : ''}"/><circle cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="16" class="hit" data-act="hPt" data-i="${i}"/>`).join('')}
    <text x="${x(0).toFixed(1)}" y="${H - 6}" text-anchor="start">${xl(0)}</text><text x="${x(pts.length - 1).toFixed(1)}" y="${H - 6}" text-anchor="end">${xl(pts.length - 1)}</text>
  </svg><figcaption>${esc(unit)} pr. logning. Tryk på et punkt. Det store punkt er din bedste.</figcaption></figure>`;
}

// ---------------- Aktivitet ----------------
const ACT_TYPES = ['Løb', 'Gåtur', 'Fodboldtræning', 'Fodboldkamp', 'Sprint', 'Cykling', 'Svømning', 'Mobilitet'];
let editAct = null, actType = 'Løb';
const paceOf = (a) => { if (!a.km || !a.minutes) return ''; const t = Math.round(a.minutes / a.km * 60); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} min/km`; };
acts.actType = ({ t }) => { actType = t; const el = $('#acttype'); if (el) el.value = t; document.querySelectorAll('.atype button').forEach(b => b.classList.toggle('on', b.dataset.t === t)); };
acts.editact = ({ id }) => { editAct = id; actView = 'log'; render(); window.scrollTo(0, 0); };
acts.cancelact = () => { editAct = null; render(); };
let actView = 'kal', calMonth = L.today().slice(0, 7), calSel = L.today();
const MONTHS = ['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'december'];
acts.actView = ({ v }) => { actView = v; render(); };
acts.calMove = ({ d }) => { const [y, m] = calMonth.split('-').map(Number); const t = new Date(y, m - 1 + +d, 1); calMonth = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`; render(); };
acts.calDay = ({ d }) => { calSel = d; render(); };
const actSeg = () => `<div class="seg" role="group" aria-label="Visning"><button class="${actView === 'kal' ? 'on' : ''}" data-act="actView" data-v="kal">Kalender</button><button class="${actView === 'log' ? 'on' : ''}" data-act="actView" data-v="log">Registrér</button></div>`;
function calEvents() {
  const m = new Map(); const add = (d, e) => { if (d) (m.get(d) || m.set(d, []).get(d)).push(e); };
  data.sessions.filter(s => s.status === 'done' && !s.deleted && !s.imported && s.date).forEach(s => {
    const p = passById(s.passId), n = s.entries.reduce((k, e) => k + e.sets.length, 0);
    add(s.date, { k: 'pas', l: s.passId, t: p?.name || `Pas ${s.passId}`, sub: `${n} sæt${durOf(s) ? `, ${durOf(s)} min` : ''}` });
  });
  data.activities.filter(a => !a.deleted).forEach(a => add(a.date, { id: a.id, note: a.note, k: 'akt', l: (a.type || '?')[0].toUpperCase(), t: a.type, sub: [a.km ? `${kgTxt(a.km)} km` : '', a.minutes ? `${a.minutes} min` : '', a.kcal ? `${a.kcal} kcal` : ''].filter(Boolean).join(', ') }));
  return m;
}
function calendarView() {
  const ev = calEvents(), [y, mo] = calMonth.split('-').map(Number);
  const first = new Date(y, mo - 1, 1), lead = (first.getDay() + 6) % 7, days = new Date(y, mo, 0).getDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${calMonth}-${String(i + 1).padStart(2, '0')}`)];
  const inMonth = [...ev].filter(([d]) => d.startsWith(calMonth));
  const nP = inMonth.reduce((n, [, a]) => n + a.filter(e => e.k === 'pas').length, 0), nA = inMonth.reduce((n, [, a]) => n + a.filter(e => e.k === 'akt').length, 0);
  const sel = ev.get(calSel) || [];
  app.innerHTML = `<section class="pad"><h1 class="display">Aktivitet</h1>${actSeg()}
    <div class="cal-h"><button class="btn icon small" data-act="calMove" data-d="-1" aria-label="Forrige måned">${icon('chevl')}</button><b>${MONTHS[mo - 1]} ${y}</b><button class="btn icon small" data-act="calMove" data-d="1" aria-label="Næste måned">${icon('chev')}</button></div>
    <div class="cal-w">${['Ma', 'Ti', 'On', 'To', 'Fr', 'Lø', 'Sø'].map(x => `<span>${x}</span>`).join('')}</div>
    <div class="cal">${cells.map(d => { if (!d) return '<i></i>'; const e = ev.get(d) || []; return `<button class="cd ${d === L.today() ? 'today' : ''} ${d === calSel ? 'sel' : ''}" data-act="calDay" data-d="${d}" aria-label="${d}${e.length ? ', ' + e.length + ' registreringer' : ''}"><span>${+d.slice(8)}</span><em>${e.slice(0, 3).map(x => `<u class="${x.k}">${esc(x.l)}</u>`).join('')}</em></button>`; }).join('')}</div>
    <p class="muted cal-sum">${nP} pas og ${nA} aktiviteter i ${MONTHS[mo - 1]}</p>
    <h2 class="h2">${fmtDate(calSel)}</h2>
    <div class="hcards">${sel.map(x => `<div class="hcard slim" ${x.id ? `data-act="editact" data-id="${x.id}" role="button" tabindex="0"` : ''}><div class="hc-top"><b>${esc(x.t)}</b><span class="pill ${x.k === 'pas' ? '' : 'up'}">${x.k === 'pas' ? 'Styrke' : 'Aktivitet'}</span></div>${x.sub ? `<small class="muted">${esc(x.sub)}</small>` : ''}${x.note ? `<p class="anote">${esc(x.note)}</p>` : ''}</div>`).join('') || '<p class="muted">Intet registreret denne dag.</p>'}</div>
  </section>`;
}
let noteDates = [L.today()], actDay = L.today();
const dayAgo = (n) => { const d = new Date(L.today() + 'T00:00:00'); d.setDate(d.getDate() - n); return d.toLocaleDateString('sv-SE'); };
function noteDatesHtml() { return noteDates.slice().sort().map(d => `<span class="dpill">${fmtDate(d)}<button type="button" data-act="nDateRm" data-d="${d}" aria-label="Fjern ${d}">×</button></span>`).join('') || '<span class="muted">Vælg mindst én dato</span>'; }
function refreshNoteDates() { const el = $('#ndates'); if (el) el.innerHTML = noteDatesHtml(); }
acts.nDate = ({ v }) => { const d = v === 'today' ? L.today() : dayAgo(1); if (!noteDates.includes(d)) noteDates.push(d); refreshNoteDates(); };
acts.nDateRm = ({ d }) => { noteDates = noteDates.filter(x => x !== d); refreshNoteDates(); };
const hintOf = (t) => { const p = L.parseActivity(t), out = []; if (t.trim()) out.push(['type', p.type, p.type]); if (p.minutes) out.push(['minutes', p.minutes, p.minutes + ' min']); if (p.km) out.push(['km', p.km, kgTxt(p.km) + ' km']); if (p.kcal) out.push(['kcal', p.kcal, p.kcal + ' kcal']); if (p.hr) out.push(['hr', p.hr, 'puls ' + p.hr]); return out; };
function activity() {
  // Står appen åben over midnat, følger de forvalgte datoer med.
  if (actDay !== L.today()) { if (calSel === actDay) { calSel = L.today(); calMonth = calSel.slice(0, 7); } actDay = L.today(); noteDates = [actDay]; }
  if (actView === 'kal') return calendarView();
  const list = data.activities.filter(a => !a.deleted).sort((a, b) => (b.date + (b.createdAt || '')).localeCompare(a.date + (a.createdAt || '')));
  const cur = editAct ? data.activities.find(a => a.id === editAct) : null;
  const type = cur ? cur.type : actType;
  const mon = new Date(L.today() + 'T00:00:00'); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
  const ws = mon.toLocaleDateString('sv-SE');
  const wk = list.filter(a => a.date >= ws);
  const sum = (k) => wk.reduce((n, a) => n + (+a[k] || 0), 0);
  app.innerHTML = `<section class="pad"><h1 class="display">Aktivitet</h1>${actSeg()}
    ${cur ? '' : `<form id="nf" class="form nform">
      <label class="notebox">Hvad lavede du?<textarea id="ntext" rows="4" placeholder="Fx Fodbold 60 min og løb 5,2 km. Tunge ben."></textarea></label>
      <div id="nhints" class="hints" aria-live="polite"></div>
      <div class="dline"><span class="dl">Dato</span><div id="ndates" class="dpills">${noteDatesHtml()}</div></div>
      <div class="dquick"><button type="button" class="chip" data-act="nDate" data-v="today">I dag</button><button type="button" class="chip" data-act="nDate" data-v="yday">I går</button><label class="chip">Vælg dato<input type="date" id="npick" class="npick"></label></div>
      <button class="btn primary wide">Gem note</button>
    </form>`}
    <div class="stats"><div><small>Denne uge</small><b>${wk.length}</b></div><div><small>Km</small><b>${kgTxt(Math.round(sum('km') * 10) / 10)}</b></div><div><small>Minutter</small><b>${sum('minutes')}</b></div><div><small>Kalorier</small><b>${sum('kcal') || '–'}</b></div></div>
    ${cur ? '' : '<details class="gd"><summary><span class="pz-main"><b>Tilføj tal (valgfrit)</b><span>Km, minutter, kalorier og puls i felter</span></span><span class="pz-open">' + icon('chevd') + '</span></summary><div class="pz-body">'}
    <form id="actf" class="form">
      <div class="atype">${['Løb', 'Gåtur', 'Fodboldtræning', 'Cykling', 'Svømning'].map(t => `<button type="button" class="${type === t ? 'on' : ''}" data-act="actType" data-t="${t}">${t}</button>`).join('')}</div>
      <label>Aktivitet<input id="acttype" name="type" list="acttypes" required value="${esc(type)}"></label>
      <datalist id="acttypes">${ACT_TYPES.map(t => `<option value="${t}">`).join('')}</datalist>
      <div class="row"><label>Km<input name="km" inputmode="decimal" value="${cur?.km ?? ''}" placeholder="5,2"></label><label>Minutter<input name="minutes" inputmode="numeric" value="${cur?.minutes ?? ''}" placeholder="30"></label></div>
      <div class="row"><label>Kalorier (kcal)<input name="kcal" inputmode="numeric" value="${cur?.kcal ?? ''}" placeholder="350"></label><label>Gns. puls<input name="hr" inputmode="numeric" value="${cur?.hr ?? ''}" placeholder="150"></label></div>
      <label>Dato<input name="date" type="date" value="${cur?.date || L.today()}"></label>
      <label>Note<textarea name="note" rows="2" placeholder="Fx tunge ben, god tur, bakket rute">${esc(cur?.note || '')}</textarea></label>
      <button class="btn primary wide">${cur ? 'Gem ændringer' : 'Gem aktivitet'}</button>
      ${cur ? '<button type="button" class="btn wide" data-act="cancelact">Annuller</button>' : ''}
    </form>
    ${cur ? '' : '</div></details>'}
    <h2 class="h2">Logget</h2>
    <ul class="list al">${list.map(a => `<li><button class="al-row" data-act="editact" data-id="${a.id}"><span><b>${esc(a.type)}</b> <span class="muted">${fmtDate(a.date)}</span>
      <small>${[a.km ? `${kgTxt(a.km)} km` : '', a.minutes ? `${a.minutes} min` : '', paceOf(a), a.kcal ? `${a.kcal} kcal` : '', a.hr ? `puls ${a.hr}` : ''].filter(Boolean).join(' · ')}</small>${a.note ? `<small>${esc(a.note)}</small>` : ''}</span></button>
      <button class="x" data-act="delact" data-id="${a.id}" aria-label="Slet ${esc(a.type)}">×</button></li>`).join('') || '<li class="muted">Ingen aktiviteter endnu.</li>'}</ul>
  </section>`;
  const nf = $('#nf');
  if (nf) {
    const ta = $('#ntext'), off = new Set();
    const paint = () => { $('#nhints').innerHTML = hintOf(ta.value).map(([k, v, t]) => `<button type="button" class="hint ${off.has(k) ? 'off' : ''}" data-k="${k}" aria-pressed="${!off.has(k)}">${esc(t)}</button>`).join(''); };
    ta.addEventListener('input', paint);
    $('#nhints').addEventListener('click', (e) => { const b = e.target.closest('.hint'); if (!b) return; off.has(b.dataset.k) ? off.delete(b.dataset.k) : off.add(b.dataset.k); paint(); });
    $('#npick').addEventListener('change', (e) => { if (e.target.value && !noteDates.includes(e.target.value)) noteDates.push(e.target.value); e.target.value = ''; refreshNoteDates(); });
    nf.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const text = ta.value.trim();
      if (!text) return toast('Skriv, hvad du lavede', true);
      if (!noteDates.length) return toast('Vælg mindst én dato', true);
      const p = L.parseActivity(text), keep = (k, v) => (off.has(k) ? null : v ?? null);
      noteDates.forEach(d => upsert('activities', { id: L.uid(), createdAt: L.now(), date: d, type: off.has('type') ? 'Andet' : p.type, minutes: keep('minutes', p.minutes), km: keep('km', p.km), kcal: keep('kcal', p.kcal), hr: keep('hr', p.hr), note: text }));
      const last = noteDates.slice().sort().pop(); calSel = last; calMonth = last.slice(0, 7); actView = 'kal';
      toast(noteDates.length > 1 ? `Gemt på ${noteDates.length} dage` : 'Note gemt'); noteDates = [L.today()]; render();
    });
  }
  $('#actf').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    const n = (v) => { const x = parseFloat(String(v).replace(',', '.')); return x > 0 ? x : null; };
    if (!f.type.trim() || !f.date) return toast('Vælg type og dato', true);
    const item = { id: cur?.id || L.uid(), createdAt: cur?.createdAt || L.now(), date: f.date, type: f.type.trim(), minutes: n(f.minutes), km: n(f.km), kcal: n(f.kcal), hr: n(f.hr), note: f.note.trim() };
    upsert('activities', item);
    editAct = null; toast(cur ? 'Ændringer gemt' : 'Aktivitet gemt'); render();
  });
}
acts.delact = ({ id }) => { const a = data.activities.find(x => x.id === id); if (confirm(`Slet ${a.type}?`)) { a.deleted = true; upsert('activities', a); editAct = null; render(); } };

// ---------------- Program-editor ----------------
const saveProgram = (libOnly = false) => { if (!libOnly) { touch(data.program); syncActive(); } save(); autoSync(); };
// Rettes et pas, mens det er i gang, følger det igangværende pas med. Øvelser med loggede sæt eller note forsvinder aldrig.
function syncActive() {
  const s = active(), p = s && passById(s.passId); if (!p) return false;
  const sig = () => s.entries.map(e => e.exerciseId + '|' + e.name).join('\n'), before = sig();
  const cur = s.entries[s.cursor || 0]?.exerciseId, old = new Map(s.entries.map(e => [e.exerciseId, e]));
  const list = p.exercises.map(x => { const e = old.get(x.id); old.delete(x.id); if (e && !e.swappedFrom) e.name = x.name; return e || L.newEntry(data, x); });
  s.entries = [...list, ...[...old.values()].filter(e => e.sets.length || e.note)];
  if (sig() === before) return false;
  s.cursor = Math.max(0, s.entries.findIndex(e => e.exerciseId === cur)); touch(s); return true;
}
function programView(passId, exId) {
  if (passId === 'pauser') { libCat = 'mobilitet'; return redirect('#/bibliotek'); }
  ensureLib();
  if (passId && exId) return exerciseEditor(passId, exId);
  if (passId) return passEditor(passId);
  if (!data.program.passes.length) return onboarding();
  const ps = data.program.passes;
  app.innerHTML = `<section class="pad"><h1 class="display">Program</h1>
    <p class="muted">Byg dine pas af øvelser fra biblioteket. Alt gemmes og synkes automatisk.</p>
    <a class="mi libcta" href="#/bibliotek"><span class="mi-ic">${icon('video')}</span><span class="mi-main"><b>Øvelser</b><small>${L.libItems(data).length} efter muskelgruppe, med link og teknik</small></span><span class="mi-go">${icon('chev')}</span></a>
    <a class="mi libcta" href="#/opvarmninger"><span class="mi-ic">${icon('move')}</span><span class="mi-main"><b>Opvarmning</b><small>Én liste til hver træningsdag</small></span><span class="mi-go">${icon('chev')}</span></a>
    <div class="passes">${ps.map((p, i) => `<div class="pass-row"><a class="pass" href="#/program/${p.id}"><span class="letter">${L.isMobPass(p) ? icon('move') : esc(p.id)}</span>
      <span><b>${esc(p.name)}</b><small>${L.isMobPass(p) ? 'Mobilitet, ' : ''}${p.exercises.length} øvelser</small></span></a>
      <span class="ctl"><button data-act="mvpass" data-i="${i}" data-d="-1" aria-label="Flyt pas op">↑</button><button data-act="mvpass" data-i="${i}" data-d="1" aria-label="Flyt pas ned">↓</button></span></div>`).join('')}</div>
    <button class="btn wide" data-act="addpass">${icon('plus')} Nyt træningspas</button>
    <button class="btn wide" data-act="addpass" data-type="mobilitet">${icon('plus')} Nyt mobilitetsprogram</button>
    <a class="btn wide" href="#/indstillinger">Uge, blok og synk</a></section>`;
}
acts.mvpass = ({ i, d }) => { const ps = data.program.passes, a = +i, b = a + +d; if (b < 0 || b >= ps.length) return; [ps[a], ps[b]] = [ps[b], ps[a]]; saveProgram(); render(); };
acts.copypass = ({ p }) => {
  const src = passById(p), id = freeLetter();
  if (!id) return toast('Ikke flere pasbogstaver', true);
  const copy = structuredClone(src), map = {};
  copy.id = id; copy.name = `${src.name} (kopi)`;
  copy.exercises.forEach(e => { const n = `${id}-${L.uid()}`; map[e.id] = n; e.id = n; delete e.replaced; });
  copy.exercises.forEach(e => { if (e.ssWith) e.ssWith = map[e.ssWith]; });
  data.program.passes.push(copy); saveProgram(); toast('Pas kopieret'); go(`#/program/${id}`);
};
// ---------------- Øvelsesbibliotek ----------------
// Én post pr. øvelse. Rettes den her, slår det igennem i alle pas, der bruger den.
// Biblioteket fyldes først op, når appen har hentet det nyeste. Ellers bygges det på en gammel lokal kopi af programmet.
let libCat = 'alle', libQ = '', addedNow = new Set();
const ensureLib = () => { if (libReady() && L.ensureLibrary(data)) save(); };
const libById = (id) => (data.library || []).find(x => x.id === id && !x.deleted);
const thumb = (x) => { const id = ytId(x.video); return `<span class="th">${icon(x.kind === 'skulder' ? 'shield' : L.isMob(x) ? 'move' : 'list')}${id ? `<img src="https://i.ytimg.com/vi/${id}/mqdefault.jpg" alt="" loading="lazy" onload="if(this.naturalWidth<200)this.remove()" onerror="this.remove()">` : ''}</span>`; };
const doseOf = (x) => (L.isMob(x) ? x.dose : x.std) || '';
const usedIn = (x) => [...new Set(L.libUses(data, x.name).map(u => u.pass.id))];
const sortedLib = () => L.libItems(data).sort((a, b) => a.name.localeCompare(b.name, 'da'));
const catSeg = () => `<div class="cats" role="group" aria-label="Kategori">${[['alle', 'Alle'], ...Object.entries(L.CATS)].map(([k, t]) => `<button type="button" class="${libCat === k ? 'on' : ''}" data-act="libCat" data-k="${k}" aria-pressed="${libCat === k}">${t}</button>`).join('')}</div>`;
// Søgning går på tværs af kategorier og filtrerer på stedet, så tastaturet bliver oppe. Tomme grupper vises kun, når du kigger i deres kategori.
function filterLib() {
  const q = L.normName(libQ); let n = 0;
  app.querySelectorAll('[data-sec]').forEach(s => {
    const inCat = !!q || libCat === 'alle' || s.dataset.sec === libCat; let m = 0;
    s.querySelectorAll('[data-lib]').forEach(r => { r.hidden = !(inCat && q.split(' ').every(w => r.dataset.lib.includes(w))); if (!r.hidden) m++; });
    s.hidden = !inCat || (!m && (!!q || libCat === 'alle')); n += m;
    s.classList.toggle('one', libCat !== 'alle' && !q);
  });
  app.querySelectorAll('[data-newgrp]').forEach(b => { b.hidden = libCat === 'alle' || !!q; });
  const e = $('#libempty'); if (e) e.hidden = n > 0 || (!q && libCat !== 'alle');
}
const bindLibSearch = () => { const q = $('#libq'); if (q) q.addEventListener('input', () => { libQ = q.value; filterLib(); }); filterLib(); app.querySelector('.cats .on')?.scrollIntoView({ inline: 'center', block: 'nearest' }); };
acts.libCat = ({ k }, el) => { libCat = k; app.querySelectorAll('.cats button').forEach(b => { b.classList.toggle('on', b.dataset.k === k); b.setAttribute('aria-pressed', b.dataset.k === k); }); el.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); filterLib(); };
const libAttrs = (x) => `data-lib="${esc(L.normName(`${x.name} ${L.groupOf(data, x)?.name || ''}`))}"`;
// Øvelser samlet under kategori og muskelgruppe. Bruges af både biblioteket og vælgeren i et pas.
function grouped(rowFn, tools) {
  const items = sortedLib(), sec = (cat, g, xs) => `<section class="grp" data-sec="${cat}"><header><h3><span class="gcat">${L.CATS[cat] || ''} </span>${esc(g ? g.name : 'Uden gruppe')}<small>${xs.length}</small></h3>${g && tools ? `<button type="button" class="gb" data-act="grpEdit" data-g="${esc(g.id)}" aria-label="Omdøb eller slet ${esc(g.name)}">${icon('dots')}</button>` : ''}${g ? `<button type="button" class="gb add" data-act="${tools ? 'grpNew' : 'pickNew'}" data-g="${esc(g.id)}" aria-label="Ny øvelse i ${esc(g.name)}">${icon('plus')}</button>` : ''}</header>${xs.length ? `<div class="libl">${xs.map(rowFn).join('')}</div>` : '<p class="muted small">Ingen øvelser endnu. Tryk + for at lave en.</p>'}</section>`;
  return Object.keys(L.CATS).map(cat => L.catGroups(data, cat).map(g => sec(cat, g, items.filter(x => x.grp === g.id))).join('')
    + ((xs) => (xs.length ? sec(cat, null, xs) : ''))(items.filter(x => !L.groupOf(data, x) && L.catOf(data, x) === cat))
    + (tools ? `<div data-sec="${cat}"><button type="button" class="btn wide" data-newgrp data-act="grpAdd" data-cat="${cat}">${icon('plus')} Ny gruppe i ${L.CATS[cat]}</button></div>` : '')).join('')
    + ((xs) => (xs.length ? sec('andet', null, xs) : ''))(items.filter(x => L.catOf(data, x) === 'andet'));
}
acts.grpNew = ({ g }) => go('#/bibliotek/ny/' + g);
acts.grpAdd = ({ cat }) => { const n = prompt(`Ny gruppe i ${L.CATS[cat]}, fx en muskelgruppe`); if (!n?.trim()) return; L.addGroup(data, cat, n); save(); toast('Gruppe tilføjet'); render(); };
acts.grpEdit = ({ g }) => {
  const x = data.groups.find(y => y.id === g), n = prompt('Nyt navn. Slet teksten for at slette gruppen', x.name);
  if (n == null || n.trim() === x.name) return;
  if (!n.trim()) {
    const used = L.libItems(data).filter(i => i.grp === g).length;
    if (used) return toast(`Der ligger ${used === 1 ? '1 øvelse' : used + ' øvelser'} i gruppen. Flyt først`, true);
    x.deleted = true;
  } else { if (L.catGroups(data, x.cat).some(y => y !== x && L.normName(y.name) === L.normName(n))) return toast('Gruppen findes allerede', true); x.name = n.trim(); }
  touch(x); save(); toast(x.deleted ? 'Gruppe slettet' : 'Gruppe omdøbt'); render();
};
const grpOpts = (cur) => Object.entries(L.CATS).map(([c, t]) => `<optgroup label="${t}">${L.catGroups(data, c).map(g => `<option value="${esc(g.id)}" ${g.id === cur ? 'selected' : ''}>${t}: ${esc(g.name)}</option>`).join('')}<option value="ny:${c}">+ Ny gruppe i ${t}…</option></optgroup>`).join('');
// "+ Ny gruppe" i en menu: spørg om navn, og vælg den nye gruppe med det samme.
const bindGrp = (sel, onCh = () => {}) => { let last = sel.value; sel.addEventListener('change', () => {
  if (sel.value.startsWith('ny:')) { const c = sel.value.slice(3), n = prompt(`Ny gruppe i ${L.CATS[c]}, fx en muskelgruppe`), g = n?.trim() ? L.addGroup(data, c, n) : null; if (g) { save(); last = g.id; } sel.innerHTML = '<option value="">Vælg gruppe</option>' + grpOpts(last); sel.value = last; }
  last = sel.value; onCh(); }); };

function library(id, kind) {
  ensureLib();
  if (id === 'ny') return libEditor(null, kind);
  const defG = libCat === 'alle' ? '' : L.catGroups(data, libCat)[0]?.id || '';
  if (id) { const x = libById(id); return x ? libEditor(x) : go('#/bibliotek'); }
  const items = sortedLib(), noVid = items.filter(x => !x.video).length;
  app.innerHTML = `<section class="pad"><a class="crumb" href="#/program">Program</a><h1 class="display">Øvelser</h1>
    <p class="muted">Sæt link og teknik op én gang her. Ret en øvelse, og alle pas, der bruger den, følger med.</p>
    <a class="btn primary wide" href="#/bibliotek/ny">${icon('plus')} Ny øvelse</a>
    <input id="libq" class="search" type="search" placeholder="Søg i ${items.length} øvelser" aria-label="Søg øvelse" autocomplete="off" value="${esc(libQ)}">
    ${catSeg()}
    ${grouped(x => { const u = usedIn(x); return `<a class="lib" ${libAttrs(x)} href="#/bibliotek/${esc(x.id)}">${thumb(x)}<span class="lib-m"><b>${esc(x.name)}</b><small>${esc(doseOf(x))}${u.length ? `, pas ${u.join(', ')}` : ''}</small>${x.dead ? '<small class="bad">Videoen findes ikke længere</small>' : !x.video ? '<small class="warn">Mangler link</small>' : ''}</span>${icon('chev')}</a>`; }, true)}
    <p id="libempty" class="muted" hidden>Ingen øvelser matcher.</p>
    <details class="edsec"><summary>Tilføj flere på én gang</summary>
      <form id="bulk" class="form"><label>Én øvelse pr. linje <small>navn | link | dosis</small><textarea name="t" rows="5" placeholder="Pigeon stretch | https://youtu.be/… | 2×45 sek/side"></textarea></label>
      <label>Læg dem i<select name="grp" required><option value="">Vælg gruppe</option>${grpOpts(defG)}</select></label>
      <button class="btn primary wide">Tilføj</button></form></details>
    <button class="btn wide" data-act="checkLinks">Tjek at alle videoer virker</button>
    ${noVid ? `<p class="muted small">${noVid} øvelser mangler link.</p>` : ''}</section>`;
  bindLibSearch();
  bindGrp($('#bulk').grp);
  $('#bulk').addEventListener('submit', (ev) => {
    ev.preventDefault(); const f = Object.fromEntries(new FormData(ev.target)), g = data.groups.find(x => x.id === f.grp); if (!g) return toast('Vælg en gruppe', true); let n = 0; const skip = [];
    for (const r of L.parseBulk(f.t)) { if (!r.name || L.libFind(data, r.name)) { skip.push(r.name || r.video); continue; } data.library.push(L.libNew(data, { ...r, std: r.dose || undefined, kind: L.kindOf(g), grp: g.id })); n++; }
    if (!n) return toast(skip.length ? 'Findes allerede eller mangler navn' : 'Skriv mindst én linje', true);
    save(); autoSync(); document.activeElement?.blur(); toast(`${n} tilføjet${skip.length ? `, ${skip.length} sprunget over (findes eller mangler navn)` : ''}`); render();
  });
}
// YouTubes åbne titelopslag: 200 = videoen findes, 404/400 = væk. Bruges til navneforslag og linktjek.
async function ytInfo(url) {
  try { const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + ytId(url))); return r.ok ? { ok: true, title: (await r.json()).title } : { ok: ![400, 404].includes(r.status) }; } catch { return null; }
}
acts.checkLinks = async (_, el) => {
  const xs = sortedLib().filter(x => ytId(x.video)); let n = 0, dead = 0, unknown = 0, changed = false; el.disabled = true;
  for (let i = 0; i < xs.length; i += 6) await Promise.all(xs.slice(i, i + 6).map(async x => {
    const r = await ytInfo(x.video); el.textContent = `Tjekker ${++n} af ${xs.length}`;
    if (!r) { unknown++; return; }
    if (!r.ok) dead++;
    if (!!x.dead !== !r.ok) { if (r.ok) delete x.dead; else x.dead = true; touch(x); changed = true; }
  }));
  if (changed) save();
  toast(unknown ? `${unknown} kunne ikke tjekkes. Er du online?` : dead ? `${dead} videoer findes ikke længere` : 'Alle videoer virker', !!(unknown || dead));
  if (location.hash === '#/bibliotek') render();
};

function libEditor(x, kind) {
  const isNew = !x, back = sessionStorage.getItem('lib.to'), to = isNew && back ? JSON.parse(back) : null;
  const g0 = (data.groups || []).find(g => g.id === kind && !g.deleted) || (L.CATS[kind] ? L.catGroups(data, kind)[0] : null);
  const z = x || { name: '', kind: g0 ? L.kindOf(g0) : 'styrke', grp: g0?.id, std: '3 × 8-10', hyp: '3 × 10-12', deload: '2 × 8 @ RPE 6', dose: '2×8/side' };
  const uses = x ? L.libUses(data, x.name) : [];
  app.innerHTML = `<section class="pad"><a class="crumb" href="${to ? to.back : '#/bibliotek'}">${to ? 'Tilbage' : 'Øvelser'}</a>
    <h1 class="display small">${isNew ? 'Ny øvelse' : esc(x.name)}</h1>
    <form id="lf" class="form">
      <label>YouTube-link<input name="video" type="url" inputmode="url" autocomplete="off" value="${esc(z.video)}" placeholder="Indsæt linket fra YouTube"></label>
      <div id="lvid" class="lvid" role="status"></div>
      <label>Navn<input name="name" value="${esc(z.name)}" required autocomplete="off"></label>
      <label>Gruppe <small>kategori og muskelgruppe</small><select name="grp" required><option value="">Vælg gruppe</option>${grpOpts(z.grp)}</select></label>
      <div class="form" data-for="mob"><label>Standarddosis <small>fx 2×8/side eller 2×30 sek</small><input name="dose" value="${esc(z.dose || '2×8/side')}"></label></div>
      <div class="form" data-for="st"><label>Standard sæt × reps<input name="std" value="${esc(z.std || '3 × 8-10')}"></label></div>
      <label>Pause efter sæt<select name="restSec">${restOpts(z.restSec ?? (L.isMob(z) ? 0 : 90))}</select></label>
      <label>Sådan gør du <small>én pointe pr. linje</small><textarea name="steps" rows="4">${esc(z.steps)}</textarea></label>
      <details class="edsec"><summary>Mere: blokke, fokus, formål og kilde</summary>
        <div class="form" data-for="st"><label>Hypertrofi-blok<input name="hyp" value="${esc(z.hyp || '3 × 10-12')}"></label><label>Deload<input name="deload" value="${esc(z.deload || '2 × 8 @ RPE 6')}"></label>
        <label>Fokus<textarea name="focus" rows="2">${esc(z.focus)}</textarea></label><label>Hvorfor netop denne øvelse<textarea name="whyEx" rows="3">${esc(z.whyEx)}</textarea></label></div>
        <label>Formål<textarea name="why" rows="3">${esc(z.why)}</textarea></label><label>Kilde<input name="src" value="${esc(z.src)}"></label></details>
      <button class="btn primary wide">${to ? `Gem og læg i ${to.wu ? 'opvarmning til ' : ''}${esc(passById(to.pass)?.name || 'passet')}` : 'Gem øvelse'}</button>
    </form>
    ${x ? `<h2 class="h2">Bruges i</h2>${uses.length ? `<div class="uses">${uses.map(u => `<a href="#/program/${u.pass.id}${u.ex ? '/' + u.ex.id : ''}"><b>${esc(u.pass.name)}</b><small>${u.as === 'pause' ? `Mellem sæt på ${esc(u.ex.name)}` : u.as === 'opvarmning' ? 'Opvarmning' : esc(u.ex.variants?.std?.text)}</small></a>`).join('')}</div>` : '<p class="muted">Ikke i noget pas endnu.</p>'}
    <div class="moverow"><select id="addto" aria-label="Læg i pas"><option value="">Læg i pas…</option>${data.program.passes.map(q => `<option value="${q.id}">${esc(q.name)}</option>`).join('')}</select><button class="btn" data-act="libAddTo" data-id="${esc(x.id)}">Læg i</button></div>
    <button class="btn danger wide" data-act="libDel" data-id="${esc(x.id)}">Slet øvelsen</button>` : ''}</section>`;
  const f = $('#lf'), box = $('#lvid'); let auto = !z.name, seq = 0, dead = !!z.dead;
  const kindNow = () => { const g = data.groups.find(y => y.id === f.grp.value); return g ? L.kindOf(g) : z.kind; };
  const kindUi = () => { const mob = kindNow() !== 'styrke'; f.querySelectorAll('[data-for]').forEach(d => { d.hidden = (d.dataset.for === 'mob') !== mob; }); };
  bindGrp(f.grp, () => { kindUi(); if (isNew) f.restSec.value = kindNow() === 'styrke' ? 90 : 0; }); kindUi();
  f.name.addEventListener('input', () => { auto = false; });
  const vid = async () => {
    const u = f.video.value.trim(), id = ytId(u), me = ++seq;
    if (!u) { box.innerHTML = ''; dead = false; return; }
    if (!id) { box.innerHTML = '<small>Ikke et YouTube-link. Det gemmes og åbnes i browseren.</small>'; dead = false; return; }
    box.innerHTML = `${thumb({ video: u, kind: kindNow() })}<small>Henter titel…</small>`;
    const r = await ytInfo(u); if (me !== seq || !box.isConnected) return;
    dead = !!r && !r.ok;
    box.querySelector('small').textContent = !r ? 'Kunne ikke hente titlen (offline?). Linket kan stadig gemmes.' : dead ? 'Videoen findes ikke på YouTube. Tjek linket.' : r.title || 'Videoen virker';
    box.querySelector('small').className = dead ? 'bad' : '';
    if (r?.title && auto) f.name.value = r.title.replace(/^how to:?\s*/i, '').split(/\s[|–-]\s/)[0].slice(0, 60);
  };
  f.video.addEventListener('input', () => { clearTimeout(vid.t); vid.t = setTimeout(vid, 350); }); if (z.video) vid();
  f.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const v = Object.fromEntries([...new FormData(f)].map(([k, t]) => [k, t.trim()])); v.restSec = +v.restSec || 0;
    if (!v.name) return toast('Skriv et navn', true);
    if (!v.grp || v.grp.startsWith('ny:')) return toast('Vælg en gruppe', true);
    v.kind = kindNow();
    const same = L.libFind(data, v.name);
    if (same && same !== x) return toast(`${same.name} findes allerede i biblioteket`, true);
    if (v.kind === 'styrke') { delete v.dose; if (!/\d/.test(v.std)) return toast('Skriv sæt × reps, fx 3 × 8-10', true); } else { delete v.std; delete v.hyp; delete v.deload; }
    let it = x;
    if (isNew) { it = L.libNew(data, v); if (dead) it.dead = true; data.library.push(it); }
    else { if (dead) it.dead = true; else delete it.dead; if (L.libUpdate(data, it, v)) touch(data.program); }
    if (to) { sessionStorage.removeItem('lib.to'); addTo(to.pass, it, to.wu); }
    saveProgram(!to && !uses.length); toast(to ? 'Gemt og lagt i passet' : uses.length ? `Gemt i ${uses.length} ${uses.length === 1 ? 'sted' : 'steder'}` : 'Øvelse gemt'); go(to ? to.back : '#/bibliotek');
  });
}
function addTo(passId, it, wu) {
  const p = passById(passId); if (!p) return;
  if (wu) (p.warmup ||= []).push({ step: it.name, dose: doseOf(it) }); else p.exercises.push(L.exFromLib(it, p.id));
}
acts.libAddTo = ({ id }) => { const q = passById($('#addto').value), it = libById(id); if (!q) return toast('Vælg et pas først', true); addTo(q.id, it); saveProgram(); toast(`Lagt i ${q.name}`); render(); };
acts.libDel = ({ id }) => {
  const it = libById(id), u = L.libUses(data, it.name);
  if (!confirm(`Slet ${it.name}?${u.length ? `\n\nDen fjernes også fra ${u.length} ${u.length === 1 ? 'sted' : 'steder'}: ${[...new Set(u.map(x => x.pass.name))].join(', ')}.` : ''}\n\nDin historik bevares.`)) return;
  u.forEach(x => { if (x.as === 'opvarmning') x.pass.warmup = x.pass.warmup.filter(w => w !== x.o); else if (x.as === 'pause') x.ex.pause = null; else dropEx(x.pass, x.ex); });
  it.deleted = true; touch(it); saveProgram(!u.length); toast('Øvelse slettet'); go('#/bibliotek');
};
// Fjern en øvelse fra et pas (superset-koblinger ryddes, historik og bibliotek bevares).
function dropEx(p, ex) { p.exercises = p.exercises.filter(x => x !== ex); p.exercises.forEach(x => { if (x.ssWith === ex.id) delete x.ssWith; }); }

// Vælger: tryk øvelser ind og ud af et pas uden at forlade skuffen.
let pickWu = false;
const inPass = (p, x) => (pickWu ? (p.warmup || []).some(w => L.normName(w.step) === L.normName(x.name)) : p.exercises.some(e => L.normName(e.name) === L.normName(x.name)));
const pickRow = (p, x) => { const on = inPass(p, x); return `<button type="button" class="lib ${on ? 'on' : ''}" ${libAttrs(x)} data-act="pick" data-p="${p.id}" data-id="${esc(x.id)}" aria-pressed="${on}">${thumb(x)}<span class="lib-m"><b>${esc(x.name)}</b><small>${esc(doseOf(x))}</small></span><span class="tg">${icon(on ? 'check' : 'plus')}</span></button>`; };
acts.openPick = ({ p, wu }) => {
  const q = passById(p), d = $('#pick'); pickWu = !!wu; addedNow = new Set(); libQ = ''; libCat = wu ? 'opvarmning' : L.isMobPass(q) ? 'mobilitet' : /push.*pull/i.test(q.name) ? 'alle' : /push/i.test(q.name) ? 'push' : /pull/i.test(q.name) ? 'pull' : /leg|ben/i.test(q.name) ? 'ben' : 'alle';
  d.innerHTML = `<div class="sheet-in"><div class="pick-h"><h2>${wu ? 'Opvarmning til' : 'Øvelser i'} ${esc(q.name)}</h2><button type="button" class="btn small primary" data-act="closeSheets">Færdig</button></div>
    <input id="libq" class="search" type="search" placeholder="Søg øvelse" aria-label="Søg øvelse" autocomplete="off">${catSeg()}
    <div class="gscroll">${grouped(x => pickRow(q, x))}<p id="libempty" class="muted" hidden>Ingen øvelser matcher.</p></div>
    <button type="button" class="btn wide" data-act="pickNew" data-p="${p}">${icon('plus')} Opret ny øvelse</button></div>`;
  d.dataset.p = p; d.showModal(); bindLibSearch(); document.activeElement?.blur();
  d.addEventListener('close', () => { if (/^#\/(program\/|opvarmninger)/.test(location.hash)) render(); }, { once: true });
};
acts.pick = ({ p, id }, el) => {
  const q = passById(p), it = libById(id), n = L.normName(it.name);
  if (inPass(q, it)) {
    if (!addedNow.has(id) && !pickWu && !confirm(`Fjern ${it.name} fra ${q.name}? Sæt, reps og pause for øvelsen i dette pas forsvinder. Historikken bevares.`)) return;
    if (pickWu) q.warmup = q.warmup.filter(w => L.normName(w.step) !== n); else q.exercises.filter(e => L.normName(e.name) === n).forEach(e => dropEx(q, e));
  } else { addTo(p, it, pickWu); addedNow.add(id); }
  saveProgram(); el.outerHTML = pickRow(q, it);
};
acts.pickNew = ({ g }) => { const p = $('#pick').dataset.p; sessionStorage.setItem('lib.to', JSON.stringify({ pass: p, wu: pickWu, back: location.hash })); const k = g || (libCat === 'alle' ? 'push' : libCat); acts.closeSheets(); go('#/bibliotek/ny/' + k); };

// Pas-siden: se hele passet, start det, og ret alt.
function passEditor(passId) {
  const p = passById(passId); if (!p) return redirect('#/program');
  ensureLib();
  const a = active(), b = block(), mobP = L.isMobPass(p), item = (n) => L.libFind(data, n) || { kind: 'mobilitet' };
  const ctl = (act, i) => `<span class="ctl"><button data-act="${act}" data-p="${p.id}" data-i="${i}" data-d="-1" aria-label="Flyt op">↑</button><button data-act="${act}" data-p="${p.id}" data-i="${i}" data-d="1" aria-label="Flyt ned">↓</button><button class="rm" data-act="${act}Rm" data-p="${p.id}" data-i="${i}" aria-label="Fjern fra passet">${icon('x')}</button></span>`;
  app.innerHTML = `<section class="pad"><a class="crumb" href="#/program">Program</a>
    <h1 class="display">${esc(p.name)}</h1>
    ${p.focus ? `<p class="lead">${esc(p.focus)}</p>` : ''}
    ${a ? `<a class="btn wide" href="#/pas">${a.passId === p.id ? 'Fortsæt passet' : `${esc(passById(a.passId)?.name || 'Et pas')} er i gang. Fortsæt det`}</a>`
        : p.exercises.length ? `<button class="btn wide" data-act="start" data-pass="${p.id}">Start passet nu</button>` : ''}
    <button class="btn primary wide" data-act="openPick" data-p="${p.id}">${icon('plus')} Vælg øvelser</button>
    ${p.exercises.length ? `<p class="muted">Tryk på en øvelse for at rette sæt, pause og superset.</p>
    <ol class="list edit">${p.exercises.map((e, i) => `<li><a href="#/program/${p.id}/${e.id}"><b>${esc(e.name)}</b>
      <span>${esc((e.variants[b] || e.variants.std).text)}</span>${e.ssWith ? `<span class="ssline">Superset med ${esc(exById(e.ssWith)?.name || '')}</span>` : ''}${e.pause ? `<span class="pzline ${e.pause.kind}">Mellem sæt: ${esc(e.pause.name)}</span>` : ''}${e.notes ? `<span class="muted">Note: ${esc(e.notes)}</span>` : ''}</a>${ctl('mv', i)}</li>`).join('')}</ol>` : '<p class="muted">Passet er tomt. Vælg øvelser fra biblioteket.</p>'}
    ${mobP ? '' : `<h2 class="h2">Opvarmning</h2>
    ${p.warmup?.length ? `<ol class="list edit">${p.warmup.map((w, i) => `<li><a href="${item(w.step).id ? '#/bibliotek/' + item(w.step).id : '#/program/' + p.id}"><b>${esc(w.step)}</b><span>${esc(w.dose)}</span></a>${ctl('wm', i)}</li>`).join('')}</ol>` : '<p class="muted">Ingen opvarmning.</p>'}
    <button class="btn wide" data-act="openPick" data-p="${p.id}" data-wu="1">${icon('plus')} Vælg opvarmning</button>`}
    <dialog class="sheet" id="pick"></dialog>
    <details class="cue"><summary>Navn, beskrivelse, kopi og sletning</summary>
    <form id="pf" class="form">
      <label>Navn<input name="name" value="${esc(p.name)}" required></label>
      <label>Beskrivelse<input name="focus" value="${esc(p.focus)}"></label>
      ${mobP ? '' : `<label>Opvarmning som tekst <small>én pr. linje: øvelse | dosis</small><textarea name="warmup" rows="5">${esc((p.warmup || []).map(w => `${w.step} | ${w.dose}`).join('\n'))}</textarea></label>`}
      <button class="btn primary wide">Gem pas</button>
    </form>
    <button class="btn wide" data-act="copypass" data-p="${p.id}">Kopiér hele passet</button>
    <button class="btn danger wide" data-act="delpass" data-p="${p.id}">Slet ${esc(p.name)}</button></details></section>`;
  $('#pf').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target)), p = passById(passId); if (!p) { toast('Passet findes ikke længere', true); return go('#/program'); }
    p.name = f.name.trim() || p.name; p.focus = f.focus.trim();
    if (f.warmup != null) p.warmup = f.warmup.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [step, dose = ''] = l.split('|').map(x => x.trim()); return { step, dose }; });
    saveProgram(); toast('Pas gemt'); render();
  });
}
// Et bogstav, der har været brugt i loggen, genbruges ikke: ellers arver et nyt pas det gamles historik.
const freeLetter = () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find(l => !passById(l) && !data.sessions.some(s => s.passId === l));
acts.addpass = ({ type }) => {
  const id = freeLetter(); if (!id) return toast('Ikke flere pasbogstaver', true);
  const p = { id, name: type ? 'Mobilitet' : 'Nyt pas', focus: '', weekday: 2, warmup: [], exercises: [], ...(type ? { type } : {}) };
  data.program.passes.push(p); saveProgram(); go(`#/program/${p.id}`); setTimeout(() => acts.openPick({ p: id }), 60);
};
acts.delpass = ({ p }) => {
  if (active()?.passId === p) return toast('Passet er i gang. Afslut det først', true);
  if (!confirm(`Slet ${passById(p).name} fra programmet? Dine logs fra passet bevares.`)) return;
  data.program.passes = data.program.passes.filter(x => x.id !== p); saveProgram(); go('#/program');
};
acts.mv = ({ p, i, d }) => {
  const ex = passById(p).exercises, a = +i, b = a + +d;
  if (b < 0 || b >= ex.length) return;
  [ex[a], ex[b]] = [ex[b], ex[a]]; saveProgram(); render();
};
acts.mvRm = ({ p, i }) => { const q = passById(p), e = q.exercises[+i]; if (!confirm(`Fjern ${e.name} fra ${q.name}? Den bliver i biblioteket, og historikken bevares.`)) return; dropEx(q, e); saveProgram(); render(); };
acts.wm = ({ p, i, d }) => { const w = passById(p).warmup, a = +i, b = a + +d; if (b < 0 || b >= w.length) return; [w[a], w[b]] = [w[b], w[a]]; saveProgram(); render(); };
acts.wmRm = ({ p, i }) => { passById(p).warmup.splice(+i, 1); saveProgram(); toast('Fjernet fra opvarmningen'); render(); };
acts.copyex = ({ p, e }) => {
  const pass = passById(p), src = pass.exercises.find(x => x.id === e), copy = structuredClone(src);
  copy.id = `${p}-${L.uid()}`; delete copy.ssWith; delete copy.replaced;
  pass.exercises.splice(pass.exercises.indexOf(src) + 1, 0, copy); saveProgram(); toast('Øvelse kopieret'); go(`#/program/${p}/${copy.id}`);
};
acts.moveex = ({ p, e }) => {
  const to = $('#moveto').value; if (!to || to === p) return;
  const from = passById(p), dest = passById(to), ex = from.exercises.find(x => x.id === e);
  from.exercises.forEach(x => { if (x.ssWith === ex.id) delete x.ssWith; }); delete ex.ssWith;
  from.exercises = from.exercises.filter(x => x !== ex); dest.exercises.push(ex);
  saveProgram(); toast(`Flyttet til ${dest.name}`); go(`#/program/${to}/${ex.id}`);
};
const restOpts = (cur) => [...new Set([0, 15, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300, +cur || 0])].sort((a, b) => a - b).map(v => `<option value="${v}" ${v === (+cur || 0) ? 'selected' : ''}>${v ? fmtRest(v) : 'Ingen'}</option>`).join('');
function exerciseEditor(passId, exId) {
  const p = passById(passId), e = p?.exercises.find(x => x.id === exId); if (!e) return redirect('#/program');
  ensureLib();
  const ssNow = e.ssWith || p.exercises.find(x => x.ssWith === e.id)?.id;
  const pz = e.pause || { name: '', dose: '' }, mob = L.isMob(e), it = L.libFind(data, e.name), mobs = sortedLib().filter(x => x.kind === 'mobilitet' || x.kind === 'skulder');
  app.innerHTML = `<section class="pad"><a class="crumb" href="#/program/${p.id}">${esc(p.name)}</a>
    <h1 class="display small">${esc(e.name)}</h1>
    ${it ? `<a class="lib" href="#/bibliotek/${esc(it.id)}">${thumb(it)}<span class="lib-m"><b>Ret navn, video og teknik</b><small>Gælder alle pas, der bruger øvelsen</small></span>${icon('chev')}</a>` : ''}
    <h2 class="h2">I dette pas</h2>
    <form id="ef" class="form">
      ${mob ? `<label>Dosis <small>fx 2×8/side eller 2×30 sek</small><input name="std" value="${esc(e.variants.std.text)}" required></label>` : `<label>Standard (sæt × reps)<input name="std" value="${esc(e.variants.std.text)}" required></label>
      <label>Hypertrofi-blok<input name="hyp" value="${esc(e.variants.hyp?.text)}"></label>
      <label>Deload<input name="deload" value="${esc(e.variants.deload?.text)}"></label>`}
      <label>Pause efter sæt <small>ingen = direkte videre (superset)</small><select name="restSec">${restOpts(e.restSec)}</select></label>
      <label>Superset med <small>springer til partneren efter hvert sæt</small><select name="ssWith"><option value="">Ingen</option>${p.exercises.filter(x => x.id !== e.id).map(x => `<option value="${esc(x.id)}" ${ssNow === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      ${mob ? '' : `<label>Mobilitet mellem sæt <small>fra dit bibliotek</small><select name="pzname" id="pzpick"><option value="">Ingen</option>${mobs.map(x => `<option value="${esc(x.name)}" ${L.normName(x.name) === L.normName(pz.name) ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label id="pzdl" ${pz.name ? '' : 'hidden'}>Dosis mellem sæt<input name="pzdose" value="${esc(pz.dose)}"></label>`}
      <label>Mine faste noter <small>vises hver gang, og Claude læser dem</small><textarea name="notes" rows="3" placeholder="Fx brug maskine 2, sæde i hul 4, skulder ok under 30 kg">${esc(e.notes)}</textarea></label>
      <details class="edsec"><summary>Begrundelser og gruppe</summary>
        <label>Hvorfor dette antal sæt × reps<textarea name="whyDose" rows="3">${esc(e.whyDose)}</textarea></label>
        <label>Hvorfor denne pause <small>vises i pausevælgeren</small><textarea name="restWhy" rows="2">${esc(e.restWhy)}</textarea></label>
        <label>Gruppe <small>første bogstav bliver koden, fx D1 og D2</small><input name="group" value="${esc(e.group)}"></label></details>
      <button class="btn primary wide">Gem</button>
    </form>
    <button class="btn wide" data-act="copyex" data-p="${p.id}" data-e="${e.id}">Kopiér øvelsen i passet</button>
    <div class="moverow"><select id="moveto"><option value="">Flyt til pas…</option>${data.program.passes.filter(q => q.id !== p.id).map(q => `<option value="${q.id}">${esc(q.id)}: ${esc(q.name)}</option>`).join('')}</select><button class="btn" data-act="moveex" data-p="${p.id}" data-e="${e.id}">Flyt</button></div>
    <button class="btn danger wide" data-act="delex" data-p="${p.id}" data-e="${e.id}">Fjern fra ${esc(p.name)}</button></section>`;
  $('#pzpick')?.addEventListener('change', (ev) => { const x = L.libFind(data, ev.target.value), f = $('#ef'); $('#pzdl').hidden = !x; f.pzdose.value = x ? (x.name === pz.name && pz.dose) || x.dose : ''; });
  $('#ef').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries([...new FormData(ev.target)].map(([k, v]) => [k, v.trim()]));
    if (!/\d/.test(f.std)) return toast('Skriv sæt × reps, fx 3 × 8-10', true);
    const p = passById(passId), e = p?.exercises.find(x => x.id === exId); if (!e) { toast('Øvelsen findes ikke længere i passet', true); return go('#/program'); }
    const ss = f.ssWith || undefined;
    if (ss !== ssNow) { clearLinks(p, ss ? [e.id, ss] : [e.id]); e.ssWith = ss; }
    Object.assign(e, { restSec: +f.restSec || 0, notes: f.notes, group: f.group, restWhy: f.restWhy, whyDose: f.whyDose });
    const v = (t) => ({ text: t });
    if (mob) { const d = L.normDose(f.std); e.variants = { std: v(d), hyp: v(d), deload: v(d) }; }
    else {
      e.variants = { std: v(f.std), hyp: v(f.hyp || f.std), deload: v(f.deload || f.std) };
      const x = f.pzname && L.libFind(data, f.pzname);
      e.pause = !x ? null : e.pause && L.normName(e.pause.name) === L.normName(x.name) ? { ...e.pause, dose: f.pzdose || x.dose } : L.pauseFromLib(x, f.pzdose);
    }
    saveProgram(); toast('Gemt'); go(`#/program/${p.id}`);
  });
}
acts.delex = ({ p, e }) => {
  const pass = passById(p), ex = pass.exercises.find(x => x.id === e);
  if (!confirm(`Fjern ${ex.name} fra ${pass.name}? Den bliver i biblioteket, og historikken bevares.`)) return;
  dropEx(pass, ex); saveProgram(); go(`#/program/${p}`);
};

// ---------------- Indstillinger ----------------
function settings() {
  const c = data.cycle;
  app.innerHTML = `<section class="pad"><h1 class="display">Indstillinger</h1>
    <h2 class="h2">Uge og blok</h2>
    <form id="cf" class="form">
      <label>Denne uge er uge<select name="week">${Array.from({ length: c.length }, (_, i) => `<option ${i + 1 === week() ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>
      <label>Blok<select name="block"><option value="std">Standard</option><option value="hyp" ${c.block === 'hyp' ? 'selected' : ''}>Hypertrofi-blok</option></select></label>
      <p class="muted">Ugen skifter selv hver mandag.</p>
      <button class="btn primary wide">Gem uge og blok</button>
    </form>
    <h2 class="h2">Synk med GitHub</h2>
    <form id="gf" class="form">
      <a class="btn wide" href="${TOKEN_URL}" target="_blank" rel="noopener">Opret token på GitHub</a>
      <ol class="tsteps"><li><b>Repository access:</b> Only select repositories → <b>traening-data</b></li><li><b>Permissions → Contents:</b> Read and write</li><li>Tryk <b>Generate token</b>, kopiér, og indsæt herunder</li></ol>
      <label>Token <small>gemmes kun på denne enhed</small><input name="token" type="password" autocomplete="off" value="${esc(cfg.token)}"></label>
      <label>Repo<input name="repo" value="${esc(cfg.owner)}/${esc(cfg.repo)}"></label>
      <button class="btn primary wide">Gem og synk</button>
    </form>
    ${syncBox()}
    <h2 class="h2">Strøm</h2>
    <button class="btn wide tgl ${cfg.wake !== false ? 'on' : ''}" data-act="toggleWake" aria-pressed="${cfg.wake !== false}"><span>Hold skærmen tændt under pas</span><b>${cfg.wake !== false ? 'Til' : 'Fra'}</b></button>
    <p class="muted">Til som standard, så pause-uret kan ses, mens telefonen ligger. Slå fra for at spare strøm.</p>
    <h2 class="h2">Lyd</h2>
    <button class="btn wide tgl ${cfg.sound !== false ? 'on' : ''}" data-act="toggleSound" aria-pressed="${cfg.sound !== false}"><span>Lyd når pausen slutter</span><b>${cfg.sound !== false ? 'Til' : 'Fra'}</b></button>
    <p class="muted">${isIOS && !navigator.audioSession ? 'Din iOS-version kan ikke blande lyden, så appen er lydløs.' : 'Bippet blandes med musik og lydbøger. Stopper din lydbog alligevel, så slå lyden fra her. På lydløs høres intet.'}</p>
    <h2 class="h2">Backup</h2>
    <div class="row"><button class="btn" data-act="export">Eksportér JSON</button>
    <label class="btn">Importér JSON<input type="file" id="imp" accept="application/json" hidden></label></div>
    <h2 class="h2">Om appen</h2><p class="muted">Træning, version ${APP_VERSION}. Data gemmes på denne enhed og i dit private GitHub-repo. Tokenet skal indsættes én gang pr. enhed.</p>
  </section>`;
  $('#cf').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    const cy = data.cycle; L.setWeek(data, +f.week); cy.block = f.block;
    touch(cy); save(); toast(`Uge ${f.week} gemt`); render();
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
    try { const d = JSON.parse(await file.text()); if (!Array.isArray(d?.sessions) || !Array.isArray(d?.program?.passes) || !d.cycle) return toast('Filen er ikke en backup fra træningsappen', true); replaceData(L.mergeData(data, d)); toast('Importeret og flettet'); render(); } catch { toast('Filen er ikke gyldig JSON', true); }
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

// Lokal udvikling (127.0.0.1/localhost): ingen service worker, så rettede filer vises ved genindlæsning.
const isLocal = ['127.0.0.1', 'localhost'].includes(location.hostname);
if ('serviceWorker' in navigator && !isLocal) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js');
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had || document.getElementById('upd')) return;
    const b = document.createElement('button'); b.id = 'upd'; b.className = 'upd'; b.textContent = 'Ny version klar. Tryk for at opdatere'; b.onclick = () => location.reload(); document.body.append(b);
  });
}
render();
// Hent Claudes ændringer ved opstart, men ikke midt i et pas (sparer net og strøm).
if (cfg.token) runSync().then(() => { if (!location.hash.startsWith('#/pas') && !busy()) render(); });
// iOS: vis trykfeedback (:active) og bed om varig lagring, så data ikke ryddes.
document.addEventListener('touchstart', () => {}, { passive: true });
navigator.storage?.persist?.().catch(() => {});
// Tryk på baggrunden lukker en bundskuffe.
app.addEventListener('click', (e) => { if (e.target.matches?.('dialog.sheet')) e.target.close(); });
