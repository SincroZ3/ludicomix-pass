/* ludi-mappatest-ui.js — adatta la barra comandi di /admin/mappatest alla zona attiva.
   - Edificio, Tetti sala, Tetti bassi e Trasparenza (comandi del modello del Palazzetto) si vedono solo nella zona Palazzetto.
   - Nella zona Mariambini i comandi "Ambiente 3D" prendono il loro posto dentro la barra. */
(function () {
  const OLD = ['bld', 'rf', 'rfl', 'trn'];
  const zone = () => { const b = document.querySelector('#zt .ztab.active'); return b && b.firstChild ? String(b.firstChild.textContent).trim().toLowerCase() : ''; };
  const lab = id => { const e = document.getElementById(id); return e ? e.closest('label') : null; };
  function sync() {
    const pal = zone() === 'palazzetto';
    OLD.forEach(id => { const l = lab(id); if (l) l.style.display = pal ? '' : 'none'; });
    const vw = document.getElementById('vw'); if (!vw) return;
    const p = Array.from(vw.children).find(d => d.firstChild && d.firstChild.textContent === 'Ambiente 3D');
    const ref = lab('bld');
    if (!p || !ref || p.dataset.moved) return;
    p.dataset.moved = '1'; p.style.cssText = 'display:contents';
    Array.from(p.children).forEach(c => {
      if (c.tagName === 'LABEL') { c.className = 'mt-chk'; c.style.cssText = ''; c.querySelectorAll('input[type=range]').forEach(i => { i.style.width = ''; }); }
      else c.style.display = 'none';
    });
    ref.parentNode.insertBefore(p, ref);
  }

  /* Barra comandi: inquadrature e Pass/Neutro restano in vista; caselle e cursori vanno in due menu.
     Gli elementi si spostano senza essere ricreati, quindi i loro comandi continuano a funzionare;
     quelli aggiunti dopo da altri moduli (ambiente, taglio...) vengono raccolti al giro successivo. */
  const closeAll = () => document.querySelectorAll('.mt-dd.open').forEach(d => d.classList.remove('open'));
  function organize() {
    const bar = document.querySelector('.mt-bar'); if (!bar) return;
    if (!bar.dataset.org) {
      bar.dataset.org = '1';
      const mk = (key, text) => {
        const wrap = document.createElement('div'); wrap.className = 'mt-dd';
        const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'mt-dd-btn';
        btn.setAttribute('aria-haspopup', 'true'); btn.innerHTML = text + ' <span aria-hidden="true">\u25BE</span>';
        const panel = document.createElement('div'); panel.className = 'mt-dd-panel'; panel.dataset.dd = key;
        btn.onclick = e => { e.stopPropagation(); const open = !wrap.classList.contains('open'); closeAll(); wrap.classList.toggle('open', open); };
        panel.addEventListener('click', e => e.stopPropagation());
        wrap.append(btn, panel); bar.appendChild(wrap);
        return panel;
      };
      mk('layers', 'Livelli'); mk('adjust', 'Regolazioni');
      document.addEventListener('click', closeAll);
      document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAll(); });
    }
    const layers = bar.querySelector('.mt-dd-panel[data-dd="layers"]'), adjust = bar.querySelector('.mt-dd-panel[data-dd="adjust"]');
    Array.from(bar.querySelectorAll('label')).forEach(l => {
      if (l.closest('.mt-dd-panel')) return;
      (l.querySelector('input[type=range]') ? adjust : layers).appendChild(l);
    });
  }

  /* Una sola riga di navigazione: zone a sinistra, ricerca a destra */
  function nav() {
    const zt = document.querySelector('#mt-root #zt'), strip = document.querySelector('#mt-root .mp-strip');
    if (!zt || !strip || zt.parentNode.classList.contains('mp-nav')) return;
    const search = strip.querySelector('.mp-search'); if (!search) return;
    const nv = document.createElement('div'); nv.className = 'mp-nav';
    zt.parentNode.insertBefore(nv, zt); nv.append(zt, search);
  }

  /* Legenda richiudibile sulla mappa */
  function legend() {
    const vw = document.getElementById('vw'), lg = document.getElementById('lg');
    if (!vw || !lg || vw.dataset.leg) return;
    vw.dataset.leg = '1';
    const b = document.createElement('button'); b.type = 'button'; b.className = 'mt-leg-btn'; b.textContent = 'Legenda';
    const set = on => { vw.classList.toggle('mt-leg-open', on); b.setAttribute('aria-expanded', String(on)); try { localStorage.setItem('mt-leg', on ? '1' : '0'); } catch (e) { /* ok */ } };
    b.onclick = () => set(!vw.classList.contains('mt-leg-open'));
    vw.appendChild(b);
    let on = false; try { on = localStorage.getItem('mt-leg') === '1'; } catch (e) { /* ok */ }
    set(on);
  }

  setInterval(() => { sync(); try { organize(); nav(); legend(); } catch (e) { if (window.console) console.warn('[mappatest-ui]', e); } }, 250);
})();
