# erschema

Editor web didattico per la progettazione concettuale di basi di dati: diagrammi
Entità-Relazione con validazione in tempo reale, codice ER testuale ed export PNG.

Ispirato a designER del Politecnico di Torino, non più online. Il codice è scritto
da zero e il progetto non è affiliato al Politecnico. L'analisi dello strumento
originale è in [analisi-designer.md](analisi-designer.md).

## Funzionalità

- Entità, relazioni (fino a ternarie), attributi semplici, composti e multivalore.
- Cardinalità `(min,max)`, ruoli, identificatori interni ed esterni.
- Generalizzazioni totali/parziali, esclusive/sovrapposte.
- Validazione continua: gli elementi con errori sono evidenziati e spiegati.
- Codice ER testuale generato dal diagramma.
- Salvataggio automatico nel browser, file di progetto `.er`, export PNG.
- Annulla/ripeti, zoom, uso da tastiera.

Ristrutturazione, traduzione in tabelle e generazione SQL sono previste nelle
prossime versioni.

## Uso

| Azione | Come |
|---|---|
| Creare un'entità o una relazione | Scegli lo strumento a sinistra, poi clicca sul foglio |
| Collegare, aggiungere attributi, cambiare cardinalità | Seleziona l'elemento e usa il pannello a destra |
| Spostare | Trascina l'elemento, oppure frecce (Shift per passi fini) |
| Eliminare | Canc |
| Annullare / ripetere | Ctrl/⌘+Z, Ctrl/⌘+Shift+Z |

## Sviluppo

Richiede Node.js 20.19 o successivo (o 22.12+).

```bash
npm install
npm run dev      # server di sviluppo su http://localhost:5173
npm test         # test del modello e della validazione
npm run check    # type-check
npm run build    # build statica in dist/
```

La build è statica (percorsi relativi), quindi si può pubblicare così com'è, per
esempio su GitHub Pages.

## Licenza

[MIT](LICENSE)
