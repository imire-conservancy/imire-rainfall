// Pure helpers (no screen or database code) — dates, seasons, totals and spreadsheet parsing.
export const MON = ['Sep','Oct','Nov','Dec','Jan','Feb','Mar','Apr','May','Jun','Jul','Aug'];
export const MONFULL = ['September','October','November','December','January','February','March','April','May','June','July','August'];
export const pad = n => String(n).padStart(2, '0');
export const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
// Rainfall season runs September → August; a season is named by the year it starts.
export const seasonOf = d => { const y = +d.slice(0, 4), m = +d.slice(5, 7); return m >= 9 ? y : y - 1; };
export const sLabel = y => y + '/' + pad((y + 1) % 100);
export const mIdx = d => (+d.slice(5, 7) + 3) % 12; // Sep → 0 … Aug → 11
export const fmt = n => (Math.round(n * 10) / 10).toLocaleString('en-GB', { maximumFractionDigits: 1 });
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function parseGps(t) {
  const m = String(t).replace(/[°]/g, '').match(/(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  let lat = +m[1], lng = +m[2], fixed = false;
  if (lat > 14 && lat < 24) { lat = -lat; fixed = true; } // Zimbabwe is south of the equator
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, fixed };
}
export function distM(a, b) { // metres between two {lat,lng}
  const R = 6371000, r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ---------- totals ----------
export function computeTotals(rows) {
  const T = {};
  for (const r of rows) {
    const s = seasonOf(r.date), k = r.site;
    T[k] ??= {};
    const o = (T[k][s] ??= { m: Array(12).fill(0), n: 0, days: 0 });
    o.m[mIdx(r.date)] += r.mm; o.n++;
    if (!r.monthly && r.mm > 0) o.days++;
  }
  return T;
}
export function monthly(T, site, season) { // site '' = conservancy average of sites with records that season
  if (site) return T[site]?.[season]?.m || Array(12).fill(0);
  const ids = Object.keys(T).filter(k => T[k][season]);
  if (!ids.length) return Array(12).fill(0);
  return Array.from({ length: 12 }, (_, i) => ids.reduce((a, k) => a + T[k][season].m[i], 0) / ids.length);
}
export const total = (T, site, season) => monthly(T, site, season).reduce((a, b) => a + b, 0);

// ---------- spreadsheet import ----------
const MONTHNAMES = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
export function pDate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date && !isNaN(v)) return iso(new Date(v.getTime() + 12 * 3600e3));
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  const s = String(v).trim(); let m;
  if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/))) return ok(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})$/))) { let y = +m[3]; if (y < 100) y += y > 50 ? 1900 : 2000; return ok(y, +m[2], +m[1]); }
  if ((m = s.match(/^(\d{1,2})[\s-]+([a-z]{3})[a-z]*[\s,-]+(\d{4})$/i))) { const mo = MONTHNAMES.indexOf(m[2].toLowerCase()) + 1; return mo ? ok(+m[3], mo, +m[1]) : null; }
  return null;
  function ok(y, mo, d) {
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return null;
    const t = new Date(y, mo - 1, d); return t.getMonth() === mo - 1 ? iso(t) : null;
  }
}
export function pTime(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date && !isNaN(v)) return pad(v.getHours()) + ':' + pad(v.getMinutes());
  if (typeof v === 'number' && v >= 0 && v < 1) { const m = Math.round(v * 1440); return pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60); }
  const m = String(v).trim().match(/^(\d{1,2})[:.h]?(\d{2})/);
  return m && +m[1] < 24 && +m[2] < 60 ? pad(+m[1]) + ':' + m[2] : '';
}
export function pMonth(v) {
  if (typeof v === 'number') return v >= 1 && v <= 12 ? v : 0;
  const s = String(v).trim().toLowerCase();
  if (/^\d+$/.test(s)) return +s >= 1 && +s <= 12 ? +s : 0;
  return MONTHNAMES.indexOf(s.slice(0, 3)) + 1;
}
export function pMm(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v;
  const s = String(v).trim().toLowerCase().replace(/mm$/, '').trim();
  if (s === '') return null;
  if (s === 'tr' || s === 'trace') return 0;
  const n = parseFloat(s.replace(',', '.'));
  return isNaN(n) || !/^-?[\d.,]+$/.test(s) ? NaN : n;
}
export const norm = h => String(h).toLowerCase().replace(/[^a-z]/g, '');
const KEYS = {
  site: ['site','sitename','gauge','gaugesite','location','station','sitenickname'],
  date: ['date','dateofrecording','dateofreading'],
  time: ['time','timeofrecording'],
  mm: ['mm','rainfall','rain','rainfallmm','amount','millimetres','millimeters','milimetres','reading','rainmm'],
  notes: ['notes','note','comments','comment','remarks','specialnotes'],
  month: ['month'], year: ['year'], season: ['season'],
  by: ['recordedby','observer','name','user']
};
const SKIP = ['total','totals','sum','average','mean','avg','day','dayno','week','no'];

// sheets: [{name, rows:[{header:value}]}] → {out:[{site,date,time,mm,notes,monthly,observer}], errs:[], used:n}
export function parseSheets(sheets) {
  const out = [], errs = []; let used = 0;
  for (const { name: sn, rows } of sheets) {
    if (!rows.length) continue;
    const hs = Object.keys(rows[0]);
    const K = {}; for (const k in KEYS) K[k] = hs.find(h => KEYS[k].includes(norm(h)));
    if (!K.mm && !((K.date || K.month) && !K.site)) continue;
    used++;
    const usedCols = new Set(Object.values(K).filter(Boolean));
    const wide = !K.site ? hs.filter(h => !usedCols.has(h) && !/^__EMPTY/.test(h) && !SKIP.includes(norm(h)) && norm(h) !== '') : [];
    rows.forEach((r, i) => {
      const line = `${sn} row ${i + 2}`; let date, isMonthly = false;
      if (K.date && r[K.date] !== '') { date = pDate(r[K.date]); if (!date) { errs.push(`${line}: date not understood (${r[K.date]})`); return; } }
      else if (K.month && r[K.month] !== '') {
        const mo = pMonth(r[K.month]); let y = K.year ? parseInt(r[K.year]) : NaN;
        if (K.season && isNaN(y)) { const sm = String(r[K.season]).match(/(\d{4})/); if (sm) { const sy = +sm[1]; y = mo >= 9 ? sy : sy + 1; } }
        if (!mo || isNaN(y)) { errs.push(`${line}: month or year missing`); return; }
        date = y + '-' + pad(mo) + '-01'; isMonthly = true;
      } else return;
      const time = K.time ? pTime(r[K.time]) : '';
      const notes = K.notes ? String(r[K.notes]).trim().slice(0, 200) : '';
      const observer = K.by ? String(r[K.by]).trim().slice(0, 60) : '';
      const push = (site, v) => {
        const mm = pMm(v); if (mm === null) return;
        if (isNaN(mm) || mm < 0 || mm > 1500) { errs.push(`${line}: ${site} amount not a number (${v})`); return; }
        out.push({ site: String(site).trim().slice(0, 60), date, time, mm: Math.round(mm * 10) / 10, notes, monthly: isMonthly, observer });
      };
      if (K.site) { if (String(r[K.site]).trim() === '') return; push(r[K.site], r[K.mm]); }
      else wide.forEach(c => push(c, r[c]));
    });
  }
  return { out, errs, used };
}

// ---------- lining up the Imire map image ----------
// pts: [{fx, fy, lat, lng}] — fx/fy = position on the image from the left/top edge (0–1).
// Assumes the map is drawn north-up (true of the Imire map). Returns its edges and how well the points agree.
export function fitMap(pts, aspect) {
  if (!pts || pts.length < 2) return null;
  const lr = (xs, ys) => {
    const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
    let sxx = 0, sxy = 0; for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
    if (sxx < 0.0025) return null; // points too close together in this direction
    const b = sxy / sxx; return { a: my - b * mx, b };
  };
  const X = lr(pts.map(p => p.fx), pts.map(p => p.lng)), Y = lr(pts.map(p => p.fy), pts.map(p => p.lat));
  if (!X || !Y) return { tooClose: true };
  const west = X.a, east = X.a + X.b, north = Y.a, south = Y.a + Y.b;
  const errs = pts.map(p => distM(p, { lat: Y.a + Y.b * p.fy, lng: X.a + X.b * p.fx }));
  const midLat = (north + south) / 2;
  const mW = (east - west) * 111320 * Math.cos(midLat * Math.PI / 180), mH = (north - south) * 110574;
  const ratio = aspect ? (mH / mW) / aspect : 1; // 1 = scale matches across and down
  return { north, south, west, east, maxErr: Math.max(...errs), widthKm: mW / 1000, heightKm: mH / 1000, ratio,
    flipped: !(north > south && east > west) };
}
