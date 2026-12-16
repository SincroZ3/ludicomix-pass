'use strict';
const $ = selector => document.querySelector(selector);
const key = 'pedine-vaganti-ludoteca-v1'; // chiave del vecchio localStorage (usata solo per l'importazione e le preferenze di vista)
const zone = 'Europe/Rome';
const dateKey = new Intl.DateTimeFormat('sv-SE', {timeZone: zone});
const time = new Intl.DateTimeFormat('it-IT', {timeZone: zone,dateStyle:'short',timeStyle:'medium'});
// ── Dati condivisi (portale Ludicomix) ─────────────────────────────────────────────
// Catalogo e prestiti non stanno più nel localStorage del browser ma nel database del portale,
// così tutte le postazioni vedono gli stessi dati.
//   server = ultimo stato confermato dal server (aggiornato con una sincronizzazione periodica)
//   queue  = operazioni fatte mentre non c'era rete; restano salvate sul dispositivo e vengono
//            inviate appena la connessione torna (il server ricontrolla tutte le regole)
//   state  = server + coda, cioè quello che si vede a schermo (copia "ottimistica")
const base = location.pathname.replace(/[^/]*$/,'');
const queueKey = key + '-coda', cacheKey = key + '-cache';
let server = {games:[],loans:[]};
let state = {games:[],loans:[]};
let rev = 0, synced = false, skew = 0, queuedNote = false;
let queue = [];
const net = {online:true,auth:false};
let recap = null;
try { queue = JSON.parse(localStorage.getItem(queueKey) || '[]'); } catch { queue = []; }
try {
  const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
  if (cached?.server) { server = cached.server; rev = cached.rev || 0; skew = cached.skew || 0; }
} catch { /* nessuna copia locale utilizzabile */ }
const load = () => structuredClone(state);
function applyOp(data,op) {
  const list = op.t === 'game' ? data.games : data.loans;
  const index = list.findIndex(item => item.id === op.id);
  if (op.op === 'del') { if (index >= 0) list.splice(index,1); }
  else if (index >= 0) list[index] = structuredClone(op.data);
  else list.push(structuredClone(op.data));
}
function derive() {
  state = structuredClone(server);
  for (const entry of queue) for (const op of entry.ops) applyOp(state,op);
}
function saveQueue() {
  try { localStorage.setItem(queueKey,JSON.stringify(queue)); }
  catch { notify('Spazio esaurito su questo dispositivo: la coda offline potrebbe non essere salvata.'); }
}
let cacheTimer;
function saveCache() {
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(() => {
    try { localStorage.setItem(cacheKey,JSON.stringify({server,rev,skew})); }
    catch { /* copia troppo grande: la pagina funziona lo stesso, ma non si riapre da offline */ }
  },1000);
}
const nowIso = () => new Date(Date.now() + skew).toISOString();
async function api(path,payload) {
  let response;
  try {
    response = await fetch(base + 'api/' + path,{
      ...(payload === undefined ? {cache:'no-store'} : {method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify(payload)}),
      signal:AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined
    });
  } catch { throw new Error('Connessione assente.'); }
  if (response.status === 401 || response.redirected) throw Object.assign(new Error('Sessione scaduta: accedi di nuovo al portale.'),{auth:true});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'Errore del server (' + response.status + ').'),{status:response.status});
  return data;
}
// Errori che non dipendono dall'operazione (rete, sessione, server in difficoltà): si riprova più tardi.
const retryable = error => !error.status || error.status >= 500;
const hhmm = value => new Intl.DateTimeFormat('it-IT',{timeZone:zone,hour:'2-digit',minute:'2-digit'}).format(new Date(value));
function describeLoan(item,verb) { return verb + ': ' + item.title + (verb === 'Rientro' ? ' da ' : ' a ') + item.first + ' ' + item.last; }
function applyDelta(data,collect) {
  if (!data.full && data.rev < rev) return false;
  if (data.now) skew = Date.parse(data.now) - Date.now();
  if (data.full) server = {games:[],loans:[]};
  for (const item of data.games) {
    const index = server.games.findIndex(entry => entry.id === item.id);
    const old = server.games[index];
    if (collect && !data.full) {
      if (item.deleted) { if (old) collect.push('Eliminato gioco: ' + old.title); }
      else collect.push((old ? 'Modificato gioco: ' : 'Aggiunto gioco: ') + item.data.title);
    }
    if (item.deleted) { if (index >= 0) server.games.splice(index,1); }
    else if (index >= 0) server.games[index] = item.data;
    else server.games.push(item.data);
  }
  for (const item of data.loans) {
    const index = server.loans.findIndex(entry => entry.id === item.id);
    const old = server.loans[index];
    if (collect && !data.full) {
      if (!old) collect.push(describeLoan(item.data,'Prestito') + (item.data.inAt ? ' (già rientrato)' : ''));
      else if (!old.inAt && item.data.inAt) collect.push(describeLoan(item.data,'Rientro'));
    }
    if (index >= 0) server.loans[index] = item.data;
    else server.loans.push(item.data);
  }
  rev = data.rev;
  saveCache();
  derive();
  return data.full || data.games.length > 0 || data.loans.length > 0;
}

// ── Stato della connessione, banner e riepilogo ────────────────────────────────────
function newRecap(since) { return {offlineAt:since,others:[],sent:[],rejected:[]}; }
function updateNetUi() {
  const badge = $('#sync-status');
  const banner = $('#net-banner');
  // testo breve: nell'header c'è poco spazio, i dettagli sono nel banner qui sotto
  let label = 'Online', status = 'ok';
  if (net.auth) { label = 'Accedi'; status = 'error'; }
  else if (!net.online) { label = 'Offline'; status = 'error'; }
  else if (queue.length) { label = 'Invio…'; status = 'wait'; }
  badge.dataset.state = status;
  badge.textContent = label;
  badge.title = net.auth ? 'Sessione scaduta' : !net.online ? 'Offline' + (queue.length ? ' · ' + queue.length + ' operazioni in coda' : '') : queue.length ? 'Invio di ' + queue.length + ' operazioni…' : 'Dati sincronizzati con il portale';
  const show = net.auth || !net.online || queue.length > 0;
  banner.hidden = !show;
  if (!show) return;
  banner.replaceChildren();
  if (net.auth) {
    const link = el('a','accedi al portale'); link.href = '/login'; link.target = '_blank'; link.rel = 'noopener';
    banner.append('Sessione scaduta: ',link,' in un’altra scheda. ' + (queue.length ? 'Le ' + queue.length + ' operazioni in coda restano salvate su questo dispositivo.' : ''));
  } else if (!net.online) {
    banner.textContent = 'Sei offline. Puoi continuare a lavorare' + (queue.length ? ': ' + queue.length + ' operazioni in coda, saranno inviate appena torna la rete.' : '. Le operazioni saranno inviate appena torna la rete.');
  } else banner.textContent = 'Invio delle operazioni in coda…';
}
// Il pannello è un riquadro in basso senza sfondo oscurante: la pagina dietro resta scorrevole e usabile,
// e il suo contenuto lungo scorre dentro il pannello.
function showSheet(title,blocks) {
  const sheet = $('#net-sheet');
  $('#sheet-title').textContent = title;
  $('#sheet-body').replaceChildren(...blocks);
  sheet.hidden = false;
  $('#sheet-body').scrollTop = 0;
  document.body.classList.add('sheet-open');
}
function hideSheet() {
  $('#net-sheet').hidden = true;
  document.body.classList.remove('sheet-open');
}
function listBlock(heading,items,cap = 40) {
  const box = el('section',undefined,'sheet-block');
  box.append(el('h4',heading + ' (' + items.length + ')'));
  const list = el('ul');
  items.slice(0,cap).forEach(text => list.append(el('li',text)));
  if (items.length > cap) list.append(el('li','… e altre ' + (items.length - cap),'muted'));
  box.append(list);
  return box;
}
function goOffline(error) {
  net.auth = !!error?.auth;
  if (net.online) {
    net.online = false;
    recap ||= newRecap(new Date());
    recap.offlineAt ||= new Date();
    showSheet(net.auth ? 'Sessione scaduta' : 'Connessione assente',[
      el('p',net.auth
        ? 'Per continuare a inviare i dati devi accedere di nuovo al portale (si apre in un’altra scheda, non chiudere questa).'
        : 'Puoi continuare a lavorare: prestiti, rientri e modifiche al catalogo restano salvati su questo dispositivo e saranno inviati appena torna la connessione.'),
      el('p','Se nel frattempo un’altra postazione cambia la situazione (per esempio presta l’ultima copia di un gioco), l’operazione in conflitto verrà rifiutata e te lo diremo nel riepilogo.','muted')
    ]);
  }
  updateNetUi();
}
function showRecap() {
  const r = recap;
  recap = null;
  if (!r || !(r.sent.length || r.rejected.length || r.others.length)) {
    if (r?.offlineAt) notify('Connessione ripristinata.');
    return;
  }
  const blocks = [];
  // l'inizio è la prima operazione fatta offline, anche se la pagina è stata ricaricata nel frattempo
  const starts = [...r.sent.map(entry => entry.at),...r.rejected.map(item => item.entry.at)].map(at => Date.parse(at));
  if (r.offlineAt) starts.push(r.offlineAt.getTime());
  if (starts.length) {
    const start = Math.min(...starts);
    const minutes = Math.max(1,Math.round((Date.now() - start) / 60000));
    blocks.push(el('p','Offline dalle ' + hhmm(start) + ' alle ' + hhmm(Date.now()) + ' (circa ' + minutes + ' min).','muted'));
  }
  blocks.push(el('p',r.rejected.length ? 'Alcune operazioni non sono state accettate: controlla l’elenco.' : 'Tutte le tue operazioni sono state inviate.'));
  if (r.sent.length) blocks.push(listBlock('Inviate',r.sent.flatMap(entry => entry.labels.map(label => hhmm(entry.at) + ' · ' + label))));
  if (r.rejected.length) {
    const box = listBlock('Non accettate',r.rejected.flatMap(item => item.entry.labels.map(label => hhmm(item.entry.at) + ' · ' + label + ' → ' + item.reason)));
    box.classList.add('sheet-warn');
    blocks.push(box);
  }
  if (r.others.length) blocks.push(listBlock('Successo nel frattempo dalle altre postazioni',r.others));
  showSheet(r.rejected.length ? 'Connessione ripristinata: da controllare' : 'Connessione ripristinata',blocks);
}
function opLabels(ops,before) {
  const names = {game:'giochi',loan:'movimenti'};
  const labels = ops.map(op => {
    if (op.t === 'game' && op.op === 'del') return 'Eliminato gioco: ' + (before.games.find(item => item.id === op.id)?.title || '');
    if (op.t === 'game') return (before.games.some(item => item.id === op.id) ? 'Modificato gioco: ' : 'Aggiunto gioco: ') + op.data.title;
    return describeLoan(op.data,before.loans.some(item => item.id === op.id) ? 'Rientro' : 'Prestito');
  });
  return labels.length > 4 ? [labels.length + ' ' + names[ops[0].t] + ': ' + labels.slice(0,3).join(', ') + '…'] : labels;
}

// ── Sincronizzazione ───────────────────────────────────────────────────────────────
async function flush() {
  if (!queue.length) return;
  const run = async () => {
    recap ||= newRecap(null);
    while (queue.length) {
      const entry = queue[0];
      try {
        applyDelta(await api('commit',{ops:entry.ops,since:rev,at:entry.at,offline:true}));
        recap.sent.push(entry);
      } catch (error) {
        if (retryable(error)) throw error;
        recap.rejected.push({entry,reason:error.message});
      }
      queue.shift();
      saveQueue();
      updateNetUi();
    }
  };
  // un solo invio alla volta anche con più schede aperte sullo stesso dispositivo
  if (navigator.locks) await navigator.locks.request(key + '-flush',{ifAvailable:true},lock => lock ? run() : undefined);
  else await run();
}
async function sync() {
  try {
    const wasOffline = !net.online;
    if (wasOffline || queue.length) recap ||= newRecap(null);
    const changed = applyDelta(await api('state?since=' + rev),wasOffline ? recap.others : undefined);
    net.online = true; net.auth = false;
    await flush();
    updateNetUi();
    if (!queue.length && recap) showRecap();
    if (changed || wasOffline || !synced) { synced = true; render(); }
  } catch (error) {
    if (retryable(error)) goOffline(error);
    else updateNetUi();
  }
}
let editId, oldImage, noticeTimer, formVersion = 0;
const xmlDetails = new Map();
let catalog = [], selected = new Set();
const loan = $('#loan');
const gameForm = $('#game-form');
const bggDialog = $('#bgg-dialog');

function el(tag, value, className) {
  const item = document.createElement(tag);
  if (value !== undefined) item.textContent = value;
  if (className) item.className = className;
  return item;
}
function button(label, action, secondary = true) {
  const item = el('button', label, secondary ? 'secondary' : '');
  item.type = 'button';
  item.onclick = action;
  return item;
}
function notify(text) {
  if (queuedNote) { text += ' In coda: sarà inviato appena torna la connessione.'; queuedNote = false; }
  const message = $('#message');
  const dialog = document.querySelector('dialog[open]');
  (dialog || document.body).append(message);
  message.textContent = text;
  message.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { message.hidden = true; }, 5000);
}
function diffState(before,next) {
  const ops = [];
  for (const [list,type] of [['games','game'],['loans','loan']]) {
    const old = new Map(before[list].map(item => [item.id,JSON.stringify(item)]));
    const seen = new Set();
    for (const item of next[list]) {
      seen.add(item.id);
      if (old.get(item.id) !== JSON.stringify(item)) ops.push({t:type,op:'put',id:item.id,data:item});
    }
    for (const id of old.keys()) if (!seen.has(id)) ops.push({t:type,op:'del',id});
  }
  return ops;
}
function change(mutator) {
  const commit = async () => {
    queuedNote = false;
    if (net.online) await sync(); // allinea i dati e svuota la coda prima di aggiungere altro
    const next = load();
    mutator(next);
    const ops = diffState(state,next);
    if (!ops.length) return;
    const entry = {id:crypto.randomUUID(),at:nowIso(),labels:opLabels(ops,state),ops};
    if (net.online && !queue.length) {
      try {
        applyDelta(await api('commit',{ops,since:rev,at:entry.at}));
        updateNetUi();
        render();
        return;
      } catch (error) {
        if (!retryable(error)) { await sync(); throw error; }
        // Rete assente o server in difficoltà: l'operazione potrebbe essere già arrivata, ma i comandi sono
        // ripetibili senza effetti doppi, quindi la mettiamo in coda e verrà riconfermata.
        goOffline(error);
      }
    }
    queue.push(entry);
    saveQueue();
    derive();
    queuedNote = true;
    updateNetUi();
    render();
  };
  return navigator.locks ? navigator.locks.request(key,commit) : commit();
}
function free(game, data = state) {
  return game.copies - data.loans.filter(item => item.gameId === game.id && !item.inAt).length;
}
function requireValue(value, message) {
  if (!value) throw new Error(message);
}
function metrics(container, entries) {
  container.replaceChildren(...entries.map(([label, value]) => {
    const card = el('div', undefined, 'metric');
    card.append(el('span', label), el('strong', value));
    return card;
  }));
}
const ownerDefault = 'Pedine Vaganti';
const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const tokens = value => normalize(value).split(' ').filter(Boolean);
const matchesText = (normalized, words) => words.every(word => normalized.includes(word));
const hasNumber = value => value !== '' && value != null && Number.isFinite(Number(value));
function satisfiesGame(game, filters) {
  const {words,authors,players,minutes,age} = filters;
  const min = game.min || game.max;
  const max = game.max || game.min;
  return matchesText(normalize([game.title,game.genre,game.author,game.publisher,game.owner || ownerDefault,game.explainer].join(' ')),words)
    && matchesText(normalize(game.author),authors)
    && (!players || hasNumber(min) && Number(min) <= Number(players) && Number(max) >= Number(players))
    && (!minutes || hasNumber(game.minutes) && Number(game.minutes) <= Number(minutes))
    && (!age || hasNumber(game.age) && Number(game.age) <= Number(age));
}
function orderGames(items,order) {
  const titleOrder = (a,b) => a.title.localeCompare(b.title,'it');
  if (order === 'added-asc') return items;
  if (order === 'added-desc') return items.reverse();
  if (order !== 'year-asc' && order !== 'year-desc') return items.sort(titleOrder);
  const direction = order === 'year-desc' ? -1 : 1;
  return items.sort((a,b) => {
    const yearA = Number(a.year);
    const yearB = Number(b.year);
    if (!yearA || !yearB) return Number(!yearA) - Number(!yearB) || titleOrder(a,b);
    return (yearA-yearB)*direction || titleOrder(a,b);
  });
}
function gameOwner(game) {
  return game.owner?.trim() || ownerDefault;
}
function refreshOwnerOptions(ownerSelect) {
  const previousOwner = ownerSelect.value;
  const owners = new Map(state.games.map(game => [gameOwner(game).toLocaleLowerCase('it'),gameOwner(game)]));
  const options = [...owners].sort((a,b) => a[1].localeCompare(b[1],'it'));
  ownerSelect.replaceChildren(new Option('Tutti i proprietari',''), ...options.map(([key,label]) => new Option(label,key)));
  ownerSelect.value = owners.has(previousOwner) ? previousOwner : '';
  return ownerSelect.value;
}
function gameCover(source) {
  const placeholder = () => el('div','⚄','placeholder');
  if (!source) return placeholder();
  const img = el('img',undefined,'cover');
  img.alt = '';
  img.loading = 'lazy';
  img.referrerPolicy = 'no-referrer';
  img.onerror = () => img.replaceWith(placeholder());
  img.src = source;
  return img;
}
function refreshGames() {
  const owner = refreshOwnerOptions($('#owner-filter'));
  const filters = {
    words:tokens($('#filter').value), authors:tokens($('#author-filter').value),
    players:$('#players-filter').value, minutes:$('#time-filter').value, age:$('#age-filter').value
  };
  const availability = $('#availability').value;
  const items = state.games.filter(game => {
    const count = free(game);
    return (!owner || gameOwner(game).toLocaleLowerCase('it') === owner) && satisfiesGame(game,filters)
      && (availability !== 'free' || count > 0) && (availability !== 'busy' || count < game.copies);
  });
  $('#games').replaceChildren(...orderGames(items,$('#catalog-sort').value).map(game => {
    const card = el('article', undefined, 'card');
    const count = free(game);
    card.append(gameCover(game.image));
    const title = el('h3',game.title);
    const players = [game.min,game.max].filter(Boolean);
    const range = [...new Set(players)].join('–');
    const details = [game.author,game.publisher,game.genre,range && range + ' gioc.',game.age !== '' && game.age + '+ anni',game.minutes && game.minutes + ' min',game.bggId && 'BGG'].filter(Boolean).join(' · ');
    const controls = el('div',undefined,'actions');
    controls.append(button('Modifica', () => openGame(game)));
    if (count) controls.append(button('Presta', () => focusLoan(game.id), false));
    controls.append(button('Elimina', () => openRemoveGame(game)));
    const info = el('div',undefined,'game-info');
    const heading = el('div',undefined,'game-heading-row');
    heading.append(title);
    if (Number(game.year)) heading.append(el('small',game.year,'game-year'));
    info.append(heading);
    if (details) info.append(el('small',details));
    info.append(el('small','Proprietario: ' + (game.owner || ownerDefault)));
    if (game.explainer) info.append(el('small','Spiega: ' + game.explainer,'game-note'));
    if (game.bggId) {
      const link = el('a','Scheda BGG');
      link.href = 'https://boardgamegeek.com/boardgame/' + encodeURIComponent(game.bggId);
      link.target = '_blank';
      link.rel = 'noopener';
      info.append(link);
    }
    card.append(info,el('span',count + ' / ' + game.copies + ' disponibili','pill ' + (count ? 'free' : 'busy')),controls);
    return card;
  }));
  if (!items.length) $('#games').append(el('p',state.games.length ? 'Nessun gioco corrisponde ai filtri.' : 'Importa i titoli da BGG o aggiungi il primo gioco.','empty'));
}
const removeDialog = $('#remove-dialog');
let gameToRemove;
function openRemoveGame(game) {
  gameToRemove = game.id;
  $('#remove-description').textContent = 'Vuoi eliminare «' + game.title + '» dal catalogo? I movimenti già registrati restano nello storico.';
  removeDialog.showModal();
}
function removeGame(data, id) {
  const index = data.games.findIndex(game => game.id === id);
  requireValue(index >= 0,'Il gioco è già stato eliminato.');
  requireValue(!data.loans.some(item => item.gameId === id && !item.inAt),'Registra il rientro di tutte le copie prima di eliminare il gioco.');
  data.games.splice(index,1);
}
$('#remove-form').onsubmit = async event => {
  event.preventDefault();
  const id = gameToRemove;
  const submit = event.submitter;
  submit.disabled = true;
  try {
    await change(data => removeGame(data,id));
    removeDialog.close();
    notify('Gioco eliminato dal catalogo.');
  } catch (error) { notify(error.message); }
  finally { submit.disabled = false; }
};
const sectionLinks = [...document.querySelectorAll('.section-nav a')];
function showSection(hash = location.hash) {
  const active = sectionLinks.find(link => link.hash === hash) || sectionLinks[0];
  document.body.dataset.section = active.hash.slice(1);
  for (const link of sectionLinks) {
    const selected = link === active;
    $(link.hash).hidden = !selected;
    if (selected) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
}
window.addEventListener('hashchange', () => showSection());
showSection();
function focusLoan(id) {
  if ($('#banco').hidden) {
    history.pushState(null,'','#banco');
    showSection('#banco');
  }
  if (!loan.elements.game.options[1] || loan.elements.game.options[1].value === OTHER_ID) {
    $('#loan-search').focus();
    return;
  }
  loan.scrollIntoView({block:'center'});
  if (id) loan.elements.game.value = id;
  loan.elements[id ? 'first' : 'game'].focus({preventScroll:true});
}
const documentDialog = $('#document-dialog');
function confirmDocument({title,first,last}, returning = false) {
  $('#document-question').textContent = returning
    ? 'Hai riconsegnato il documento a chi ha riportato il gioco?'
    : 'Hai preso un documento di chi ha preso in prestito il gioco?';
  $('#document-game').textContent = title;
  $('#document-person').textContent = first + ' ' + last;
  $('#document-confirm').textContent = returning ? 'Sì, documento riconsegnato' : 'Sì, documento ritirato';
  documentDialog.returnValue = '';
  return new Promise(resolve => {
    documentDialog.addEventListener('close', () => resolve(documentDialog.returnValue === 'confirmed'), {once:true});
    documentDialog.showModal();
  });
}

const loanFilterInputs = ['#loan-search','#loan-author','#loan-players','#loan-time','#loan-age'].map($);
function renderLoanCatalog() {
  const owner = refreshOwnerOptions($('#loan-owner'));
  const [query,author,players,minutes,age] = loanFilterInputs.map(input => input.value);
  const filters = {words:tokens(query),authors:tokens(author),players,minutes,age};
  const items = state.games.filter(game => free(game) > 0
    && (!owner || gameOwner(game).toLocaleLowerCase('it') === owner)
    && satisfiesGame(game,filters));
  const results = $('#loan-games');
  const ordered = orderGames(items,$('#loan-sort').value);
  const flowMode = loanMode === 'flow';
  $('#loan-flow').hidden = !flowMode || !items.length;
  if (!flowMode || !items.length) { setAuto(false); exitFull(); }
  results.hidden = flowMode;
  $('#loan-view').closest('label').hidden = flowMode;
  if (flowMode) renderFlow(ordered);
  const grid = $('#loan-view').value === 'grid';
  results.classList.toggle('loan-grid',grid);
  if (!flowMode) results.replaceChildren(...ordered.map(game => {
    const count = free(game);
    const row = el('li',undefined,'row');
    const info = el('div');
    const availability = count + (count === 1 ? ' copia disponibile' : ' copie disponibili');
    const details = [game.genre?.trim(),availability].filter(Boolean).join(' · ');
    info.append(el('h3',game.title),el('small',details));
    const action = button('Presta', () => focusLoan(game.id), false);
    action.setAttribute('aria-label','Presta ' + game.title);
    if (grid) row.append(gameCover(game.image));
    row.append(info,action);
    return row;
  }));
  else results.replaceChildren();
  const empty = $('#loan-games-empty');
  empty.hidden = items.length > 0;
  const filtered = owner || filters.words.length || filters.authors.length || players || minutes || age;
  empty.textContent = items.length ? '' : filtered
    ? 'Nessun gioco disponibile corrisponde ai filtri.'
    : 'Nessun gioco disponibile per il prestito.';
}
// ── Vista Coverflow dei giochi disponibili ───────────────────────────────────
const modeKey = 'ludosteria-vista-prestiti';
let loanMode = localStorage.getItem(modeKey) === 'list' ? 'list' : 'flow';
let flowGames = [], flowIndex = 0, flowId = null;
let autoOn = false, autoTimer = null;
const AUTO_MS = 3200;
const flowStage = $('#flow-stage');
function flowCover(game) {
  const tile = el('div',undefined,'flow-cover');
  if (game.image) {
    const img = el('img');
    img.alt = ''; img.draggable = false; img.referrerPolicy = 'no-referrer'; img.decoding = 'async';
    img.onerror = () => { img.remove(); tile.classList.add('no-image'); tile.append(el('span',game.title)); };
    // l'immagine viene caricata solo quando la copertina è vicina a quella centrale (vedi setFlowImages)
    img.dataset.src = game.image;
    tile.append(img);
  } else { tile.classList.add('no-image'); tile.append(el('span',game.title)); }
  return tile;
}
// Matrice 3D calcolata a mano: prospettiva con punto di fuga sul bordo inferiore
// della copertina, identica in tutti i browser (Safari compreso).
function flowMatrix(half,x,z,deg) {
  const mul = (A,B) => { const C = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) C[c * 4 + r] += A[k * 4 + r] * B[c * 4 + k]; return C; };
  const T = (tx,ty,tz) => [1,0,0,0, 0,1,0,0, 0,0,1,0, tx,ty,tz,1];
  const a = deg * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
  const R = [cs,0,-sn,0, 0,1,0,0, sn,0,cs,0, 0,0,0,1];
  const P = [1,0,0,0, 0,1,0,0, 0,0,1,-1 / 1100, 0,0,0,1];
  let M = mul(T(0,half,0),mul(P,mul(T(0,-half,0),mul(T(x,0,z),R))));
  return 'matrix3d(' + M.map(v => Math.abs(v) < 1e-9 ? 0 : +v.toFixed(6)).join(',') + ')';
}
// Copertine mostrate attorno a quella centrale, e finestra entro cui tenere caricate le immagini.
// Le immagini BoardGameGeek sono a piena risoluzione: caricarle e decodificarle tutte
// (e due volte, per il riflesso) esauriva la memoria di Safari durante il trascinamento.
const FLOW_VISIBLE = 6, FLOW_UNLOAD = 10;
function setFlowImages(item,on) {
  if (on === null) return;
  for (const img of item.querySelectorAll('img[data-src]')) {
    if (on && !img.getAttribute('src')) img.src = img.dataset.src;
    else if (!on && img.getAttribute('src')) img.removeAttribute('src');
  }
}
function layoutFlow(instant) {
  const items = [...flowStage.children];
  if (!items.length) return;
  // misura su una copertina visibile (quelle lontane sono nascoste e hanno larghezza 0)
  const ref = items[Math.min(flowIndex,items.length - 1)];
  ref.hidden = false;
  const width = ref.offsetWidth || 160;
  const gap = width * .8, step = width * .17, half = (ref.offsetHeight || width) / 2;
  const mat = (x,z,deg) => flowMatrix(half,x,z,deg);
  items.forEach((item,i) => {
    const d = i - flowIndex, a = Math.abs(d), side = Math.sign(d);
    const far = a > FLOW_VISIBLE;
    // oltre la finestra visibile non si tocca più nulla: con centinaia di giochi
    // riscrivere tutto a ogni movimento del mouse saturava Safari
    if (far && item.hidden) { if (a > FLOW_UNLOAD) setFlowImages(item,false); return; }
    setFlowImages(item,a <= FLOW_VISIBLE ? true : a > FLOW_UNLOAD ? false : null);
    item.hidden = far;
    item.style.zIndex = String(100 - a);
    item.style.opacity = String(a === 0 ? 1 : Math.max(.3,1 - (a - 1) * .07));
    item.style.pointerEvents = far ? 'none' : '';
    item.style.transition = instant ? 'none' : '';
    item.style.transform = d === 0
      ? mat(0,130,0)
      : mat(side * (gap + (a - 1) * step),-40,-side * 68);
    item.classList.toggle('current',d === 0);
    item.classList.toggle('left',d < 0);
    item.classList.toggle('right',d > 0);
    item.tabIndex = -1;
    item.setAttribute('aria-hidden',d === 0 ? 'false' : 'true');
  });
  const game = flowGames[flowIndex];
  flowId = game?.id || null;
  if (!game) return;
  const count = free(game);
  $('#flow-title').textContent = game.title;
  $('#flow-details').textContent = [game.genre?.trim(),count + (count === 1 ? ' copia disponibile' : ' copie disponibili')].filter(Boolean).join(' · ');
  $('#flow-count').textContent = (flowIndex + 1) + ' di ' + flowGames.length;
  $('#flow-prev').disabled = flowIndex === 0;
  $('#flow-next').disabled = flowIndex === flowGames.length - 1;
  const scroll = $('#flow-scroll');
  scroll.max = String(Math.max(0,flowGames.length - 1));
  scroll.value = String(flowIndex);
  scroll.disabled = flowGames.length < 2;
  $('#flow-lend').setAttribute('aria-label','Presta ' + game.title);
}
function flowGo(index,instant) {
  const next = Math.max(0,Math.min(flowGames.length - 1,index));
  if (next === flowIndex && !instant) { if (autoOn) scheduleAuto(); return; }
  flowIndex = next;
  layoutFlow(instant);
  if (autoOn) scheduleAuto();
}
function renderFlow(games) {
  const keep = games.findIndex(game => game.id === flowId);
  flowGames = games;
  flowIndex = keep >= 0 ? keep : Math.min(flowIndex,Math.max(0,games.length - 1));
  flowStage.replaceChildren(...games.map((game,i) => {
    const item = el('div',undefined,'flow-item');
    item.setAttribute('role','img');
    item.setAttribute('aria-label',game.title);
    const cover = flowCover(game);
    const reflect = el('div',undefined,'flow-reflect');
    reflect.setAttribute('aria-hidden','true');
    const mirror = cover.cloneNode(true);
    mirror.querySelector('img')?.addEventListener('error',event => event.target.remove());
    reflect.append(mirror);
    item.append(cover,reflect);
    item.onclick = () => {
      if (flowDragged) return;
      if (i === flowIndex) focusLoan(game.id); else flowGo(i);
    };
    return item;
  }));
  layoutFlow(true);
}
let flowDragged = false, flowDrag = null, flowRaf = 0, flowWant = 0;
flowStage.onpointerdown = event => {
  if (event.button > 0) return;
  flowDrag = {x:event.clientX,start:flowIndex,id:event.pointerId};
  flowDragged = false;
};
// un solo aggiornamento per fotogramma, e solo se la copertina centrale cambia davvero
function flowDragTo(index) {
  flowWant = index;
  if (flowRaf) return;
  flowRaf = requestAnimationFrame(() => {
    flowRaf = 0;
    if (flowDrag) flowGo(flowWant);
  });
}
flowStage.onpointermove = event => {
  if (!flowDrag || event.pointerId !== flowDrag.id) return;
  const dx = event.clientX - flowDrag.x;
  if (!flowDragged && Math.abs(dx) > 8) {
    flowDragged = true;
    flowStage.classList.add('dragging');
    try { flowStage.setPointerCapture(flowDrag.id); } catch { /* non essenziale */ }
  }
  if (flowDragged) flowDragTo(flowDrag.start - Math.round(dx / 40));
};
const endDrag = () => {
  if (flowRaf) { cancelAnimationFrame(flowRaf); flowRaf = 0; if (flowDrag && flowDragged) flowGo(flowWant); }
  flowDrag = null;
  flowStage.classList.remove('dragging');
  setTimeout(() => { flowDragged = false; },0);
};
flowStage.onpointerup = endDrag;
flowStage.onpointercancel = endDrag;
flowStage.onlostpointercapture = endDrag;
// niente trascinamento nativo né selezione di testo con il mouse
flowStage.addEventListener('dragstart',event => event.preventDefault());
flowStage.addEventListener('selectstart',event => event.preventDefault());
flowStage.onkeydown = event => {
  const keys = {ArrowLeft:flowIndex - 1,ArrowRight:flowIndex + 1,Home:0,End:flowGames.length - 1};
  if (event.key in keys) { event.preventDefault(); flowGo(keys[event.key]); }
  else if ((event.key === 'Enter' || event.key === ' ') && flowGames[flowIndex]) { event.preventDefault(); focusLoan(flowGames[flowIndex].id); }
};
$('#flow-scroll').oninput = event => { if (!spinning) flowGo(Number(event.target.value)); };
$('#flow-prev').onclick = () => flowGo(flowIndex - 1);
$('#flow-next').onclick = () => flowGo(flowIndex + 1);
$('#flow-lend').onclick = () => { if (flowGames[flowIndex]) { exitFull(); focusLoan(flowGames[flowIndex].id); } };

// Carosello automatico: scorre i giochi a intervalli regolari e ricomincia dal primo.
// Un intervento manuale (trascinamento, frecce, cursore) fa ripartire il conto alla rovescia.
function scheduleAuto() {
  clearTimeout(autoTimer);
  if (!autoOn) return;
  autoTimer = setTimeout(() => {
    if (!autoOn) return;
    if (spinning || document.hidden || flowGames.length < 2) { scheduleAuto(); return; }
    flowGo(flowIndex >= flowGames.length - 1 ? 0 : flowIndex + 1);
  },AUTO_MS);
}
function setAuto(on) {
  autoOn = !!on && flowGames.length > 1;
  clearTimeout(autoTimer);
  const btn = $('#flow-auto');
  btn.setAttribute('aria-pressed',String(autoOn));
  btn.setAttribute('aria-label',autoOn ? 'Metti in pausa il carosello automatico' : 'Avvia il carosello automatico');
  btn.title = autoOn ? 'Pausa' : 'Carosello automatico';
  if (autoOn) scheduleAuto();
}
$('#flow-auto').onclick = () => setAuto(!autoOn);

// Schermo intero: usa l'API del browser quando c'è, altrimenti (iPhone) riempie la finestra
const flowWrap = $('#loan-flow');
const nativeFull = flowWrap.requestFullscreen ? () => flowWrap.requestFullscreen() : flowWrap.webkitRequestFullscreen ? () => flowWrap.webkitRequestFullscreen() : null;
const fullElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
function syncFull(on) {
  flowWrap.classList.toggle('is-full',on);
  document.body.classList.toggle('flow-full-open',on);
  const btn = $('#flow-full');
  btn.setAttribute('aria-pressed',String(on));
  btn.setAttribute('aria-label',on ? 'Esci da schermo intero' : 'Schermo intero');
  btn.title = on ? 'Esci da schermo intero' : 'Schermo intero';
  requestAnimationFrame(() => { layoutFlow(true); requestAnimationFrame(() => layoutFlow(true)); });
}
async function enterFull() {
  syncFull(true);
  if (nativeFull) { try { await nativeFull(); } catch { /* resta il riempimento della finestra */ } }
}
function exitFull() {
  if (!flowWrap.classList.contains('is-full')) return;
  if (fullElement()) { try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch { /* ignora */ } }
  syncFull(false);
}
$('#flow-full').onclick = () => { if (flowWrap.classList.contains('is-full')) exitFull(); else enterFull(); };
const onFullChange = () => { if (!fullElement() && flowWrap.classList.contains('is-full') && flowWrap.dataset.native === '1') { flowWrap.dataset.native = ''; syncFull(false); } else if (fullElement() === flowWrap) flowWrap.dataset.native = '1'; };
document.addEventListener('fullscreenchange',onFullChange);
document.addEventListener('webkitfullscreenchange',onFullChange);
document.addEventListener('keydown',event => { if (event.key === 'Escape' && flowWrap.classList.contains('is-full') && !fullElement()) exitFull(); });
// Gioco casuale: la vista sfoglia alcune copertine a caso, rallenta e si ferma su un gioco da proporre
let spinning = false;
const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
$('#flow-random').onclick = async () => {
  if (spinning || !flowGames.length) return;
  const total = flowGames.length;
  const target = Math.floor(Math.random() * total);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  spinning = true;
  flowStage.classList.add('spinning');
  for (const id of ['#flow-random','#flow-lend','#flow-prev','#flow-next','#flow-scroll']) $(id).disabled = true;
  try {
    if (total > 1 && !reduce) {
      const delays = [110,120,135,155,185,225,290,380,500];
      let last = flowIndex;
      for (let step = 0; step < delays.length; step++) {
        let next;
        if (step === delays.length - 1) next = target;
        else do { next = Math.floor(Math.random() * total); } while (total > 2 && next === last);
        flowGo(next);
        last = next;
        await wait(delays[step]);
      }
    } else flowGo(target);
    await wait(reduce ? 0 : 350);
    const current = flowStage.querySelector('.flow-item.current');
    if (current) { current.classList.add('picked'); setTimeout(() => current.classList.remove('picked'),1400); }
    notify('Proposta: ' + (flowGames[flowIndex]?.title || ''));
  } finally {
    spinning = false;
    flowStage.classList.remove('spinning');
    $('#flow-random').disabled = false;
    $('#flow-lend').disabled = false;
    layoutFlow();
  }
};
window.addEventListener('resize',() => { if (loanMode === 'flow') layoutFlow(true); });
for (const choice of document.querySelectorAll('.view-switch button')) {
  choice.onclick = () => {
    loanMode = choice.dataset.mode;
    try { localStorage.setItem(modeKey,loanMode); } catch { /* preferenza non salvata */ }
    syncSwitch();
    renderLoanCatalog();
  };
}
function syncSwitch() {
  for (const choice of document.querySelectorAll('.view-switch button')) choice.setAttribute('aria-pressed',String(choice.dataset.mode === loanMode));
}
syncSwitch();

for (const input of loanFilterInputs) input.oninput = renderLoanCatalog;
for (const id of ['#loan-owner','#loan-sort','#loan-view']) $(id).onchange = renderLoanCatalog;
$('#loan-reset').onclick = () => {
  for (const input of loanFilterInputs) input.value = '';
  $('#loan-owner').value = '';
  renderLoanCatalog();
};

const OTHER_ID = '__altro__';
function toggleOther() {
  const other = loan.elements.game.value === OTHER_ID;
  $('#loan-other-label').hidden = !other;
  loan.elements.other.required = other;
  if (!other) loan.elements.other.value = '';
}
loan.elements.game.onchange = () => {
  toggleOther();
  if (loan.elements.game.value === OTHER_ID) loan.elements.other.focus({preventScroll:true});
};
function render() {
  const active = state.loans.filter(item => !item.inAt).sort((a,b) => b.outAt.localeCompare(a.outAt));
  const todayCount = state.loans.filter(item => dateKey.format(new Date(item.outAt)) === dateKey.format()).length;
  metrics($('#metrics'),[['Titoli in ludoteca',state.games.length],['Copie disponibili',state.games.reduce((sum,game) => sum + free(game),0)],['Prestiti in corso',active.length],['Prestiti oggi',todayCount]]);
  $('#active-count').textContent = active.length;
  const select = loan.elements.game;
  const previous = select.value;
  const available = state.games.filter(game => free(game) > 0).sort((a,b) => a.title.localeCompare(b.title,'it'));
  const prompt = new Option(available.length ? 'Seleziona un gioco' : 'Nessun gioco disponibile','');
  prompt.disabled = true;
  select.replaceChildren(prompt,...available.map(game => new Option(game.title + ' · ' + free(game) + ' disponibili',game.id)),new Option('Non categorizzato - altro',OTHER_ID));
  select.value = previous === OTHER_ID || available.some(game => game.id === previous) ? previous : '';
  toggleOther();
  $('#active').replaceChildren(...active.map(item => {
    const row = el('div',undefined,'row');
    const info = el('div');
    info.append(el('h3',item.title),el('small',item.first + ' ' + item.last + ' · ' + time.format(new Date(item.outAt)) + (item.gameId === OTHER_ID ? ' · non in elenco' : '')));
    row.append(info, button('Registra rientro', async () => {
      try {
        if (!await confirmDocument(item,true)) return;
        await change(data => {
          const record = data.loans.find(entry => entry.id === item.id);
          requireValue(record && !record.inAt,'Rientro già registrato.');
          record.inAt = new Date().toISOString();
        });
        notify('Rientro registrato.');
      } catch (error) { notify(error.message); }
    }));
    return row;
  }));
  if (!active.length) $('#active').append(el('p','Nessun prestito in corso.','empty'));
  renderLoanCatalog();
  refreshGames();
  renderStats();
}
function dailyReport(day) {
  const onDay = value => value && dateKey.format(new Date(value)) === day;
  const out = state.loans.filter(item => onDay(item.outAt));
  const returned = state.loans.filter(item => onDay(item.inAt));
  const unique = new Set(out.map(item => item.first.toLowerCase() + '\u0000' + item.last.toLowerCase()));
  const durations = returned.map(item => new Date(item.inAt) - new Date(item.outAt));
  const totals = [['Prestiti',out.length],['Rientri',returned.length],['Persone servite',unique.size],['Durata media rientri',durations.length ? Math.round(durations.reduce((a,b) => a+b,0)/durations.length/60000) + ' min' : '—']];
  const counts = new Map();
  out.forEach(item => {
    const key = item.gameId === OTHER_ID ? OTHER_ID + item.title.trim().toLowerCase() : item.gameId;
    const group = counts.get(key) || {title:item.title,count:0};
    group.count++;
    counts.set(key,group);
  });
  const leaders = [...counts.values()].sort((a,b) => b.count-a.count || a.title.localeCompare(b.title,'it')).slice(0,5);
  const entries = [...out.map(item => [item,item.outAt,'Prestito']),...returned.map(item => [item,item.inAt,'Rientro'])].sort((a,b) => b[1].localeCompare(a[1]));
  return {totals,leaders,entries};
}
function renderStats() {
  const {totals,leaders,entries} = dailyReport($('#day').value);
  metrics($('#stats'),totals);
  $('#ranking').replaceChildren();
  if (leaders.length) $('#ranking').append(el('strong','Più prestati'),el('p',leaders.map(item => item.title + ' (' + item.count + ')').join(' · ')));
  const table = el('table');
  const header = table.createTHead().insertRow();
  ['Data e ora','Movimento','Gioco','Nome','Cognome'].forEach(label => header.append(el('th',label)));
  const body = table.createTBody();
  entries.forEach(([item,when,action]) => {
    const row = body.insertRow();
    [time.format(new Date(when)),action,item.title,item.first,item.last].forEach(value => row.append(el('td',value)));
  });
  $('#log').replaceChildren(entries.length ? table : el('p','Nessun movimento per questa data.','empty'));
}
loan.onsubmit = async event => {
  event.preventDefault();
  const fields = new FormData(loan);
  const first = fields.get('first').trim();
  const last = fields.get('last').trim();
  try {
    requireValue(first && last,'Inserisci nome e cognome.');
    const gameId = fields.get('game');
    if (gameId === OTHER_ID) {
      const name = fields.get('other').trim();
      requireValue(name,'Inserisci il nome del gioco.');
      if (!await confirmDocument({title:name,first,last})) return;
      await change(data => {
        data.loans.push({id:crypto.randomUUID(),gameId:OTHER_ID,title:name,uncategorized:true,first,last,outAt:new Date().toISOString(),inAt:null});
      });
    } else {
      const chosen = state.games.find(game => game.id === gameId);
      requireValue(chosen && free(chosen) > 0,'Il gioco non ha copie disponibili.');
      if (!await confirmDocument({title:chosen.title,first,last})) return;
      await change(data => {
        const game = data.games.find(item => item.id === gameId);
        requireValue(game && free(game,data) > 0,'Il gioco non ha copie disponibili.');
        data.loans.push({id:crypto.randomUUID(),gameId:game.id,title:game.title,first,last,outAt:new Date().toISOString(),inAt:null});
      });
    }
    loan.reset();
    loan.elements.game.value = '';
    toggleOther();
    notify('Prestito registrato.');
  } catch (error) { notify(error.message); }
};
function openGame(game) {
  formVersion++;
  gameForm.reset();
  editId = game?.id;
  oldImage = game?.image || '';
  $('#game-heading').textContent = game ? 'Modifica gioco' : 'Aggiungi gioco';
  if (game) {
    for (const field of ['title','genre','min','max','age','minutes','copies','author','publisher','bggId','owner','explainer','year']) gameForm.elements[field].value = game[field] || (field === 'owner' ? ownerDefault : '');
    if (oldImage.startsWith('https:')) gameForm.elements.image.value = oldImage;
  }
  $('#game-dialog').showModal();
}
async function resizeImage(file) {
  requireValue(['image/png','image/jpeg','image/webp','image/gif'].includes(file.type) && file.size <= 15000000,'Carica un’immagine supportata fino a 15 MB.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1,420/Math.max(bitmap.width,bitmap.height));
  const canvas = el('canvas');
  canvas.width = Math.max(1,Math.round(bitmap.width*scale));
  canvas.height = Math.max(1,Math.round(bitmap.height*scale));
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/webp',.78);
}
gameForm.onsubmit = async event => {
  event.preventDefault();
  const submit = gameForm.querySelector('button:not([type=button])');
  const fields = new FormData(gameForm);
  const game = Object.fromEntries(['title','genre','min','max','age','minutes','image','author','publisher','bggId','owner','explainer','year'].map(field => [field,fields.get(field).trim()]));
  const id = editId;
  const file = fields.get('upload');
  submit.disabled = true;
  try {
    requireValue(game.title,'Inserisci il titolo.');
    requireValue(!game.min || !game.max || Number(game.min) <= Number(game.max),'Il massimo deve essere almeno pari al minimo.');
    game.copies = Number(fields.get('copies'));
    game.owner ||= ownerDefault;
    if (file.size) game.image = await resizeImage(file);
    else if (!game.image && oldImage.startsWith('data:')) game.image = oldImage;
    await change(data => {
      const existing = data.games.find(item => item.id === id);
      requireValue(!game.bggId || !data.games.some(item => item.id !== id && item.bggId === game.bggId),'Questo ID BGG è già presente nella ludoteca.');
      if (!id) return data.games.push({...game,id:crypto.randomUUID()});
      requireValue(existing && game.copies >= existing.copies-free(existing,data),'Il numero di copie è inferiore ai prestiti in corso.');
      Object.assign(existing,game);
    });
    $('#game-dialog').close();
    notify('Gioco salvato.');
  } catch (error) { notify(error.message); }
  finally { submit.disabled = false; }
};
function csvRows(raw) {
  const csv = raw.replace(/^\uFEFF/,'');
  const delimiter = csv.split(/\r?\n/,1)[0].includes(',') ? ',' : ';';
  let row = [], field = '', quoted = false;
  const rows = [];
  for (let i=0;i<csv.length;i++) {
    const char = csv[i];
    if (char === '"') {
      if (quoted && csv[i+1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && (char === delimiter || char === '\n' || char === '\r')) {
      row.push(field);
      field = '';
      if (char !== delimiter) {
        if (row.some(Boolean)) rows.push(row);
        row = [];
        if (char === '\r' && csv[i+1] === '\n') i++;
      }
    } else field += char;
  }
  requireValue(!quoted,'Il CSV contiene un campo tra virgolette incompleto.');
  if (row.length || field) rows.push([...row,field]);
  return rows;
}
function parseCatalog(raw) {
  const [header,...rows] = csvRows(raw);
  requireValue(header?.length,'Il file è vuoto.');
  const columns = header.map(name => name.trim().toLowerCase().replace(/[^a-z0-9]/g,''));
  const column = (...names) => names.map(name => columns.indexOf(name)).find(index => index >= 0);
  const title = column('objectname','name','title');
  const id = column('objectid','bggid','id');
  requireValue(title !== undefined && id !== undefined,'Il CSV deve contenere titolo e ID BoardGameGeek.');
  const author = column('boardgamedesigner','designer','designers','author');
  const publisher = column('boardgamepublisher','publisher','publishers');
  const genre = column('boardgamecategory','categories','category','genre');
  const min = column('minplayers'), max = column('maxplayers'), age = column('minage','age');
  const minutes = column('playingtime','maxplaytime');
  const image = column('image','thumbnail','imageurl');
  const year = column('yearpublished');
  const subtype = column('objecttype','type','subtype');
  const list = new Map();
  const number = value => /^\d+$/.test(value || '') ? value : '';
  for (const row of rows) {
    const bggId = row[id]?.trim();
    const name = row[title]?.trim();
    if (!name || !/^\d+$/.test(bggId || '') || (row[subtype] && !['boardgame','boardgameexpansion','thing','standalone','expansion'].includes(row[subtype].toLowerCase()))) continue;
    list.set(bggId,{bggId,title:name,search:normalize(name),author:row[author] || '',publisher:row[publisher] || '',genre:row[genre] || '',min:number(row[min]),max:number(row[max]),age:number(row[age]),minutes:number(row[minutes]),image:/^https:\/\//i.test(row[image] || '') ? row[image] : '',year:/^-?\d+$/.test(row[year] || '') ? row[year] : '',copies:1});
  }
  requireValue(list.size,'Nessun gioco valido trovato nel CSV.');
  return [...list.values()];
}
function showCatalog() {
  const existing = new Set(state.games.map(item => item.bggId));
  const query = tokens($('#bgg-query').value);
  let count = 0;
  const visible = [];
  for (const item of catalog) {
    if (!matchesText(item.search,query) && item.bggId !== query.join(' ')) continue;
    count++;
    if (visible.length < 60) visible.push(item);
  }
  $('#bgg-list').replaceChildren(...visible.map(item => {
    const label = el('label');
    const check = el('input');
    check.type = 'checkbox';
    check.disabled = existing.has(item.bggId);
    check.checked = check.disabled || selected.has(item.bggId);
    check.onchange = () => {
      if (check.checked) selected.add(item.bggId);
      else selected.delete(item.bggId);
      refreshImport();
    };
    label.append(check,el('span',item.title + (item.year ? ' (' + item.year + ')' : '') + (check.disabled ? ' · Già in ludoteca' : '')));
    return label;
  }));
  function refreshImport() {
    $('#bgg-info').textContent = catalog.length ? count.toLocaleString('it-IT') + ' risultati' + (count > 60 ? ' · primi 60, affina la ricerca' : '') + ' · ' + selected.size + ' selezionati' : '';
    $('#bgg-import').disabled = !selected.size;
  }
  refreshImport();
}
let importRequest = 0;
$('#bgg-file').onchange = async event => {
  const request = ++importRequest;
  catalog = [];
  selected.clear();
  $('#bgg-query').disabled = true;
  showCatalog();
  const file = event.target.files[0];
  if (!file) return;
  $('#bgg-info').textContent = 'Lettura del catalogo…';
  try {
    const parsed = parseCatalog(await file.text());
    if (request !== importRequest) return;
    catalog = parsed;
    $('#bgg-query').disabled = false;
    $('#bgg-query').value = '';
    showCatalog();
  } catch (error) {
    if (request === importRequest) $('#bgg-info').textContent = error.message;
  }
};
const metadataFields = ['year','genre','author','publisher','min','max','age','minutes','image'];
function parseGameXml(raw) {
  const doc = new DOMParser().parseFromString(raw,'application/xml');
  requireValue(doc.documentElement.localName === 'items' && !doc.querySelector('parsererror'),'Usa un file XML BGG di tipo Thing.');
  const result = new Map();
  for (const item of doc.querySelectorAll('items > item')) {
    const id = item.getAttribute('id');
    if (!/^[1-9]\d{0,8}$/.test(id || '')) continue;
    const attr = selector => item.querySelector(selector)?.getAttribute('value') || '';
    const number = selector => /^[1-9]\d*$/.test(attr(selector)) ? attr(selector) : '';
    const links = type => [...new Set([...item.querySelectorAll('link[type="' + type + '"]')].map(link => link.getAttribute('value')).filter(Boolean))].join(', ');
    const image = (item.querySelector('image')?.textContent || item.querySelector('thumbnail')?.textContent || '').trim();
    result.set(id,{
      bggId:id,year:/^-?\d+$/.test(attr('yearpublished')) ? attr('yearpublished') : '',title:attr('name[type="primary"]') || attr('name'),
      genre:links('boardgamecategory'),author:links('boardgamedesigner'),publisher:links('boardgamepublisher'),
      min:number('minplayers'),max:number('maxplayers'),age:number('minage'),
      minutes:number('playingtime') || number('maxplaytime'),
      image:/^https:\/\//i.test(image) ? image : ''
    });
  }
  requireValue(result.size,'Il file XML non contiene schede di giochi.');
  return result;
}
async function requestDetails(ids) {
  for (let offset=0;offset<ids.length;offset+=20) {
    const batch = ids.slice(offset,offset+20);
    const response = await fetch('api/bgg?id=' + batch.join(','));
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || 'Dettagli BGG temporaneamente indisponibili.');
    }
    for (const [id,game] of parseGameXml(await response.text())) xmlDetails.set(id,game);
  }
}
function fillGameForm(info) {
  for (const field of ['title','bggId',...metadataFields]) {
    const input = gameForm.elements[field];
    if (!input.value.trim() && info[field] && (field !== 'image' || !oldImage)) input.value = info[field];
  }
}
$('#bgg-fill').onclick = async function () {
  const id = gameForm.elements.bggId.value.trim();
  if (!/^[1-9]\d{0,8}$/.test(id)) return notify('Inserisci l’ID che trovi nella URL della scheda BoardGameGeek.');
  const version = formVersion;
  this.disabled = true;
  try {
    if (!xmlDetails.has(id)) await requestDetails([id]);
    const info = xmlDetails.get(id);
    requireValue(info,'BoardGameGeek non ha restituito questa scheda.');
    if (version === formVersion && $('#game-dialog').open && gameForm.elements.bggId.value.trim() === id) {
      fillGameForm(info);
      notify('Scheda compilata con i dati disponibili.');
    }
  } catch (error) { notify(error.message); }
  finally { this.disabled = false; }
};
$('#bgg-game-xml').onchange = async function () {
  const file = this.files[0];
  const version = formVersion;
  if (!file) return;
  try {
    const parsed = parseGameXml(await file.text());
    if (version !== formVersion || !$('#game-dialog').open) return;
    const id = gameForm.elements.bggId.value.trim();
    const info = id ? parsed.get(id) : parsed.size === 1 ? parsed.values().next().value : null;
    requireValue(info,'Indica l’ID BGG corrispondente alla scheda nel file XML.');
    fillGameForm(info);
    notify('Dettagli XML importati.');
  } catch (error) { notify(error.message); }
  finally { this.value = ''; }
};
$('#bgg-xml').onchange = async function () {
  const file = this.files[0];
  if (!file) return;
  try {
    const parsed = parseGameXml(await file.text());
    for (const [id,game] of parsed) xmlDetails.set(id,game);
    $('#bgg-xml-info').textContent = parsed.size + ' schede caricate. Seleziona i titoli da aggiungere.';
  } catch (error) { $('#bgg-xml-info').textContent = error.message; }
  finally { this.value = ''; }
};
$('#bgg-import').onclick = async function () {
  const choices = catalog.filter(item => selected.has(item.bggId));
  if (!choices.length) return;
  this.disabled = true;
  $('#bgg-query').disabled = true;
  $('#bgg-info').textContent = 'Recupero dei dettagli BGG…';
  let warning = '';
  try {
    const missing = choices.filter(item => !xmlDetails.has(item.bggId)).map(item => item.bggId);
    if (missing.length) {
      try { await requestDetails(missing); }
      catch (error) { warning = error.message; }
    }
    let count = 0, incomplete = 0;
    await change(data => {
      const existing = new Set(data.games.map(item => item.bggId));
      for (const item of choices) {
        if (existing.has(item.bggId)) continue;
        const {search,...game} = item;
        const info = xmlDetails.get(item.bggId);
        for (const field of metadataFields) game[field] ||= info?.[field] || '';
        if (metadataFields.some(field => !game[field])) incomplete++;
        data.games.push({...game,owner:ownerDefault,explainer:'',id:crypto.randomUUID()});
        count++;
      }
    });
    selected.clear();
    bggDialog.close();
    notify('Giochi aggiunti: ' + count + (incomplete ? ' · schede da completare: ' + incomplete : '') + (warning ? '. ' + warning : ''));
  } catch (error) { notify(error.message); }
  finally { $('#bgg-query').disabled = !catalog.length; showCatalog(); }
};
$('#bgg-query').oninput = showCatalog;
let fullCatalog;
async function openFullCatalog() {
  const request = ++importRequest;
  catalog = [];
  selected.clear();
  $('#bgg-file').value = '';
  $('#bgg-query').value = '';
  $('#bgg-query').disabled = true;
  showCatalog();
  $('#bgg-info').textContent = 'Caricamento del catalogo BGG…';
  try {
    if (!fullCatalog) {
      const response = await fetch('bgg-catalog.csv');
      if (!response.ok) throw new Error('Carica il CSV di BoardGameGeek dalla sezione di importazione.');
      fullCatalog = parseCatalog(await response.text());
    }
    if (request !== importRequest) return;
    catalog = fullCatalog;
    $('#bgg-query').disabled = false;
    showCatalog();
    $('#bgg-query').focus();
  } catch (error) {
    if (request === importRequest) $('#bgg-info').textContent = error.message;
  }
}
$('#bgg-open').onclick = () => {
  bggDialog.showModal();
  if (catalog.length) showCatalog();
  else openFullCatalog();
};
$('#bgg-default').onclick = openFullCatalog;
$('#add').onclick = () => openGame();
const catalogView = $('#catalog-view');
const catalogViewKey = key + '-catalog-view';
const storedView = localStorage.getItem(catalogViewKey);
catalogView.value = ['list','dense'].includes(storedView) ? storedView : 'cards';
function applyCatalogView() {
  $('#games').classList.toggle('catalog-list',catalogView.value !== 'cards');
  $('#games').classList.toggle('catalog-dense',catalogView.value === 'dense');
}
applyCatalogView();
catalogView.onchange = () => {
  applyCatalogView();
  try { localStorage.setItem(catalogViewKey,catalogView.value); }
  catch { /* The current view still works when storage is full. */ }
};
$('#catalog-sort').onchange = refreshGames;
const catalogSearchInputs = ['#filter','#author-filter','#players-filter','#time-filter','#age-filter'].map($);
const catalogAvailability = $('#availability');
for (const input of catalogSearchInputs) input.oninput = refreshGames;
catalogAvailability.onchange = refreshGames;
$('#owner-filter').onchange = refreshGames;
$('#reset-filters').onclick = () => {
  for (const input of catalogSearchInputs) input.value = '';
  catalogAvailability.value = '';
  $('#owner-filter').value = '';
  refreshGames();
};
$('#day').value = dateKey.format();
$('#day').onchange = renderStats;
$('#pdf-day').onclick = () => {
  const day = $('#day').value;
  if (!day) return notify('Scegli una data per il report.');
  const {totals,leaders,entries} = dailyReport(day);
  downloadPdf({
    title:'Report giornaliero',subtitle:'LUDOTECA · ' + day.split('-').reverse().join('/'),
    filename:'ludoteca-prestiti-' + day + '.pdf',
    lines:[
      ...totals.map(([label,value]) => label + ': ' + value),
      '', 'Giochi più prestati',
      ...(leaders.length ? leaders.map(item => item.title + ' · ' + item.count) : ['Nessun prestito.']),
      '', 'Registro dei movimenti',
      ...(entries.length ? entries.map(([item,when,action]) => [time.format(new Date(when)),action,item.title,item.first + ' ' + item.last].join(' | ')) : ['Nessun movimento.'])
    ]
  });
};
$('#pdf-stock').onclick = () => {
  const games = [...state.games].sort((a,b) => a.title.localeCompare(b.title,'it'));
  downloadPdf({
    title:'Inventario ludoteca',subtitle:'LUDOTECA · ' + dateKey.format(),filename:'ludoteca-inventario-' + dateKey.format() + '.pdf',
    lines:['Titoli: ' + games.length, '', ...games.flatMap(game => [
      game.title + ' | ' + free(game) + '/' + game.copies + ' copie disponibili',
      'Proprietario: ' + (game.owner || ownerDefault) + (game.explainer ? ' | Spiega: ' + game.explainer : ''),
      [game.genre,game.author,game.publisher,game.min && (game.min === game.max || !game.max ? game.min : game.min + '-' + game.max) + ' gioc.',game.age && game.age + '+ anni',game.minutes && game.minutes + ' min'].filter(Boolean).join(' | '),
      ''
    ])]
  });
};
document.querySelectorAll('dialog .close').forEach(item => { item.onclick = () => item.closest('dialog').close(); });
setInterval(sync,5000);
document.addEventListener('visibilitychange',() => { if (document.visibilityState === 'visible') sync(); });
window.addEventListener('online',sync);
window.addEventListener('offline',() => goOffline());
$('#sheet-close').onclick = hideSheet;
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js',{scope:base}).catch(() => {});
derive();
updateNetUi();
render();
sync();

const catalogFormat = 'ludoteca-catalogo';
const catalogFields = ['id','bggId','title','genre','author','publisher','owner','explainer','year','min','max','age','minutes','image'];

function backupCatalog(games) {
  return JSON.stringify({
    format:catalogFormat,
    version:1,
    games:games.map(game => ({
      ...Object.fromEntries(catalogFields.map(field => [field,game[field] ?? ''])),
      copies:game.copies
    }))
  },null,2);
}
function parseCatalogBackup(raw) {
  const backup = JSON.parse(raw.replace(/^\uFEFF/,''));
  requireValue(backup?.format === catalogFormat && backup.version === 1 && Array.isArray(backup.games),
    'Seleziona un file JSON esportato dal catalogo di LUDOTECA.');
  return backup.games.map((game,index) => {
    const error = 'Scheda ' + (index + 1) + ' non valida.';
    requireValue(game && typeof game === 'object' && !Array.isArray(game),error);
    const fields = Object.fromEntries(catalogFields.map(field => {
      const value = game[field] ?? '';
      requireValue(typeof value === 'string',error);
      return [field,value];
    }));
    requireValue(fields.id.trim() && fields.title.trim() && Number.isInteger(game.copies) && game.copies >= 1 && game.copies <= 999,error);
    requireValue(!fields.bggId || /^\d+$/.test(fields.bggId),error);
    requireValue(!fields.year || /^-?\d+$/.test(fields.year),error);
    for (const field of ['min','max','age','minutes']) {
      requireValue(!fields[field] || /^\d+$/.test(fields[field]),error);
    }
    requireValue(!fields.image || /^https:\/\//i.test(fields.image)
      || /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(fields.image),error);
    return {...fields,copies:game.copies};
  });
}
function mergeCatalogBackup(data,incoming) {
  const ids = new Set(data.games.map(game => game.id));
  const bggIds = new Set(data.games.map(game => game.bggId).filter(Boolean));
  let added = 0;
  for (const game of incoming) {
    if (ids.has(game.id) || (game.bggId && bggIds.has(game.bggId))) continue;
    data.games.push(game);
    ids.add(game.id);
    if (game.bggId) bggIds.add(game.bggId);
    added++;
  }
  return added;
}

$('#catalog-export').onclick = () => {
  const url = URL.createObjectURL(new Blob([backupCatalog(load().games)],{type:'application/json'}));
  const link = el('a');
  link.href = url;
  link.download = 'ludoteca-catalogo-' + dateKey.format() + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),60000);
};
const catalogFile = $('#catalog-file');
$('#catalog-import').onclick = () => catalogFile.click();
catalogFile.onchange = async () => {
  const file = catalogFile.files[0];
  if (!file) return;
  const trigger = $('#catalog-import');
  trigger.disabled = true;
  try {
    const incoming = parseCatalogBackup(await file.text());
    let added = 0;
    await change(data => { added = mergeCatalogBackup(data,incoming); });
    notify('Giochi aggiunti: ' + added + ' · Duplicati saltati: ' + (incoming.length-added));
  } catch (error) {
    const message = error instanceof SyntaxError ? 'Il file contiene JSON non valido.' : error.message;
    notify(message);
  } finally {
    catalogFile.value = '';
    trigger.disabled = false;
  }
};

// ── Importazione dei dati salvati nel vecchio localStorage di questo browser ───────────
const legacyDone = key + '-importato';
function legacyData() {
  try {
    const data = JSON.parse(localStorage.getItem(key) || 'null');
    return data && (data.games?.length || data.loans?.length) ? data : null;
  } catch { return null; }
}
const legacyButton = $('#legacy-import');
if (legacyData() && !localStorage.getItem(legacyDone)) legacyButton.hidden = false;
legacyButton.onclick = async () => {
  const data = legacyData();
  if (!data) return;
  if (!confirm('Importare nel database condiviso ' + (data.games?.length || 0) + ' giochi e ' + (data.loans?.length || 0) + ' movimenti salvati in questo browser? I dati già presenti non vengono toccati.')) return;
  legacyButton.disabled = true;
  try {
    const result = await api('import',{games:data.games || [],loans:data.loans || []});
    localStorage.setItem(legacyDone,'1');
    legacyButton.hidden = true;
    await sync();
    notify('Importati ' + result.games + ' giochi e ' + result.loans + ' movimenti · già presenti: ' + (result.skippedGames + result.skippedLoans) + (result.invalid ? ' · non validi: ' + result.invalid : ''));
  } catch (error) { notify(error.status === 403 ? 'Solo amministratori e organizzatori possono importare.' : error.message); }
  finally { legacyButton.disabled = false; }
};
