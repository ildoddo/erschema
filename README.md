# erschema

Editor web didattico per la progettazione concettuale di basi di dati: diagrammi
Entità-Relazione con validazione in tempo reale, codice ER testuale ed export PNG.

Ispirato a designER del Politecnico di Torino, non più online. Il codice è scritto
da zero e il progetto non è affiliato al Politecnico. L'analisi dello strumento
originale è in [analisi-designer.md](analisi-designer.md).

## Funzionalità

Il lavoro procede in quattro fasi, come a lezione.

1. **Progettazione ER**
   - Entità, relazioni (fino a ternarie), attributi semplici, composti e multivalore.
   - Cardinalità `(min,max)`, ruoli, identificatori interni ed esterni.
   - Generalizzazioni totali/parziali, esclusive/sovrapposte.
   - Validazione continua: gli elementi con errori sono evidenziati e spiegati.
   - Codice ER testuale generato dal diagramma.
2. **Ristrutturazione**: lo studente sceglie, elemento per elemento, come eliminare
   - le generalizzazioni (accorpamento nel padre, nelle figlie, sostituzione con relazioni);
   - gli attributi composti (divisione o fusione);
   - gli attributi multivalore (trasformazione in entità).

   Il diagramma ristrutturato si può riordinare trascinando gli elementi; il
   diagramma ER originale resta com'era.
3. **Traduzione**: entità e relazioni si traducono una alla volta, scegliendo tra
   le strategie ammesse dalle cardinalità (tabella separata o accorpamento con
   chiave esterna). Lo schema logico cresce in notazione lineare, con le colonne
   segnate `(PK)` (chiave primaria) e `(FK)` (chiave esterna), e alla fine si
   esporta in SQL (`CREATE TABLE` con chiavi primarie, esterne e `UNIQUE`) oppure
   come documento di testo (`.txt`, con la stessa notazione e una legenda).
4. **Colonne e SQL**: per ogni colonna si sceglie il tipo (`INTEGER`, `NUMERIC(p,s)`,
   `VARCHAR(n)`, `CHAR(n)`, `DATE`, `BOOLEAN`, …; predefinito `VARCHAR(100)`), se può
   essere `NULL` e se è `UNIQUE`, e si riordinano le colonne; l'SQL si aggiorna
   accanto. Le chiavi esterne prendono automaticamente il tipo della colonna a cui
   fanno riferimento; le colonne della chiave primaria restano `NOT NULL`.

Inoltre: salvataggio automatico nel browser, file di progetto `.er` con tutte le
scelte, export PNG, annulla/ripeti, zoom, uso da tastiera.

## Uso

| Azione | Come |
|---|---|
| Creare un'entità o una relazione | Scegli lo strumento a sinistra, poi clicca sul foglio |
| Collegare entità e relazioni | Seleziona l'elemento e trascina il pallino blu su un'altra entità o relazione (tra due entità nasce una nuova relazione), oppure usa il pannello a destra |
| Aggiungere attributi, cambiare cardinalità | Seleziona l'elemento e usa il pannello a destra |
| Spostare | Trascina l'elemento, oppure frecce (Shift per passi fini) |
| Riordinare tutto | Pulsante **Disponi**: dispone entità, relazioni e attributi e adatta lo zoom (si può annullare) |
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
