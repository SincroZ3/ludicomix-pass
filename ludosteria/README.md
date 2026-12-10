# Ludosteria (gestione prestiti ludoteca)

Interfaccia statica di Ludosteria, derivata da
https://github.com/SincroZ3/ludosteria_file_sorgente (cartella `dist/`).
Servita da `routes/ludosteria.js` sotto `/ludosteria/`, dietro il login del portale.
La cartella NON sta in `public/` apposta: `public/` è servita prima del controllo accessi.

## Modifiche rispetto all'originale
- `app.js`: catalogo e prestiti non sono più nel `localStorage` ma nel database del portale
  (tabelle `ludoteca_*`), condivisi fra tutte le postazioni. `change()` invia le modifiche al server,
  che ricontrolla le regole (copie disponibili, rientro già registrato, ID BGG unico) e mette gli orari.
  Sincronizzazione ogni 5 secondi e al ritorno sulla pagina.
- Coda offline: senza rete le operazioni (prestiti, rientri, modifiche al catalogo) restano salvate sul dispositivo
  (localStorage) e sono inviate appena torna la connessione, con l'orario reale in cui sono state fatte.
  Un pannello avvisa quando si va offline e, al ritorno, riepiloga cosa è stato inviato, cosa è stato rifiutato
  dal server (es. ultima copia già prestata altrove) e cosa è successo dalle altre postazioni.
- `sw.js` (nuovo): service worker che permette di riaprire la pagina anche senza rete (prima la rete, poi la copia salvata).
- Pagina: non c'è più `index.html` statico; l'interfaccia è la vista `views/ludosteria.ejs`, che usa intestazione,
  menu e piè di pagina del portale. Contiene l'indicatore di sincronizzazione, il pulsante "Backup completo" e
  "Importa dati salvati in questo browser" (migrazione una tantum dal vecchio localStorage).
- `style.css`: stile riscritto con i colori e i componenti del portale (schede, pulsanti gialli, tabelle blu);
  tutte le regole sono limitate al contenitore `.lds`, quindi non interferiscono con il resto del portale.
- `reports.js`: invariato.

## Opzionale
Copiare `bgg-catalog.csv` (da https://boardgamegeek.com/data_dumps/bg_ranks) in questa cartella
per avere la ricerca nel catalogo BGG già pronta; in alternativa si carica il CSV dall'interfaccia.
Per i dettagli BGG via API impostare `BGG_API_TOKEN` su Railway.
