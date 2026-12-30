// Imire Rainfall — app screens and database.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification,
  updateProfile, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, setDoc, updateDoc,
  deleteDoc, onSnapshot, writeBatch, serverTimestamp, getDoc } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig, ADMIN_EMAILS, MAP_CENTRE, MAP_ZOOM, MAP_IMAGE } from './config.js';
import { MON, MONFULL, pad, iso, seasonOf, sLabel, mIdx, fmt, esc, parseGps, distM, computeTotals, monthly as mth, total as tot, parseSheets, fitMap } from './logic.js';

const $ = s => document.querySelector(s);
const curSeason = seasonOf(iso(new Date()));
const nice = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const ROLES = ['pending', 'viewer', 'recorder', 'admin'];
const ROLE_NAMES = { pending: 'Waiting', viewer: 'Viewer', recorder: 'Recorder', admin: 'Admin' };

const S = { user: null, profile: null, role: null, sites: new Map(), live: [], imports: [], users: [], season: curSeason,
  editing: null, notes: new Set(), shown: 150, pending: null, siteEdit: null, pos: null, sitePicked: false, started: false, unsubs: [] };
let all = [], T = {};
const monthly = (site, season) => mth(T, site, season), total = (site, season) => tot(T, site, season);
const isAdmin = () => S.role === 'admin', canWrite = () => S.role === 'admin' || S.role === 'recorder';

/* ---------- start-up ---------- */
const configured = !Object.values(firebaseConfig).some(v => String(v).includes('PASTE'));
let auth, db;
if (!configured) {
  $('#banner').innerHTML = 'Setup is not finished: open <b>config.js</b> and paste in your Firebase settings (see the setup guide).';
} else {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  getRedirectResult(auth).catch(e => { $('#eErr').textContent = authErr(e); });
  onAuthStateChanged(auth, onUser);
}

/* ---------- toast ---------- */
let toastT;
function toast(msg, undo) {
  $('#toastMsg').textContent = msg; const b = $('#toastBtn'); b.hidden = !undo;
  b.onclick = () => { hideToast(); undo && undo(); };
  $('#toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(hideToast, undo ? 7000 : 4000);
}
function hideToast() { $('#toast').classList.remove('on'); }

/* ---------- screens ---------- */
const VIEWS = ['record', 'readings', 'charts', 'map', 'data'];
function show(v) {
  document.querySelectorAll('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  document.querySelectorAll('nav.tabs a').forEach(a => a.dataset.v === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
}
function route() {
  if (!S.started) return;
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'record';
  show(v);
  if (v === 'charts') drawChart();
  if (v === 'map') renderMap();
  if (v === 'record') startGps();
}
addEventListener('hashchange', route);
show(configured ? '' : 'none');

/* ---------- sign in ---------- */
function authErr(e) {
  const c = e?.code || '';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) return 'That email and password don’t match.';
  if (c.includes('email-already-in-use')) return 'There is already an account with that email — sign in instead.';
  if (c.includes('weak-password')) return 'Use a password of at least 6 characters.';
  if (c.includes('invalid-email')) return 'That email address doesn’t look right.';
  if (c.includes('unauthorized-domain')) return 'This web address hasn’t been added to Firebase’s authorised domains yet (see the setup guide).';
  if (c.includes('popup-closed') || c.includes('cancelled-popup')) return '';
  if (c.includes('network')) return 'No internet connection — you need signal to sign in the first time.';
  return 'Sign-in failed (' + c + ').';
}
let signUp = false;
$('#eToggle').onclick = () => { signUp = !signUp; $('#eNameWrap').hidden = !signUp; $('#eGo').textContent = signUp ? 'Create account' : 'Sign in';
  $('#eToggle').textContent = signUp ? 'Already have an account? Sign in' : 'New here? Create an account'; $('#ePass').autocomplete = signUp ? 'new-password' : 'current-password'; };
$('#gIn').onclick = async () => {
  $('#eErr').textContent = '';
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  try { await signInWithPopup(auth, p); }
  catch (e) { if (String(e.code).includes('popup-blocked')) return signInWithRedirect(auth, p); $('#eErr').textContent = authErr(e); }
};
$('#eForm').onsubmit = async e => {
  e.preventDefault(); const err = $('#eErr'); err.textContent = '';
  const mail = $('#eMail').value.trim(), pass = $('#ePass').value, name = $('#eName').value.trim();
  if (!mail || !pass) return err.textContent = 'Enter your email and password.';
  if (signUp && !name) return err.textContent = 'Enter your name.';
  $('#eGo').disabled = true;
  try {
    if (signUp) { const c = await createUserWithEmailAndPassword(auth, mail, pass); await updateProfile(c.user, { displayName: name }); sendEmailVerification(c.user).catch(() => {}); }
    else await signInWithEmailAndPassword(auth, mail, pass);
  } catch (x) { err.textContent = authErr(x); } finally { $('#eGo').disabled = false; }
};
$('#eReset').onclick = async () => {
  const mail = $('#eMail').value.trim(); if (!mail) return $('#eErr').textContent = 'Type your email above first, then tap “Forgot password”.';
  try { await sendPasswordResetEmail(auth, mail); toast('Password reset email sent to ' + mail); } catch (x) { $('#eErr').textContent = authErr(x); }
};
$('#pOut').onclick = $('#outBtn').onclick = () => signOut(auth);

let profUnsub = null;
async function onUser(u) {
  S.user = u; profUnsub?.(); profUnsub = null;
  if (!u) { stopData(); $('#tabs').hidden = $('#seasonWrap').hidden = $('#sync').hidden = true; $('#banner').textContent = ''; show('auth'); return; }
  const ref = doc(db, 'users', u.uid);
  const adminEmail = u.emailVerified && ADMIN_EMAILS.map(x => x.toLowerCase()).includes((u.email || '').toLowerCase());
  profUnsub = onSnapshot(ref, snap => {
    if (!snap.exists()) {
      setDoc(ref, { name: u.displayName || (u.email || '').split('@')[0], email: u.email || '', role: adminEmail ? 'admin' : 'pending', createdAt: serverTimestamp() })
        .catch(e => { $('#banner').textContent = 'Could not create your account record (' + (e.code || e) + '). Check the Firestore rules.'; });
      return;
    }
    S.profile = snap.data();
    S.role = adminEmail ? 'admin' : (ROLES.includes(S.profile.role) ? S.profile.role : 'pending');
    if (adminEmail && S.profile.role !== 'admin') updateDoc(ref, { role: 'admin' }).catch(() => {});
    document.body.classList.toggle('is-admin', isAdmin());
    if (S.role === 'pending') {
      stopData(); $('#tabs').hidden = $('#seasonWrap').hidden = true; $('#pName').textContent = S.profile.name || u.email;
      $('#pVerify').textContent = u.providerData.some(p => p.providerId === 'password') && !u.emailVerified ? 'We’ve also sent you an email to confirm your address — please open it.' : '';
      show('pending'); return;
    }
    $('#meInfo').textContent = `Signed in as ${S.profile.name || ''} (${u.email}) · ${ROLE_NAMES[S.role]}`;
    if (S.started && S.startedRole !== S.role) stopData();
    startData();
  }, e => { $('#banner').textContent = 'Could not load your account (' + (e.code || e) + ').'; });
}

/* ---------- live data ---------- */
function stopData() { S.unsubs.forEach(f => f()); S.unsubs = []; S.started = false; }
function startData() {
  const first = !S.started;
  if (S.started) { lockForm(); renderAll(); return; }
  S.started = true; S.startedRole = S.role;
  $('#tabs').hidden = $('#seasonWrap').hidden = false;
  const fail = what => e => { $('#banner').textContent = `The ${what} could not be loaded (${e.code || e}).`; };
  const banner = $('#banner'); banner.textContent = 'Loading records…';
  let loaded = 0; const done = () => { if (++loaded >= 3 && banner.textContent === 'Loading records…') banner.textContent = ''; };
  S.unsubs.push(onSnapshot(collection(db, 'sites'), q => {
    S.sites = new Map(q.docs.map(d => { const x = d.data(); return [d.id, { id: d.id, name: String(x.name || 'Unnamed'), lat: Number.isFinite(x.lat) ? x.lat : null, lng: Number.isFinite(x.lng) ? x.lng : null }]; }));
    rebuild(); done();
  }, fail('sites')));
  S.unsubs.push(onSnapshot(collection(db, 'readings'), { includeMetadataChanges: true }, q => {
    S.live = q.docs.map(d => { const x = d.data(); return { id: d.id, src: 'live', pend: d.metadata.hasPendingWrites, site: String(x.site || ''), date: String(x.date || ''),
      time: String(x.time || ''), mm: +x.mm || 0, notes: Array.isArray(x.notes) ? x.notes.map(String) : [], other: String(x.other || ''),
      observer: String(x.observer || ''), by: x.by, lat: x.lat ?? null, lng: x.lng ?? null, acc: x.acc ?? null, createdAt: x.createdAt || null, monthly: false }; });
    syncPill(q.docs.filter(d => d.metadata.hasPendingWrites).length);
    rebuild(); done();
  }, fail('readings')));
  S.unsubs.push(onSnapshot(doc(db, 'config', 'map'), d => { S.mapCfg = d.exists() ? d.data() : null; applyOverlay(); calStatus(); }, () => {}));
  S.unsubs.push(onSnapshot(collection(db, 'imports'), q => { S.imports = q.docs.map(d => ({ id: d.id, ...d.data(), rows: rowsOf(d.data().rows) })); rebuild(); done(); }, fail('imports')));
  if (isAdmin()) S.unsubs.push(onSnapshot(collection(db, 'users'), q => { S.users = q.docs.map(d => ({ id: d.id, ...d.data() })); renderUsers(); }, () => {}));
  if (first) { resetForm(); lockForm(); route(); }
}
function syncPill(n) {
  const p = $('#sync'); const off = !navigator.onLine;
  p.hidden = !off && !n; p.classList.toggle('off', off);
  p.textContent = off ? (n ? `Offline · ${n} to sync` : 'Offline') : `${n} syncing…`;
}
addEventListener('online', () => syncPill(S.live.filter(r => r.pend).length));
addEventListener('offline', () => syncPill(S.live.filter(r => r.pend).length));

function rebuild() {
  const imp = [];
  for (const im of S.imports) (im.rows || []).forEach((r, i) => imp.push({ id: im.id + ':' + i, src: im.batch || im.id, site: r[0], date: r[1], time: r[2] || '', mm: +r[3] || 0,
    notes: r[4] ? String(r[4]).split('|') : [], other: '', observer: r[6] || '', monthly: !!r[5] }));
  all = [...S.live, ...imp].filter(r => /^\d{4}-\d\d-\d\d$/.test(r.date || ''));
  all.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  T = computeTotals(all);
  renderAll();
}
const siteName = id => S.sites.get(id)?.name || 'Unknown site';
const sortedSites = () => [...S.sites.values()].sort((a, b) => a.name.localeCompare(b.name));
function seasons() { const set = new Set([curSeason, S.season]); for (const r of all) set.add(seasonOf(r.date)); return [...set].sort((a, b) => b - a); }

function renderAll() { renderSeasonPick(); renderSiteSelects(); renderRecent(); renderReadings(); renderCharts(); if ($('#v-map').classList.contains('on')) renderMap(); renderData(); }
function renderSeasonPick() { const sel = $('#season'); sel.innerHTML = seasons().map(y => `<option value="${y}">${sLabel(y)}</option>`).join(''); sel.value = S.season; }
$('#season').onchange = e => { S.season = +e.target.value; S.shown = 150; renderReadings(); renderCharts(); renderMap(); };
function renderSiteSelects() {
  const ss = sortedSites(), opts = ss.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
  const f = $('#fSite'), keep = (S.wantSite && S.sites.has(S.wantSite) ? S.wantSite : '') || f.value || lsGet('ir_site') || '';
  if (S.wantSite && S.sites.has(S.wantSite)) S.wantSite = null;
  f.innerHTML = (ss.length ? '' : '<option value="">No sites yet</option>') + opts + (canWrite() ? '<option value="__new">+ Add a new site…</option>' : '');
  if ([...f.options].some(o => o.value === keep)) f.value = keep;
  if (f.value === '__new' && ss.length && keep !== '__new') f.value = ss[0].id;
  for (const id of ['#rSite', '#cSite']) { const el = $(id), k = el.value; el.innerHTML = `<option value="">${id === '#cSite' ? 'Conservancy average' : 'All sites'}</option>` + opts; el.value = [...el.options].some(o => o.value === k) ? k : ''; }
  siteInfo(); nearest();
}

/* ---------- GPS ---------- */
let gpsWatch = null;
function startGps() {
  if (gpsWatch !== null || !navigator.geolocation) { if (!navigator.geolocation) $('#gps').textContent = 'This phone can’t share its location.'; return; }
  gpsWatch = navigator.geolocation.watchPosition(p => {
    S.pos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) };
    $('#gps').textContent = `Your location: ${S.pos.lat.toFixed(5)}, ${S.pos.lng.toFixed(5)} (within ${S.pos.acc} m) — saved with the reading.`;
    nearest();
  }, e => { $('#gps').textContent = e.code === 1 ? 'Location is switched off for this app. Allow location in your phone’s settings so readings carry GPS co-ordinates.' : 'Can’t get a GPS fix yet — readings will be saved without co-ordinates.'; },
  { enableHighAccuracy: true, maximumAge: 60000, timeout: 30000 });
}
function nearest() {
  if (!S.pos || S.sitePicked || S.editing) return;
  let best = null, bd = Infinity;
  for (const s of S.sites.values()) if (s.lat != null) { const d = distM(S.pos, s); if (d < bd) { bd = d; best = s; } }
  if (best && bd < 500 && $('#fSite').value !== best.id) { $('#fSite').value = best.id; siteInfo(); renderRecent(); $('#gps').textContent += ` Nearest gauge: ${best.name} (${Math.round(bd)} m).`; }
}
function useLocation(target, msg) {
  if (!navigator.geolocation) { msg.textContent = 'This phone can’t share its location.'; return; }
  msg.textContent = 'Finding your location…';
  navigator.geolocation.getCurrentPosition(p => { target.value = p.coords.latitude.toFixed(6) + ', ' + p.coords.longitude.toFixed(6); msg.textContent = `Location filled in (within ${Math.round(p.coords.accuracy)} m).`; },
    () => { msg.textContent = 'Couldn’t get your location. Check location is switched on, or paste co-ordinates from Google Maps.'; }, { enableHighAccuracy: true, timeout: 20000 });
}

/* ---------- record form ---------- */
function siteInfo() {
  const v = $('#fSite').value, box = $('#fSiteInfo'); $('#addSite').hidden = v !== '__new';
  const s = S.sites.get(v); box.textContent = '';
  if (!s) { if (!S.sites.size && v !== '__new') box.textContent = canWrite() ? 'Add your first gauge site to begin.' : 'No gauge sites yet.'; return; }
  if (s.lat != null) box.innerHTML = `Gauge at ${esc(s.lat.toFixed(5))}, ${esc(s.lng.toFixed(5))} · <a href="https://www.google.com/maps?q=${encodeURIComponent(s.lat + ',' + s.lng)}" target="_blank" rel="noopener">Open in Google Maps</a>`;
  else box.textContent = 'No GPS co-ordinates saved for this site yet — add them on the Data tab.';
}
$('#fSite').onchange = () => { const v = $('#fSite').value; S.sitePicked = true; if (v !== '__new') lsSet('ir_site', v); siteInfo(); renderRecent(); if (v === '__new') $('#nsName').focus(); };
$('#nsLoc').onclick = () => useLocation($('#nsGps'), $('#nsMsg'));
$('#nsCancel').onclick = () => { const f = $('#fSite'); f.value = [...f.options].find(o => o.value && o.value !== '__new')?.value || ''; siteInfo(); };
function fireWrite(p, okMsg) { // writes are queued while offline, so don't wait for the server
  if (!navigator.onLine) toast(okMsg + ' — it will sync when you have signal'); else if (okMsg) toast(okMsg);
  p.catch(e => toast('Could not save: ' + (e.code === 'permission-denied' ? 'you don’t have permission' : e.code || e)));
}
$('#nsSave').onclick = () => {
  const name = $('#nsName').value.trim(), msg = $('#nsMsg');
  if (!name) return msg.textContent = 'Give the site a nickname.';
  if ([...S.sites.values()].some(s => s.name.toLowerCase() === name.toLowerCase())) return msg.textContent = 'There is already a site with that name.';
  const g = $('#nsGps').value.trim() ? parseGps($('#nsGps').value) : { lat: null, lng: null };
  if (!g) return msg.textContent = 'Co-ordinates should look like -18.4500, 31.2400.';
  const ref = doc(collection(db, 'sites'));
  fireWrite(setDoc(ref, { name, lat: g.lat, lng: g.lng, by: S.user.uid, createdAt: serverTimestamp() }), g.fixed ? `Site added (latitude set to south, ${g.lat})` : 'Site added: ' + name);
  lsSet('ir_site', ref.id); S.sitePicked = true; S.wantSite = ref.id; $('#nsName').value = ''; $('#nsGps').value = '';
  if (S.sites.has(ref.id)) { S.wantSite = null; $('#fSite').value = ref.id; siteInfo(); }
};
function gauge() {
  const v = Math.max(0, +$('#fMm').value || 0), max = v <= 50 ? 50 : Math.ceil(v / 50) * 50;
  const top = 36, bot = 254, h = (bot - top) * Math.min(v, max) / max, f = $('#gaugeFill');
  f.setAttribute('y', bot - h); f.setAttribute('height', h);
  let t = ''; const step = max / 5;
  for (let i = 0; i <= 5; i++) { const y = bot - (bot - top) * i / 5; t += `<line x1="62" x2="${i % 5 ? 68 : 72}" y1="${y}" y2="${y}" stroke="var(--mute)"/><text x="74" y="${y + 3.5}">${i * step}</text>`; }
  $('#gaugeTicks').innerHTML = t; $('#gauge').setAttribute('aria-label', 'Rain gauge showing ' + fmt(v) + ' mm');
}
$('#fMm').oninput = gauge;
$('#chips').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; const n = b.dataset.n; S.notes.has(n) ? S.notes.delete(n) : S.notes.add(n); syncChips(); };
function syncChips() { document.querySelectorAll('.chip').forEach(b => b.setAttribute('aria-pressed', S.notes.has(b.dataset.n))); $('#otherWrap').hidden = !S.notes.has('Other'); }
function resetForm() {
  S.editing = null; const n = new Date();
  $('#fDate').value = iso(n); $('#fTime').value = pad(n.getHours()) + ':' + pad(n.getMinutes());
  $('#fMm').value = ''; $('#fOther').value = ''; S.notes.clear(); syncChips(); gauge(); $('#fErr').textContent = '';
  $('#formTitle').textContent = 'Record rainfall'; $('#fSave').textContent = 'Save reading'; $('#fCancel').hidden = $('#fDel').hidden = true;
  $('#fBy').value = lsGet('ir_by') || S.profile?.name || '';
}
function lockForm() {
  const ro = !canWrite();
  document.querySelectorAll('#form input,#form select,#form button').forEach(el => el.disabled = ro);
  const msg = 'You can view rainfall records. To record readings, ask the administrator to make you a Recorder.';
  if (ro) $('#banner').textContent = msg; else if ($('#banner').textContent === msg) $('#banner').textContent = '';
}
$('#form').onsubmit = e => {
  e.preventDefault(); const err = $('#fErr'); err.textContent = '';
  const site = $('#fSite').value, date = $('#fDate').value, time = $('#fTime').value, mmS = $('#fMm').value.trim(), by = $('#fBy').value.trim();
  if (!S.sites.has(site)) return err.textContent = 'Choose a gauge site (or add one).';
  if (!date) return err.textContent = 'Enter the date.';
  if (date > iso(new Date())) return err.textContent = 'The date is in the future.';
  if (mmS === '' || isNaN(+mmS) || +mmS < 0) return err.textContent = 'Enter the millimetres recorded (0 if none).';
  if (+mmS > 400) return err.textContent = 'That is over 400 mm — please check the reading.';
  if (!by) return err.textContent = 'Enter who took the reading.';
  const data = { site, date, time, mm: Math.round(+mmS * 10) / 10, notes: [...S.notes], other: S.notes.has('Other') ? $('#fOther').value.trim() : '', observer: by, updatedAt: serverTimestamp() };
  if (S.editing) {
    const old = S.live.find(r => r.id === S.editing);
    fireWrite(setDoc(doc(db, 'readings', S.editing), { ...data, by: old?.by || S.user.uid, lat: old?.lat ?? null, lng: old?.lng ?? null, acc: old?.acc ?? null, createdAt: old?.createdAt || serverTimestamp() }), 'Reading updated');
  } else {
    const ref = doc(collection(db, 'readings'));
    Object.assign(data, { by: S.user.uid, lat: S.pos?.lat ?? null, lng: S.pos?.lng ?? null, acc: S.pos?.acc ?? null, createdAt: serverTimestamp() });
    fireWrite(setDoc(ref, data), '');
    toast(`Saved ${fmt(data.mm)} mm at ${siteName(site)}${navigator.onLine ? '' : ' — will sync when you have signal'}`, () => { deleteDoc(ref).catch(() => {}); toast('Reading removed'); });
  }
  lsSet('ir_by', by); resetForm();
};
$('#fCancel').onclick = resetForm;
$('#fDel').onclick = () => {
  const id = S.editing, old = S.live.find(r => r.id === id); if (!old) return;
  const ref = doc(db, 'readings', id);
  const body = { site: old.site, date: old.date, time: old.time, mm: old.mm, notes: old.notes, other: old.other, observer: old.observer, by: old.by, lat: old.lat, lng: old.lng, acc: old.acc, createdAt: old.createdAt || serverTimestamp(), updatedAt: serverTimestamp() };
  deleteDoc(ref).catch(e => toast('Could not delete: ' + (e.code || e))); resetForm();
  toast('Reading deleted', () => { setDoc(ref, body).catch(() => {}); toast('Reading restored'); });
};
function editReading(id) {
  const r = S.live.find(x => x.id === id); if (!r) return;
  if (!isAdmin() && r.by !== S.user.uid) { toast('Only the person who recorded this, or an admin, can change it'); return; }
  S.editing = id;
  $('#fSite').value = r.site; $('#fDate').value = r.date; $('#fTime').value = r.time || ''; $('#fMm').value = r.mm; $('#fBy').value = r.observer || '';
  S.notes = new Set(r.notes || []); $('#fOther').value = r.other || ''; syncChips(); gauge(); siteInfo();
  $('#formTitle').textContent = 'Edit reading'; $('#fSave').textContent = 'Update reading'; $('#fCancel').hidden = $('#fDel').hidden = false;
  location.hash = 'record'; scrollTo(0, 0);
}
function card(r) {
  const tags = [...(r.notes || []).filter(n => n !== 'Other'), ...((r.notes || []).includes('Other') ? [r.other ? 'Other: ' + r.other : 'Other'] : [])];
  const who = r.monthly ? 'Monthly total (imported)' : r.observer ? 'by ' + r.observer : r.src !== 'live' ? 'Imported' : '';
  const when = r.monthly ? MONFULL[mIdx(r.date)] + ' ' + r.date.slice(0, 4) : nice(r.date);
  return `<button class="rd${r.pend ? ' pending' : ''}" data-id="${esc(r.id)}"${r.src === 'live' ? '' : ' data-imp="1"'}><span class="when">${esc(when)}${r.time ? ' · ' + esc(r.time) : ''}</span>
  <span class="mmv num">${esc(fmt(r.mm))}<small> mm</small></span><span class="where">${esc(siteName(r.site))}${who ? ' · ' + esc(who) : ''}${r.pend ? ' · waiting to sync' : ''}</span><span class="tags">${esc(tags.join(', '))}</span></button>`;
}
function renderRecent() {
  const site = $('#fSite').value, has = S.sites.has(site), rows = all.filter(r => !has || r.site === site).slice(0, 4);
  $('#recentTitle').textContent = has ? 'Latest at ' + siteName(site) : 'Latest readings';
  $('#recent').innerHTML = rows.length ? rows.map(card).join('') : '<p class="note">No readings yet.</p>';
}
document.addEventListener('click', e => {
  const b = e.target.closest('.rd'); if (!b) return;
  if (b.dataset.imp) { toast('Imported and archived records are managed from the Data tab'); return; }
  if (canWrite()) editReading(b.dataset.id);
});

/* ---------- readings ---------- */
$('#rSite').onchange = $('#rNote').onchange = () => { S.shown = 150; renderReadings(); };
$('#rMore').onclick = () => { S.shown += 150; renderReadings(); };
function renderReadings() {
  const site = $('#rSite').value, note = $('#rNote').value;
  const rows = all.filter(r => seasonOf(r.date) === S.season && (!site || r.site === site) && (!note || (r.notes || []).includes(note)));
  const sum = rows.reduce((a, r) => a + r.mm, 0), days = rows.filter(r => !r.monthly && r.mm > 0).length, mx = rows.filter(r => !r.monthly).reduce((a, r) => Math.max(a, r.mm), 0);
  $('#rStats').innerHTML = `<div><b class="num">${esc(fmt(sum))}</b><span>mm total${site ? '' : ' (all sites added)'}</span></div><div><b class="num">${days}</b><span>rain readings</span></div><div><b class="num">${esc(fmt(mx))}</b><span>mm wettest reading</span></div>`;
  const mt = {}; for (const r of rows) { const k = r.date.slice(0, 7); mt[k] = (mt[k] || 0) + r.mm; }
  let h = '', cur = '';
  for (const r of rows.slice(0, S.shown)) {
    const k = r.date.slice(0, 7);
    if (k !== cur) { if (cur) h += '</div>'; cur = k; h += `<div class="mhead"><span>${esc(MONFULL[mIdx(r.date)] + ' ' + k.slice(0, 4))}</span><span class="num">${esc(fmt(mt[k]))} mm</span></div><div class="list">`; }
    h += card(r);
  }
  if (cur) h += '</div>';
  $('#rList').innerHTML = h || `<div class="card note">No readings for ${esc(sLabel(S.season))}${site ? ' at ' + esc(siteName(site)) : ''} yet.</div>`;
  $('#rMore').hidden = rows.length <= S.shown;
}

/* ---------- charts ---------- */
$('#cSite').onchange = renderCharts;
function bars(list, el) {
  const mx = Math.max(1, ...list.map(x => x.v));
  el.innerHTML = list.length ? list.map(x => `<div class="bar"><span class="t" title="${esc(x.t)}">${esc(x.t)}</span><span class="tr"><i style="width:${(x.v / mx * 100).toFixed(1)}%"></i></span><span class="v num">${esc(fmt(x.v))} mm</span></div>`).join('') : '<p class="note">No data yet.</p>';
}
function renderCharts() {
  const site = $('#cSite').value;
  $('#cTitle').textContent = `Monthly rainfall, ${sLabel(S.season)}`; $('#lgThis').textContent = sLabel(S.season); $('#lgPrev').textContent = sLabel(S.season - 1);
  $('#cSitesT').textContent = 'Season total by site, ' + sLabel(S.season);
  bars(sortedSites().map(s => ({ t: s.name, v: total(s.id, S.season) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v), $('#cSites'));
  $('#cHistT').textContent = 'Season totals over the years — ' + (site ? siteName(site) : 'conservancy average');
  bars(seasons().map(y => ({ t: sLabel(y), v: total(site, y) })).filter(x => x.v > 0), $('#cHist'));
  drawChart();
}
function drawChart() {
  const svg = $('#cSvg'), W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
  const site = $('#cSite').value, a = monthly(site, S.season), b = monthly(site, S.season - 1), mx = Math.max(10, ...a, ...b);
  const step = mx > 300 ? 100 : mx > 120 ? 50 : mx > 50 ? 20 : 10, top = Math.ceil(mx / step) * step;
  const L = 36, R = 8, Tp = 22, B = 26, cw = (W - L - R) / 12, y = v => Tp + (H - Tp - B) * (1 - v / top), narrow = W < 520;
  let g = '';
  for (let v = 0; v <= top; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">${v}</text>`;
  a.forEach((v, i) => {
    const x = L + i * cw, bw = cw * 0.66;
    g += `<rect x="${x + (cw - bw) / 2}" y="${y(v)}" width="${bw}" height="${Math.max(0, y(0) - y(v))}" rx="3" fill="var(--rain)"><title>${MONFULL[i]}: ${fmt(v)} mm</title></rect>`;
    if (b[i] > 0) g += `<line x1="${x + cw * 0.12}" x2="${x + cw * 0.88}" y1="${y(b[i])}" y2="${y(b[i])}" stroke="var(--soil)" stroke-width="3" stroke-linecap="round"/>`;
    if (v > 0 && !narrow) g += `<text x="${x + cw / 2}" y="${y(v) - 6}" text-anchor="middle" font-size="12" font-weight="700" fill="var(--ink)">${fmt(v)}</text>`;
    g += `<text x="${x + cw / 2}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--mute)">${narrow ? MON[i][0] : MON[i]}</text>`;
  });
  svg.innerHTML = g + `<text x="${L}" y="12" font-size="12" fill="var(--mute)">mm</text>`;
}
new ResizeObserver(drawChart).observe($('#cFig'));

/* ---------- map ---------- */
let lmap = null, markers = null, overlay = null, layerCtl = null;
function renderMap() {
  $('#mTitle').textContent = 'Rainfall across the conservancy, ' + sLabel(S.season);
  calStatus();
  if (!window.L) { $('#mNote').textContent = 'The map needs an internet connection the first time it opens.'; return; }
  if (!lmap) {
    lmap = L.map('lmap', { zoomControl: true }).setView(MAP_CENTRE, MAP_ZOOM);
    lmap.createPane('imire').style.zIndex = 350; // above the satellite, below the rainfall circles
    const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, attribution: 'Imagery © Esri' }).addTo(lmap);
    const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap contributors' });
    layerCtl = L.control.layers({ Satellite: sat, 'Road map': osm }, {}).addTo(lmap);
    markers = L.layerGroup().addTo(lmap);
    lmap._fitted = false;
    applyOverlay();
  }
  setTimeout(() => lmap.invalidateSize(), 50);
  markers.clearLayers();
  const pts = sortedSites().filter(s => s.lat != null).map(s => ({ s, v: total(s.id, S.season) }));
  const mx = Math.max(1, ...pts.map(p => p.v));
  for (const p of pts) {
    L.circleMarker([p.s.lat, p.s.lng], { radius: 7 + Math.sqrt(p.v / mx) * 18, color: '#fff', weight: 2, fillColor: '#1663c7', fillOpacity: 0.8 })
      .bindTooltip(`${esc(p.s.name)} · ${esc(fmt(p.v))} mm`, { permanent: true, direction: 'bottom', className: 'lab', offset: [0, 8] }).addTo(markers);
  }
  if (!lmap._fitted) {
    if (overlay) { lmap.fitBounds(overlay.getBounds()); lmap._fitted = true; }
    else if (pts.length) { lmap.fitBounds(L.latLngBounds(pts.map(p => [p.s.lat, p.s.lng])).pad(0.3), { maxZoom: 15 }); lmap._fitted = true; }
  }
  const missing = sortedSites().filter(s => s.lat == null).map(s => s.name);
  $('#mNote').textContent = 'Circle size shows each site’s season total.' + (missing.length ? ' Not shown (no co-ordinates): ' + missing.join(', ') + '.' : '');
}
function mapEdges() { const c = S.mapCfg; return c && [c.north, c.south, c.west, c.east].every(Number.isFinite) ? c : null; }
function applyOverlay() {
  if (!lmap) return;
  if (overlay) { lmap.removeLayer(overlay); layerCtl.removeLayer(overlay); overlay = null; }
  const c = mapEdges(); $('#mOpWrap').hidden = !c || !MAP_IMAGE;
  if (!c || !MAP_IMAGE) return;
  overlay = L.imageOverlay(MAP_IMAGE, [[c.south, c.west], [c.north, c.east]], { pane: 'imire', opacity: +$('#mOpacity').value / 100 }).addTo(lmap);
  layerCtl.addOverlay(overlay, 'Imire map');
  if (!lmap._fitted) { lmap.fitBounds(overlay.getBounds()); lmap._fitted = true; }
}
$('#mOpacity').oninput = () => { if (overlay) overlay.setOpacity(+$('#mOpacity').value / 100); lsSet('ir_op', $('#mOpacity').value); };
if (lsGet('ir_op')) $('#mOpacity').value = lsGet('ir_op');

// The database can't store lists inside lists, so imported rows are saved as text and unpacked here.
function rowsOf(v) { try { return typeof v === 'string' ? JSON.parse(v) : v || []; } catch (e) { return []; } }

/* ---------- lining up the Imire map ---------- */
let cal = null;
function calStatus() {
  const c = mapEdges(), n = c?.points?.length || 0;
  $('#calStatus').textContent = c ? `The Imire map is lined up using ${n} point${n === 1 ? '' : 's'}${c.maxErr != null && n > 2 ? `, which agree to within about ${Math.round(c.maxErr)} m` : ''}. You can add more points to improve it.`
    : 'Not lined up yet, so the Map tab shows satellite imagery only. It takes a couple of minutes: you need two or more places you can find on the Imire map.';
}
$('#calStart').onclick = () => {
  if (!window.L) return toast('The map needs signal the first time it opens');
  $('#calBox').hidden = false; $('#calStart').hidden = true; startGps(); calRefs();
  if (cal) { setTimeout(() => cal.m.invalidateSize(), 50); return; }
  const im = new Image();
  im.onload = () => {
    const w = im.naturalWidth, h = im.naturalHeight, b = [[0, 0], [h, w]];
    const m = L.map('calMap', { crs: L.CRS.Simple, minZoom: -4, maxZoom: 2, zoomSnap: 0.25, attributionControl: false });
    L.imageOverlay(MAP_IMAGE, b).addTo(m); m.fitBounds(b); m.setMaxBounds(L.latLngBounds(b).pad(0.2));
    cal = { m, w, h, pick: null, pickF: null, pts: (S.mapCfg?.points || []).map(p => ({ ...p })), layer: L.layerGroup().addTo(m) };
    m.on('click', e => {
      const fx = e.latlng.lng / w, fy = 1 - e.latlng.lat / h; if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return;
      cal.pickF = { fx, fy };
      if (cal.pick) cal.pick.setLatLng(e.latlng);
      else cal.pick = L.circleMarker(e.latlng, { radius: 9, color: '#fff', weight: 3, fillColor: '#b23f17', fillOpacity: 1 }).addTo(m);
      calUpd();
    });
    calDraw();
  };
  im.onerror = () => { $('#calRefInfo').textContent = 'The map image (map.jpg) is missing from the app folder.'; };
  im.src = MAP_IMAGE;
};
function calRefs() {
  const sel = $('#calRef'), keep = sel.value || 'here';
  sel.innerHTML = '<option value="here">Where I’m standing now (phone GPS)</option>' + sortedSites().filter(s => s.lat != null).map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('') + '<option value="typed">Type in co-ordinates…</option>';
  sel.value = [...sel.options].some(o => o.value === keep) ? keep : 'here'; calUpd();
}
function refLL() {
  const v = $('#calRef').value;
  if (v === 'here') return S.pos ? { lat: S.pos.lat, lng: S.pos.lng, label: `GPS point (within ${S.pos.acc} m)` } : null;
  if (v === 'typed') { const g = parseGps($('#calTyped').value); return g ? { lat: g.lat, lng: g.lng, label: 'Typed point' } : null; }
  const s = S.sites.get(v); return s && s.lat != null ? { lat: s.lat, lng: s.lng, label: s.name } : null;
}
function calUpd() {
  const v = $('#calRef').value, r = refLL(); $('#calTyped').hidden = v !== 'typed';
  $('#calRefInfo').textContent = v === 'here' ? (S.pos ? `Your position: ${S.pos.lat.toFixed(5)}, ${S.pos.lng.toFixed(5)} (within ${S.pos.acc} m). Wait for under 15 m if you can.` : 'Waiting for a GPS fix…')
    : r ? `${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}` : v === 'typed' ? 'Type latitude, longitude.' : '';
  if (cal) $('#calAdd').disabled = !(cal.pickF && r);
}
$('#calRef').onchange = calUpd; $('#calTyped').oninput = calUpd;
setInterval(() => { if (cal && !$('#calBox').hidden && $('#calRef').value === 'here') calUpd(); }, 3000);
$('#calAdd').onclick = () => {
  const r = refLL(); if (!cal?.pickF || !r) return;
  cal.pts.push({ ...cal.pickF, lat: r.lat, lng: r.lng, label: r.label });
  cal.m.removeLayer(cal.pick); cal.pick = null; cal.pickF = null; calDraw(); calUpd();
};
function calDraw() {
  cal.layer.clearLayers();
  cal.pts.forEach((p, i) => L.circleMarker([(1 - p.fy) * cal.h, p.fx * cal.w], { radius: 7, color: '#fff', weight: 2, fillColor: '#1663c7', fillOpacity: 1 })
    .bindTooltip(String(i + 1), { permanent: true, direction: 'top', className: 'lab' }).addTo(cal.layer));
  $('#calPts').innerHTML = cal.pts.map((p, i) => `<div class="srow"><div><b>${i + 1}. ${esc(p.label || 'Point')}</b><div class="c">${esc(p.lat.toFixed(5) + ', ' + p.lng.toFixed(5))}</div></div><button class="link" data-calrm="${i}" style="color:var(--soil)">Remove</button></div>`).join('');
  const f = fitMap(cal.pts, cal.h / cal.w), out = $('#calFit'); cal.fit = null;
  if (cal.pts.length < 2) out.textContent = cal.pts.length ? 'One point added — add at least one more, far from the first.' : '';
  else if (!f || f.tooClose) out.textContent = 'These points are too close together. Add one far away, across and down the map.';
  else if (f.flipped) out.textContent = 'These points don’t fit together — check each was tapped in the right place, and remove any that look wrong.';
  else {
    const scaleOff = Math.abs(f.ratio - 1) > 0.15, far = cal.pts.length > 2 && f.maxErr > 150;
    out.textContent = `The map covers about ${f.widthKm.toFixed(1)} km across and ${f.heightKm.toFixed(1)} km top to bottom. ` +
      (cal.pts.length === 2 ? 'Add a third point so the app can check the accuracy.' : `The points agree to within about ${Math.round(f.maxErr)} m.`) +
      (scaleOff ? ' The map is coming out stretched — one of the points is probably tapped in the wrong place.' : '') +
      (far ? ' One point is well off; look for it on the map and remove it.' : '');
    cal.fit = f;
  }
  $('#calSave').disabled = !cal.fit;
}
$('#calPts').addEventListener('click', e => { const b = e.target.closest('[data-calrm]'); if (!b) return; cal.pts.splice(+b.dataset.calrm, 1); calDraw(); });
$('#calSave').onclick = () => {
  const f = cal?.fit; if (!f) return;
  fireWrite(setDoc(doc(db, 'config', 'map'), { north: f.north, south: f.south, west: f.west, east: f.east, maxErr: cal.pts.length > 2 ? f.maxErr : null,
    points: cal.pts.map(p => ({ fx: p.fx, fy: p.fy, lat: p.lat, lng: p.lng, label: p.label || '' })), by: S.user.uid, updatedAt: serverTimestamp() }), 'Map alignment saved');
  if (lmap) lmap._fitted = false;
};
$('#calClose').onclick = () => { $('#calBox').hidden = true; $('#calStart').hidden = false; };
$('#calClear').onclick = () => {
  const b = $('#calClear');
  if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Tap again to remove'; setTimeout(() => { b.dataset.confirm = ''; b.textContent = 'Remove alignment'; }, 4000); return; }
  fireWrite(deleteDoc(doc(db, 'config', 'map')), 'Alignment removed'); if (cal) { cal.pts = []; calDraw(); }
};

/* ---------- data tab ---------- */
function renderData() {
  $('#sList').innerHTML = sortedSites().map(s => {
    const n = Object.values(T[s.id] || {}).reduce((a, o) => a + o.n, 0);
    return `<div class="srow"><div><b>${esc(s.name)}</b><div class="c">${s.lat != null ? esc(s.lat.toFixed(5) + ', ' + s.lng.toFixed(5)) : 'No co-ordinates'} · ${n} record${n === 1 ? '' : 's'}</div></div>${canWrite() ? `<button class="link" data-se="${esc(s.id)}">Edit</button>` : ''}</div>`;
  }).join('') || '<p class="note">No sites yet. Add one on the Record tab.</p>';
  const groups = {};
  for (const im of S.imports) { const k = im.batch || im.id; (groups[k] ??= { label: im.label, createdAt: im.createdAt, rows: 0 }); groups[k].rows += (im.rows || []).length; }
  $('#iHist').innerHTML = Object.entries(groups).sort((a, b) => String(b[1].createdAt).localeCompare(String(a[1].createdAt))).map(([k, g]) =>
    `<div class="srow"><div><b>${esc(g.label || 'Import')}</b><div class="c">${g.rows} records · ${esc(String(g.createdAt || '').slice(0, 10))}</div></div><button class="link" data-ib="${esc(k)}" style="color:var(--soil)">Remove</button></div>`).join('') || '<p class="note">None yet.</p>';
  const old = S.live.filter(r => seasonOf(r.date) < curSeason - 1);
  $('#aInfo').textContent = old.length ? `${old.length} readings from before ${sLabel(curSeason - 1)} can be archived. The current and previous seasons stay editable.` : 'Nothing to archive yet — the current and previous seasons always stay editable.';
  $('#aGo').disabled = !old.length;
}
function renderUsers() {
  const list = [...S.users].sort((a, b) => (a.role === 'pending' ? 0 : 1) - (b.role === 'pending' ? 0 : 1) || String(a.name).localeCompare(String(b.name)));
  $('#uList').innerHTML = list.map(u => `<div class="srow"><div><b>${esc(u.name || 'No name')}</b><div class="c">${esc(u.email || '')}</div></div>
    <select data-uid="${esc(u.id)}" aria-label="Role for ${esc(u.name || u.email)}" ${u.id === S.user.uid ? 'disabled' : ''}>${ROLES.map(r => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${ROLE_NAMES[r]}</option>`).join('')}</select></div>`).join('') || '<p class="note">No one else has signed in yet.</p>';
  const waiting = list.filter(u => u.role === 'pending').length;
  if (waiting && isAdmin()) $('#banner').textContent = `${waiting} ${waiting === 1 ? 'person is' : 'people are'} waiting for approval — see People on the Data tab.`;
  else if ($('#banner').textContent.includes('waiting for approval')) $('#banner').textContent = '';
}
$('#uList').addEventListener('change', e => { const s = e.target.closest('select[data-uid]'); if (!s) return; fireWrite(updateDoc(doc(db, 'users', s.dataset.uid), { role: s.value }), 'Access updated'); });
document.addEventListener('click', e => {
  const se = e.target.closest('[data-se]'), ib = e.target.closest('[data-ib]');
  if (se) { const s = S.sites.get(se.dataset.se); S.siteEdit = s.id; $('#sEdit').hidden = false; $('#seName').value = s.name; $('#seGps').value = s.lat != null ? s.lat + ', ' + s.lng : ''; $('#seErr').textContent = ''; $('#seName').focus(); }
  if (ib) {
    if (ib.dataset.confirm !== '1') { ib.dataset.confirm = '1'; ib.textContent = 'Tap again to remove'; setTimeout(() => { ib.dataset.confirm = ''; ib.textContent = 'Remove'; }, 4000); return; }
    const b = writeBatch(db); S.imports.filter(i => (i.batch || i.id) === ib.dataset.ib).forEach(i => b.delete(doc(db, 'imports', i.id)));
    fireWrite(b.commit(), 'Removed');
  }
});
$('#seCancel').onclick = () => { $('#sEdit').hidden = true; S.siteEdit = null; };
$('#seLoc').onclick = () => useLocation($('#seGps'), $('#seErr'));
$('#seSave').onclick = () => {
  const id = S.siteEdit, name = $('#seName').value.trim(), gt = $('#seGps').value.trim(), err = $('#seErr');
  if (!name) return err.textContent = 'Enter a nickname.';
  if ([...S.sites.values()].some(x => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) return err.textContent = 'Another site has that name.';
  const g = gt ? parseGps(gt) : { lat: null, lng: null }; if (!g) return err.textContent = 'Co-ordinates should look like -18.4500, 31.2400.';
  fireWrite(updateDoc(doc(db, 'sites', id), { name, lat: g.lat, lng: g.lng }), 'Site saved'); $('#sEdit').hidden = true;
};
$('#seDel').onclick = () => {
  const id = S.siteEdit, n = all.filter(r => r.site === id).length;
  if (n) return $('#seErr').textContent = `This site has ${n} records, so it can’t be deleted. Rename it instead.`;
  fireWrite(deleteDoc(doc(db, 'sites', id)), 'Site deleted'); $('#sEdit').hidden = true;
};

/* ---------- archive ---------- */
$('#aGo').onclick = async () => {
  const btn = $('#aGo');
  if (btn.dataset.confirm !== '1') { btn.dataset.confirm = '1'; btn.textContent = 'Tap again to archive'; setTimeout(() => { btn.dataset.confirm = ''; btn.textContent = 'Archive older seasons'; }, 5000); return; }
  if (!navigator.onLine) return toast('You need signal to archive');
  btn.disabled = true; btn.textContent = 'Archiving…';
  try {
    const old = S.live.filter(r => seasonOf(r.date) < curSeason - 1), bySeason = {};
    for (const r of old) (bySeason[seasonOf(r.date)] ??= []).push(r);
    for (const [y, rs] of Object.entries(bySeason)) {
      const rows = rs.map(r => [r.site, r.date, r.time, r.mm, r.notes.map(n => n === 'Other' && r.other ? 'Other: ' + r.other : n).join('|'), 0, r.observer]);
      const batchId = 'archive-' + y + '-' + Date.now().toString(36), at = new Date().toISOString();
      for (let i = 0, part = 1; i < rows.length; i += 1500, part++)
        await setDoc(doc(collection(db, 'imports')), { batch: batchId, label: 'Archived readings ' + sLabel(+y), kind: 'archive', createdAt: at, by: S.user.uid, part, rows: JSON.stringify(rows.slice(i, i + 1500)) });
      for (let i = 0; i < rs.length; i += 450) { const b = writeBatch(db); rs.slice(i, i + 450).forEach(r => b.delete(doc(db, 'readings', r.id))); await b.commit(); }
    }
    toast('Older seasons archived');
  } catch (e) { toast('Archiving stopped: ' + (e.code || e)); }
  btn.dataset.confirm = ''; btn.textContent = 'Archive older seasons'; renderData();
};

/* ---------- export ---------- */
function download(name, wb) {
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const url = URL.createObjectURL(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
const ws = (aoa, widths) => { const s = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true, dateNF: 'dd/mm/yyyy' }); s['!cols'] = widths.map(w => ({ wch: w })); return s; };
$('#xGo').onclick = () => {
  const err = $('#xErr'); err.textContent = '';
  if (!window.XLSX) return err.textContent = 'The spreadsheet tool needs an internet connection the first time — try again with signal.';
  const one = $('#xScope').value === 'season', rows = all.filter(r => !one || seasonOf(r.date) === S.season).slice().reverse();
  if (!rows.length) return err.textContent = 'There are no records to export yet.';
  const a1 = [['Season', 'Site', 'Date', 'Time', 'mm', 'Notes', 'Recorded by', 'Type', 'Site latitude', 'Site longitude', 'Recorded at latitude', 'Recorded at longitude']];
  for (const r of rows) {
    const s = S.sites.get(r.site), notes = (r.notes || []).map(n => n === 'Other' && r.other ? 'Other: ' + r.other : n).join(', ');
    a1.push([sLabel(seasonOf(r.date)), siteName(r.site), new Date(r.date + 'T12:00:00'), r.time || '', r.mm, notes, r.observer || '',
      r.monthly ? 'Monthly total (imported)' : r.src === 'live' ? 'Reading' : 'Imported/archived reading', s?.lat ?? '', s?.lng ?? '', r.lat ?? '', r.lng ?? '']);
  }
  const ys = one ? [S.season] : seasons().slice().reverse(), ids = sortedSites().map(s => s.id).filter(id => ys.some(y => T[id]?.[y]));
  const a2 = [['Season', 'Site', ...MON, 'Season total', 'Rain readings']];
  for (const y of ys) for (const id of ids) { const o = T[id]?.[y]; if (o) a2.push([sLabel(y), siteName(id), ...o.m.map(v => Math.round(v * 10) / 10), Math.round(o.m.reduce((a, b) => a + b, 0) * 10) / 10, o.days]); }
  const a3 = [['Site', ...ys.map(sLabel)]];
  for (const id of ids) a3.push([siteName(id), ...ys.map(y => T[id]?.[y] ? Math.round(total(id, y) * 10) / 10 : '')]);
  a3.push(['Conservancy average', ...ys.map(y => Math.round(total('', y) * 10) / 10)]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws(a1, [9, 20, 12, 7, 7, 28, 18, 24, 11, 11, 11, 11]), 'Readings');
  XLSX.utils.book_append_sheet(wb, ws(a2, [9, 20, ...MON.map(() => 7), 12, 13]), 'Monthly totals');
  XLSX.utils.book_append_sheet(wb, ws(a3, [22, ...ys.map(() => 9)]), 'Season totals');
  download(`Imire rainfall ${one ? sLabel(S.season).replace('/', '-') : 'all seasons'}.xlsx`, wb);
};
$('#iTpl').onclick = () => {
  if (!window.XLSX) return;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws([['Site', 'Date', 'Time', 'mm', 'Notes', 'Recorded by'], ['Main House', '14/11/2025', '08:00', 12.5, 'Hail', ''], ['Main House', '15/11/2025', '08:00', 3, '', '']], [20, 12, 8, 8, 20, 18]), 'Daily readings');
  XLSX.utils.book_append_sheet(wb, ws([['Site', 'Season', 'Month', 'mm'], ['Main House', '2015/16', 'Nov', 84], ['Main House', '2015/16', 'Dec', 152.5]], [20, 10, 8, 8]), 'Monthly totals');
  download('Imire rainfall import template.xlsx', wb);
};

/* ---------- import ---------- */
$('#iFile').onchange = async e => {
  const f = e.target.files[0], box = $('#iPrev'); S.pending = null; if (!f) return;
  if (!window.XLSX) return box.innerHTML = '<p class="err">The spreadsheet tool needs an internet connection — try again with signal.</p>';
  box.innerHTML = '<p class="note">Reading file…</p>';
  try {
    const isCsv = /\.csv$/i.test(f.name);
    const wb = isCsv ? XLSX.read(await f.text(), { type: 'string', raw: true }) : XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
    const sheets = wb.SheetNames.map(name => ({ name, rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { defval: '', raw: true }) }));
    const { out, errs, used } = parseSheets(sheets);
    if (!used) return box.innerHTML = '<p class="err">No sheet had recognisable columns. Use headings such as Site, Date and mm — or download the template.</p>';
    const byName = new Map([...S.sites.values()].map(s => [s.name.toLowerCase(), s.id]));
    const have = new Set(all.map(r => r.site + '|' + r.date + '|' + r.mm + '|' + (r.monthly ? 1 : 0)));
    const fresh = [], seen = new Set(); let dup = 0;
    for (const r of out) {
      const id = byName.get(r.site.toLowerCase()), k = (id || 'n:' + r.site.toLowerCase()) + '|' + r.date + '|' + r.mm + '|' + (r.monthly ? 1 : 0);
      if ((id && have.has(k)) || seen.has(k)) { dup++; continue; } seen.add(k); fresh.push(r);
    }
    const newSites = [...new Set(fresh.filter(r => !byName.has(r.site.toLowerCase())).map(r => r.site))], dates = fresh.map(r => r.date).sort();
    S.pending = { name: f.name, rows: fresh, newSites };
    box.innerHTML = `<div class="pv"><b>${fresh.length} records ready to import</b>${fresh.length ? ` · ${esc(nice(dates[0]))} to ${esc(nice(dates.at(-1)))}` : ''}
      <ul>${fresh.some(r => r.monthly) ? `<li>${fresh.filter(r => r.monthly).length} are monthly totals</li>` : ''}${dup ? `<li>${dup} skipped as already in the app</li>` : ''}
      ${newSites.length ? `<li>New sites to be created: ${esc(newSites.join(', '))} (add their GPS afterwards in Gauge sites)</li>` : ''}
      ${errs.length ? `<li class="err">${errs.length} rows could not be read: ${esc(errs.slice(0, 5).join('; '))}${errs.length > 5 ? '…' : ''}</li>` : ''}</ul>
      <div class="row"><button class="pri" id="iGo" ${fresh.length ? '' : 'disabled'}>Import ${fresh.length} records</button><button class="link" id="iX">Cancel</button></div></div>`;
    $('#iX').onclick = () => { S.pending = null; box.innerHTML = ''; $('#iFile').value = ''; };
    $('#iGo').onclick = doImport;
  } catch (x) { box.innerHTML = '<p class="err">That file could not be read. Save it as .xlsx or .csv and try again.</p>'; }
};
async function doImport() {
  const P = S.pending, btn = $('#iGo'); if (!P) return;
  if (!navigator.onLine) return toast('You need signal to import');
  btn.disabled = true;
  try {
    const ids = new Map([...S.sites.values()].map(s => [s.name.toLowerCase(), s.id]));
    if (P.newSites.length) {
      btn.textContent = 'Creating sites…'; const b = writeBatch(db);
      for (const name of P.newSites) { const ref = doc(collection(db, 'sites')); b.set(ref, { name, lat: null, lng: null, by: S.user.uid, createdAt: serverTimestamp() }); ids.set(name.toLowerCase(), ref.id); }
      await b.commit();
    }
    const rows = P.rows.map(r => [ids.get(r.site.toLowerCase()), r.date, r.time, r.mm, r.notes, r.monthly ? 1 : 0, r.observer || '']);
    const batch = 'import-' + Date.now().toString(36), size = 1500, parts = Math.ceil(rows.length / size), at = new Date().toISOString();
    for (let i = 0; i < parts; i++) {
      btn.textContent = `Saving part ${i + 1} of ${parts}…`;
      await setDoc(doc(collection(db, 'imports')), { batch, label: P.name, kind: 'import', createdAt: at, by: S.user.uid, part: i + 1, parts, rows: JSON.stringify(rows.slice(i * size, (i + 1) * size)) });
    }
    S.pending = null; $('#iPrev').innerHTML = `<p class="note">Imported ${rows.length} records from ${esc(P.name)}.</p>`; $('#iFile').value = ''; toast('Import complete');
  } catch (x) { btn.disabled = false; btn.textContent = 'Try again'; $('#iPrev').insertAdjacentHTML('beforeend', `<p class="err">Import failed (${esc(x.code || x)}).</p>`); }
}
