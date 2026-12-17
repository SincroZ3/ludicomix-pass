// Taverna 3D — gli extra della sala: gatto da accarezzare, bardo con il liuto, taverniere che dà consigli
// e bacheca dei messaggi. Si carica da solo da scene.js: se qualcosa non va, la sala funziona come prima.
import { LuteMusic, playMeow } from './audio.js';

const $ = s => document.querySelector(s);
function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
function btn(cls, text, fn) { const b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }
const STAFF = document.body.dataset.mode === 'staff';
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const fmtDay = d => { const p = d.split('-').map(Number); return new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(p[0], p[1] - 1, p[2])); };
function ago(iso) {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 1) return 'adesso';
  if (m < 60) return m + ' min fa';
  if (m < 1440) return Math.round(m / 60) + (Math.round(m / 60) === 1 ? ' ora fa' : ' ore fa');
  const g = Math.round(m / 1440); return g + (g === 1 ? ' giorno fa' : ' giorni fa');
}

const CSS = `
.tx-tip{position:fixed;z-index:60;pointer-events:none;background:rgba(47,28,16,.95);color:#f8e3b0;border:1px solid #c9972b;border-radius:999px;padding:.3rem .8rem;font:700 .8rem system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.4);white-space:nowrap}
.tx-bubble{position:fixed;z-index:61;pointer-events:none;transform:translate(-50%,-100%);background:#fff8e6;color:#2d1b0e;border:2px solid #5a3a22;border-radius:14px;padding:.25rem .7rem;font:800 .95rem Georgia,serif;box-shadow:0 4px 14px rgba(0,0,0,.4);white-space:nowrap}
.tx-bubble::after{content:"";position:absolute;left:50%;bottom:-8px;width:12px;height:12px;background:#fff8e6;border-right:2px solid #5a3a22;border-bottom:2px solid #5a3a22;transform:translateX(-50%) rotate(45deg)}
dialog.tx-dlg{margin:auto;padding:0;border:3px solid #5a3a22;border-radius:20px;width:min(540px,calc(100% - 20px));max-height:calc(100dvh - 24px);overflow:auto;background:#f6ebd2;color:#2d1b0e;box-shadow:0 14px 40px rgba(0,0,0,.55);font:400 .95rem/1.45 system-ui,sans-serif}
dialog.tx-dlg::backdrop{background:rgba(30,15,5,.7)}
.tx-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:.9rem 1.1rem .7rem;background:#f6ebd2;border-bottom:1px solid #cdb88a}
.tx-head h2{margin:0;font:800 1.2rem Georgia,'Palatino Linotype',serif;color:#2f1c10}
dialog.tx-dlg .tx-x{appearance:none;-webkit-appearance:none;flex:none;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;min-width:0;min-height:0;margin:0;padding:0;border-radius:50%;border:2px solid #c9972b;background:#fff8e6;color:#2f1c10;box-shadow:none;text-shadow:none;line-height:0;cursor:pointer}
dialog.tx-dlg .tx-x svg{display:block;width:18px;height:18px;margin:0;pointer-events:none}
dialog.tx-dlg .tx-x:hover{background:#f3e0b0}
.tx-body{padding:1rem 1.1rem 1.2rem;display:grid;gap:.8rem}
.tx-body p{margin:0}
.tx-note{color:#6b5238;font-size:.88rem}
.tx-say{font:italic 1.02rem Georgia,serif;color:#5a3a22}
.tx-tabs{display:flex;gap:.4rem;flex-wrap:wrap}
.tx-tabs button,.tx-btn{min-height:42px;padding:.45rem 1.1rem;border-radius:999px;border:1px solid #f0d27a;background:linear-gradient(180deg,#8a3a1c,#5f2410);color:#fbe7b5;font:700 .9rem system-ui,sans-serif;cursor:pointer}
.tx-tabs button[aria-pressed="false"],.tx-btn.sec{background:#fff8e6;color:#2f1c10;border-color:#cdb88a}
.tx-btn.small{min-height:34px;padding:.25rem .8rem;font-size:.8rem}
.tx-btn:disabled{opacity:.55;cursor:default}
.tx-steps{margin:0;padding-left:1.2rem;display:grid;gap:.4rem}
.tx-list{list-style:none;margin:0;padding:0;display:grid;gap:.5rem}
.tx-list li{background:#fff8e6;border:1px solid #cdb88a;border-radius:12px;padding:.55rem .8rem;display:grid;gap:.15rem}
.tx-list .row{display:flex;justify-content:space-between;align-items:center;gap:.6rem;flex-wrap:wrap}
.tx-list b{color:#b5471f}
.tx-posts{display:grid;gap:.6rem;max-height:46dvh;overflow:auto;padding:.2rem}
.tx-post{background:#fffdf3;border:1px solid #d9c692;border-radius:6px;padding:.6rem .8rem .5rem;box-shadow:0 3px 8px rgba(60,35,10,.18);position:relative}
.tx-post:nth-child(odd){transform:rotate(-.5deg)}.tx-post:nth-child(even){transform:rotate(.6deg)}
.tx-post::before{content:"";position:absolute;left:50%;top:-6px;width:12px;height:12px;border-radius:50%;background:#b5271f;box-shadow:0 2px 3px rgba(0,0,0,.4);transform:translateX(-50%)}
.tx-post p{margin-top:.15rem;overflow-wrap:anywhere}
.tx-post small{color:#6b5238;display:flex;justify-content:space-between;align-items:center;gap:.5rem;margin-top:.3rem}
.tx-form{display:grid;gap:.5rem;border-top:2px dashed #cdb88a;padding-top:.8rem}
.tx-form input,.tx-form textarea{width:100%;padding:.5rem .7rem;border:1px solid #cdb88a;border-radius:10px;font:inherit;background:#fffdf6;color:#2d1b0e}
.tx-form textarea{min-height:76px;resize:vertical}
.tx-trap{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.tx-err{color:#a52a1f;font-weight:700;font-size:.88rem}
.tx-count{font-size:.78rem;color:#6b5238;text-align:right}
@media (prefers-reduced-motion:reduce){.tx-post{transform:none!important}}
`;

export function initExtras(scene) {
  if (document.getElementById('tx-css')) return;
  const st = el('style'); st.id = 'tx-css'; st.textContent = CSS; document.head.append(st);

  const music = new LuteMusic();
  let resumeMusic = false, lastMeow = 0;

  // ── suggerimento vicino al puntatore ───────────────────────────────────────
  const tip = el('div', 'tx-tip'); tip.hidden = true; document.body.append(tip);
  const LABELS = { cat: 'Accarezza il gatto', bard: 'Ascolta il bardo', keeper: 'Parla con il taverniere', board: 'Leggi la bacheca' };
  scene.onHoverProp = (id, e) => {
    if (!id) { tip.hidden = true; return; }
    tip.textContent = LABELS[id] || ''; tip.hidden = false;
    tip.style.left = Math.min(window.innerWidth - 190, e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 18) + 'px';
  };

  // ── fumetto che segue un punto della sala ──────────────────────────────────
  function bubble(text, anchor, ms = 1700) {
    const room = scene.room; if (!room || !room.anchors || !room.anchors[anchor]) return;
    const b = el('div', 'tx-bubble', text); document.body.append(b);
    const v = room.anchors[anchor].clone(), t0 = performance.now();
    const step = now => {
      const k = (now - t0) / ms;
      if (k >= 1 || !b.isConnected) { b.remove(); return; }
      const p = v.clone().project(scene.camera), r = scene.canvas.getBoundingClientRect();
      b.style.display = p.z > 1 ? 'none' : '';
      b.style.left = (r.left + (p.x + 1) / 2 * r.width) + 'px';
      b.style.top = (r.top + (1 - p.y) / 2 * r.height - 10 - k * 22) + 'px';
      b.style.opacity = k > 0.75 ? String(1 - (k - 0.75) / 0.25) : '1';
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ── finestre ───────────────────────────────────────────────────────────────
  function dialog(id, title) {
    let d = document.getElementById(id);
    if (!d) {
      d = el('dialog', 'tx-dlg'); d.id = id; d.setAttribute('aria-labelledby', id + '-t');
      const head = el('div', 'tx-head'), h = el('h2', '', title); h.id = id + '-t';
      const x = btn('tx-x', '', () => d.close()); x.setAttribute('aria-label', 'Chiudi');
      x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" fill="none"/></svg>';
      head.append(h, x); d.append(head, el('div', 'tx-body')); document.body.append(d);
    }
    const body = d.querySelector('.tx-body'); body.replaceChildren();
    return { dlg: d, body };
  }
  async function getJson(url, opts) {
    const r = await fetch(url, opts); let d = {};
    try { d = await r.json(); } catch (e) { /* risposta non JSON */ }
    if (!r.ok) { const err = new Error(d.error || 'Errore di rete. Riprova.'); err.status = r.status; throw err; }
    return d;
  }

  // ── gatto ──────────────────────────────────────────────────────────────────
  function pet() {
    scene.room.petCat();
    if (performance.now() - lastMeow < 700) return;
    lastMeow = performance.now();
    playMeow(); bubble('MIAO!', 'cat');
  }

  // ── bardo: musica del liuto e, insieme, il crepitio del camino ─────────────
  function toggleBard() {
    if (!music.supported) { bubble('Il tuo browser non riproduce l\u2019audio', 'bard', 2400); return; }
    const on = music.toggle();
    scene.room.setBardPlaying(on);
    if (on) {
      const fire = $('#t-sound');
      if (fire && fire.getAttribute('aria-pressed') !== 'true') fire.click(); // accende anche il camino
      bubble('\u266A \u266B', 'bard', 2000);
    } else bubble('Grazie, grazie!', 'bard', 1600);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (music.on) { music.stop(); scene.room.setBardPlaying(false); resumeMusic = true; } }
    else if (resumeMusic) { resumeMusic = false; music.start(); scene.room.setBardPlaying(true); }
  });

  // ── taverniere: come si usa il sistema e prossime partite ──────────────────
  const GREET = ['Benvenuto, viandante! Cosa ti porto?', 'Siediti pure, c\u2019\u00e8 sempre posto per un avventuriero.', 'Una birra e una buona storia: qui trovi entrambe.', 'Il fuoco \u00e8 acceso e i master sono pronti. Chiedi pure!'];
  async function talk() {
    const { dlg, body } = dialog('tx-keeper', 'Il taverniere');
    const say = el('p', 'tx-say', '\u201c' + GREET[Math.floor(Math.random() * GREET.length)] + '\u201d');
    const tabs = el('div', 'tx-tabs'), view = el('div');
    const bGuide = btn('', 'Come funziona'), bNext = btn('', 'Prossime partite');
    tabs.append(bGuide, bNext); body.append(say, tabs, view);
    let nextData = null;
    const show = which => {
      bGuide.setAttribute('aria-pressed', String(which === 'guide')); bNext.setAttribute('aria-pressed', String(which === 'next'));
      view.replaceChildren(); if (which === 'guide') guide(view); else upcoming(view);
    };
    function guide(box) {
      const ol = el('ol', 'tx-steps');
      [
        'Scegli giorno e fascia oraria dai menu in alto: la sala mostra le partite di quel momento.',
        'Clicca un tavolo per vedere gioco, master e posti liberi.',
        'Premi \u00abIscriviti\u00bb con nome ed email: la tua figurina entra dalla porta e va a sedersi al tavolo.',
        'Da \u00abCambia avatar\u00bb scegli come vuoi apparire: in sala si vedono solo figurine, mai i nomi.',
        'Se non puoi pi\u00f9 venire, riapri il tavolo e annulla l\u2019iscrizione: il posto torna libero.',
        'Prova anche il gatto vicino al fuoco, il bardo nell\u2019angolo e la bacheca sul muro. Il tasto con l\u2019altoparlante accende il camino.',
      ].forEach(t => ol.append(el('li', '', t)));
      box.append(ol);
    }
    async function upcoming(box) {
      box.append(el('p', 'tx-note', 'Cerco sul registro\u2026'));
      try {
        if (!nextData) nextData = await getJson('/taverna-iscrizioni/api/scena', { cache: 'no-store' });
        const now = nextData.now || {};
        const list = (nextData.sessions || []).filter(s => s.status !== 'conclusa' && (s.day > now.day || (s.day === now.day && s.end > (now.time || '')))).slice(0, 6);
        box.replaceChildren();
        if (!list.length) { box.append(el('p', 'tx-note', 'Per ora non ci sono partite in programma. Torna a trovarmi presto!')); return; }
        const ul = el('ul', 'tx-list');
        list.forEach(s => {
          const li = el('li'), top = el('div', 'row');
          top.append(el('b', '', s.system + (s.title ? ' \u00b7 ' + s.title : '')));
          const go = btn('tx-btn small', 'Vai al tavolo', () => {
            dlg.close();
            const fd = $('#f-day'), fs = $('#f-slot');
            if (fd && fs) { fd.value = s.day; fd.dispatchEvent(new Event('change')); fs.value = s.slotId; fs.dispatchEvent(new Event('change')); }
            scene.onPick(s.tableId);
          });
          top.append(go);
          li.append(top, el('span', '', cap(fmtDay(s.day)) + ' \u00b7 ' + s.slotLabel + ' (' + s.start + '\u2013' + s.end + ')'),
            el('small', 'tx-note', s.tableName + ' \u00b7 Master: ' + s.master + ' \u00b7 ' + (s.status === 'in_corso' ? 'partita in corso' : s.free ? (s.free === 1 ? '1 posto libero' : s.free + ' posti liberi') : 'tavolo al completo')));
          ul.append(li);
        });
        box.append(ul);
      } catch (e) { box.replaceChildren(el('p', 'tx-err', e.message || 'Non riesco a leggere il registro. Riprova fra poco.')); }
    }
    show('guide');
    bGuide.onclick = () => show('guide'); bNext.onclick = () => show('next');
    dlg.showModal();
  }

  // ── bacheca ────────────────────────────────────────────────────────────────
  async function openBoard() {
    const { dlg, body } = dialog('tx-board', 'Bacheca della taverna');
    body.append(el('p', 'tx-note', 'Carico i messaggi\u2026'));
    dlg.showModal();
    await renderBoard(body);
  }
  async function renderBoard(body) {
    let items = [], failed = '';
    try { items = (await getJson('/taverna-iscrizioni/api/bacheca', { cache: 'no-store' })).items || []; } catch (e) { failed = e.message; }
    body.replaceChildren();
    body.append(el('p', 'tx-note', 'Lascia un saluto, un invito a giocare o un consiglio. I messaggi sono pubblici: niente indirizzi web e niente dati personali, grazie.'));
    const posts = el('div', 'tx-posts');
    if (failed) posts.append(el('p', 'tx-err', failed));
    else if (!items.length) posts.append(el('p', 'tx-note', 'La bacheca \u00e8 ancora vuota: scrivi tu il primo messaggio!'));
    items.forEach(it => {
      const post = el('div', 'tx-post'); post.append(el('p', '', it.text));
      const meta = el('small'); meta.append(el('span', '', (it.author || 'Un viandante') + ' \u00b7 ' + ago(it.at)));
      if (STAFF) {
        const del = btn('tx-btn small sec', 'Togli', () => {
          if (!del.dataset.sure) { del.dataset.sure = '1'; del.textContent = 'Sicuro? Togli'; setTimeout(() => { del.dataset.sure = ''; del.textContent = 'Togli'; }, 3500); return; }
          del.disabled = true;
          getJson('/taverna/api/bacheca/del', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: it.id }) })
            .then(() => renderBoard(body)).catch(e => { del.disabled = false; del.textContent = e.message; });
        });
        meta.append(del);
      }
      post.append(meta); posts.append(post);
    });
    body.append(posts);
    const form = el('form', 'tx-form'), who = el('input'), msg = el('textarea'), trap = el('div', 'tx-trap'), site = el('input'), count = el('div', 'tx-count', '0 / 200'), err = el('p', 'tx-err'), send = el('button', 'tx-btn', 'Appendi il messaggio');
    who.placeholder = 'Il tuo nome o soprannome (facoltativo)'; who.maxLength = 24; who.setAttribute('aria-label', 'Nome o soprannome'); who.autocomplete = 'nickname';
    msg.placeholder = 'Scrivi qui il tuo messaggio\u2026'; msg.maxLength = 200; msg.required = true; msg.setAttribute('aria-label', 'Messaggio');
    site.name = 'website'; site.tabIndex = -1; site.autocomplete = 'off'; trap.setAttribute('aria-hidden', 'true'); trap.append(site);
    err.hidden = true; send.type = 'submit';
    msg.addEventListener('input', () => { count.textContent = msg.value.length + ' / 200'; });
    form.append(who, msg, count, trap, err, send);
    form.addEventListener('submit', async e => {
      e.preventDefault(); err.hidden = true; send.disabled = true;
      try {
        await getJson('/taverna-iscrizioni/api/bacheca', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ author: who.value, text: msg.value, website: site.value }) });
        await renderBoard(body);
      } catch (ex) { err.textContent = ex.message; err.hidden = false; send.disabled = false; }
    });
    body.append(form);
  }

  scene.onInteract = id => {
    if (id === 'cat') pet(); else if (id === 'bard') toggleBard(); else if (id === 'keeper') talk(); else if (id === 'board') openBoard();
  };
}
