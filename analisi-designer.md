# Analisi di designER

Fonte: copia Wayback Machine del 10/06/2025 di https://designer.polito.it/
(https://web.archive.org/web/20250610141533/https://designer.polito.it/).
Analisi fatta in parte sul bundle JS (`app.53ecd3b9.js`) e in parte sull'app in funzione.

## Cos'è

App web didattica del gruppo DBDMG del Politecnico di Torino per la progettazione
concettuale di basi di dati. Non si limita a disegnare il diagramma ER: guida lo
studente dal modello ER fino allo schema SQL.

## Stack tecnico

- Vue 3 compilato con Vue CLI/webpack (bundle app di circa 260 KB).
- Two.js per il disegno del diagramma su SVG; zoom da 0,4× a 3×.
- Prism.js con una grammatica `er` personalizzata per colorare il codice testuale.
- GSAP per le animazioni, Quill come editor delle note.
- Nessun backend: tutto gira nel browser. Esiste un modulo di analytics verso
  `/api/analytics`, ma è disattivato (`enabled: false`). Bug report e feedback
  passano da link `mailto:`.

Configurazione trovata nel bundle:

```js
{
  core: { historySize: 20, savePeriodSeconds: 2 },
  erDesign: { minScale: .4, maxScale: 3 },
  pngExport: { zoom: 2, dpi: 300, minWidth: 800, minHeight: 600 },
  analytics: { enabled: false, apiUrl: "/api/analytics", syncPeriodSeconds: 15 }
}
```

## Flusso in 4 fasi

Ogni fase ha il suo editor e la sua toolbox; si passa alla successiva solo quando
la precedente è completa e senza errori.

1. **ER Design**
   - Entità, relazioni (al massimo ternarie), attributi semplici, composti e multivalore.
   - Identificatori interni ed esterni, ruoli di partecipazione.
   - Generalizzazioni: totale/parziale × esclusiva/sovrapposta.
   - Cardinalità: `zero..one`, `one..one`, `zero..many`, `one..many`.
2. **Ristrutturazione**
   - Generalizzazioni: accorpamento nel padre (*To Parent*), nelle figlie
     (*Collapse*) o sostituzione con relazioni (*Subst.*).
   - Attributi composti: *Split* o *Merge*.
   - Attributi multivalore: trasformati in entità.
3. **Traduzione in tabelle**, entità per entità e relazione per relazione:
   - molti-a-molti → tabella;
   - uno-a-molti → chiave esterna oppure tabella;
   - uno-a-uno → varianti A, B, C a seconda delle cardinalità (scelta da menu).
   - Un'entità si traduce solo dopo quelle da cui dipende.
4. **Schema Design**
   - Tipi colonna: integer, text, varchar(100), real, numeric, date, datetime,
     blob, json, boolean.
   - NULL, UNIQUE, ordinamento colonne.
   - Generazione `CREATE TABLE` con FK `ON DELETE NO ACTION / ON UPDATE NO ACTION`.

## Funzionalità notevoli

- **Pannello CODE** (sola lettura): il modello in un linguaggio testuale che si
  aggiorna mentre si disegna. Grammatica Prism:
  - keyword: `entity`, `relationship`
  - tag: `id`, `optional`, `multi`, `partial`, `total`, `exclusive`,
    `overlapping`, `external`, `zero..one`, `one..one`, `zero..many`, `one..many`
  - commenti `/* */` e `//`
- **Validazione continua**: elementi con errori sottolineati in rosso; circa 40
  messaggi didattici, ad esempio:
  - "The entity has no internal or external identifier."
  - "A recursive relationship requires participation roles to be specified."
  - "A relationship can have a maximum of three participating entities."
  - "The 'subset' generalization must have the properties (p,e)."
- **Export**: PNG a 300 dpi, `.sql`, `.txt` (schema "lineare" con chiavi
  sottolineate), note in HTML.
- **Salvataggio**:
  - download del progetto come file `.er` (JSON con lo stato delle 4 fasi:
    `_main`, `erDesign`, `erRestructuring`, `erTranslation`, `schemaDesign`,
    `editorData`, `showNotesDataMenu`);
  - salvataggio automatico ogni 2 s in `localStorage["model"]`;
  - undo/redo su 20 passi.

Esempio di elemento serializzato:

```json
{ "__type": "Entity", "_id": 1, "_name": "ENTITY1", "_x": -155, "_y": -106, "_mag": false }
```

## Punti deboli

- **Bug nello schema lineare**: in `toSQLLinearCode` c'è
  `(nullable ? name+"*" : name) && (isFK ? <u>name</u> : name)`. L'operatore `&&`
  restituisce sempre il secondo operando, quindi l'asterisco delle colonne
  nullable non compare mai.
- **Dati duplicati**: lo stato serializzato contiene sia `itemsArray` sia
  `itemsMap` con gli stessi oggetti; i file `.er` sono grandi il doppio del necessario.
- **Codice solo in lettura**: il linguaggio ER è solo output; non si può scrivere
  il modello in testo e ottenere il diagramma.
- **Notazione non Chen**: cardinalità rese come "Mandatory-Many" ecc.; tipi SQL
  pochi e fissi (solo varchar(100)).
- **Istanza unica**: il sito originale non è più online (catture Wayback dall'8
  aprile 2023 al 15 giugno 2025). Il bundle cita anche `designerdb.io` per i
  termini d'uso.

## Proposte di miglioramento

In ordine dal più economico al più impegnativo.

### 1. Bug dell'asterisco (pochi minuti)

Costruire il nome per passi invece di concatenare due espressioni con `&&`:

```js
let label = col.isForeignKey() ? `<u>${col.getName()}</u>` : col.getName();
if (col.isNullable()) label += "*";
```

Correggere anche `toSQLLinearCodeTable`, che ha la stessa riga, e aggiungere un
test con una colonna che è sia FK sia nullable.

### 2. File `.er` duplicati (poco lavoro, nessun rischio)

`fromObject` ricostruisce già la mappa leggendo solo `itemsArray`, quindi
`itemsMap` nel JSON non viene mai letto. Aggiungere un `toJSON()` che lo esclude,
insieme a `erCode`, `sqlCode` e `sqlLinearCode` (rigenerabili dal modello), e un
campo `version`. I vecchi file restano leggibili perché quei campi vengono ignorati.

### 3. Notazione e tipi SQL (lavoro medio)

- Cardinalità `(0,N)` / `(1,1)` sugli archi in stile Chen (notazione dei testi
  usati al Politecnico, Atzeni et al.); le etichette "Mandatory-Many" restano
  un'opzione.
- `varchar(n)` con lunghezza a scelta e `numeric(p,s)`.
- Scelta del dialetto SQL (PostgreSQL, MySQL, SQLite) e delle azioni
  `ON DELETE` / `ON UPDATE` (CASCADE, SET NULL…) invece di `NO ACTION` fisso.

### 4. Codice ER modificabile (il miglioramento più grande)

Rendere bidirezionale il linguaggio ER, oggi solo output:

- parser (scritto a mano o con Lezer/Chevrotain) dal testo al modello;
- gli elementi esistenti mantengono la posizione, abbinati per nome;
- quelli nuovi vengono posizionati automaticamente (elkjs o dagre);
- errori di validazione mostrati sulla riga del codice, oltre che sul diagramma.

Primo passo possibile: solo import "incolla testo → diagramma", molto più semplice
della sincronizzazione completa nei due sensi.

### 5. Dipendenza da un'unica istanza

L'app è interamente statica:

- trasformarla in PWA per l'uso offline;
- pubblicarla open source su GitHub Pages;
- documentare il formato `.er` con un JSON Schema, così i file degli studenti
  restano leggibili anche se il sito sparisce.

### Extra: accessibilità del canvas

I click simulati non selezionavano gli elementi; è solo un'ipotesi, ma potrebbe
indicare una gestione degli eventi fragile. Aggiungere navigazione da tastiera (Tab
tra gli elementi, Invio per il menu) e attributi ARIA sugli elementi SVG.

Nota: non è stato verificato se esista un sorgente pubblico di designER; le
proposte sono dedotte dal bundle minificato.

## Limiti di questa analisi

La selezione degli elementi sul canvas con click simulati non ha funzionato, quindi
i menu contestuali (Rename, Card., Identifier, Ext. Id, Role, Delete, …) sono
ricavati dal codice e non provati nell'app.
