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
- `index.html`: indicatore di sincronizzazione, pulsanti "Backup completo" e
  "Importa dati salvati in questo browser" (migrazione una tantum dal vecchio localStorage).
- `style.css`: stile dell'indicatore e dei link-pulsante.
- `reports.js`: invariato.

## Opzionale
Copiare `bgg-catalog.csv` (da https://boardgamegeek.com/data_dumps/bg_ranks) in questa cartella
per avere la ricerca nel catalogo BGG già pronta; in alternativa si carica il CSV dall'interfaccia.
Per i dettagli BGG via API impostare `BGG_API_TOKEN` su Railway.
