// Taverna 3D — piccole preferenze salvate nel browser del visitatore.
// Niente account e niente dati personali: solo il codice estetico dell'avatar e i codici di
// annullamento delle proprie iscrizioni (per riconoscere "il mio posto" e poterlo liberare).
// Se il browser non permette il salvataggio (navigazione privata, anteprime in sandbox),
// i valori restano in memoria fino alla chiusura della pagina.
const mem = new Map();
let box = null;
try {
  const s = window.localStorage, probe = '__taverna_probe';
  s.setItem(probe, '1'); s.removeItem(probe); box = s;
} catch (e) { box = null; }

export const persistent = !!box;
export function load(key, fallback) {
  try { const raw = box ? box.getItem(key) : mem.get(key); return raw == null ? fallback : JSON.parse(raw); } catch (e) { return fallback; }
}
export function save(key, value) {
  const raw = JSON.stringify(value);
  try { if (box) box.setItem(key, raw); else mem.set(key, raw); } catch (e) { mem.set(key, raw); }
}
export const KEYS = { avatar: 'taverna.avatar.v1', mine: 'taverna.mine.v1' };
