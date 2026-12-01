import { describe, it, expect } from 'vitest';
import {
  emptyModel, addEntity, addRelationship, addAttribute, addParticipation, addChild, attributesOf, participationsOf,
  serialize, type Model, type Card, type Entity, type Item,
} from './model';
import { validate } from './validate';
import { pendingRestructuring, restructureOptions, replayRestructuring, type RestructureStep } from './restructure';
import { translationStatus, replayTranslation, toSQL, toText, emptySchema, applyTranslation, type TranslateStep } from './translate';
import { deserializeProject, serializeProject, emptyProject, applyLayout, layoutAfterMove } from './project';

// --- tiny builders: '#Name' identifier, 'Name?' (0,1), 'Name*' (0,N), 'Name+' (1,N) ---
function ent(m: Model, name: string, attrs: string[] = []): Entity {
  const e = Object.assign(addEntity(m, 0, 0), { name });
  for (const spec of attrs) {
    const card: Card = spec.endsWith('?') ? '0,1' : spec.endsWith('*') ? '0,N' : spec.endsWith('+') ? '1,N' : '1,1';
    Object.assign(addAttribute(m, e.id)!, { name: spec.replace(/^#|[?*+]$/g, ''), identifier: spec.startsWith('#'), card });
  }
  return e;
}
function rel(m: Model, name: string, ...parts: [Entity, Card, string?, boolean?][]) {
  const r = Object.assign(addRelationship(m, 0, 0), { name });
  for (const [e, card, role = '', external = false] of parts) Object.assign(addParticipation(m, r.id, e.id)!, { card, role, external });
  return r;
}
const named = (m: Model, name: string) => m.items.find((i) => 'name' in i && i.name === name) as Item & { name: string; id: number };
const attrNames = (m: Model, owner: string) =>
  attributesOf(m, named(m, owner).id).map((a) => `${a.identifier ? '#' : ''}${a.name}(${a.card})`);
const errors = (m: Model) => [...validate(m).values()].flatMap((i) => i.errors);

/** PERSONA(#CF, Nome) ⊃ STUDENTE(Matricola), DOCENTE(Ruolo); STUDENTE –ESAME– CORSO; PERSONA –RESIDENZA– CITTA */
function people(total = false, exclusive = true) {
  const m = emptyModel();
  const persona = ent(m, 'PERSONA', ['#CF', 'Nome']);
  const studente = ent(m, 'STUDENTE', ['Matricola']);
  const docente = ent(m, 'DOCENTE', ['Ruolo']);
  const corso = ent(m, 'CORSO', ['#Codice', 'Titolo']);
  const citta = ent(m, 'CITTA', ['#Nome', 'Provincia']);
  rel(m, 'ESAME', [studente, '0,N'], [corso, '1,N']);
  rel(m, 'RESIDENZA', [persona, '1,1'], [citta, '1,N']);
  const g = addChild(m, persona.id, studente.id)!;
  addChild(m, persona.id, docente.id);
  Object.assign(g, { total, exclusive });
  expect(errors(m)).toEqual([]);
  return { m, g };
}

describe('restructuring', () => {
  it('lists generalizations first, then composite and multivalue attributes', () => {
    const { m } = people();
    const tel = Object.assign(addAttribute(m, named(m, 'PERSONA').id)!, { name: 'Tel', card: '0,N' as Card });
    expect(pendingRestructuring(m).map((i) => i.kind)).toEqual(['generalization', 'attribute']);
    expect(pendingRestructuring(m)[1].id).toBe(tel.id);
  });

  it('collapses children into the parent', () => {
    const { m, g } = people();
    const r = replayRestructuring(m, [{ op: 'collapseUp', id: g.id }]);
    expect(named(r, 'STUDENTE')).toBeUndefined();
    expect(attrNames(r, 'PERSONA')).toEqual(['#CF(1,1)', 'Nome(1,1)', 'Matricola(0,1)', 'Ruolo(0,1)', 'tipo(0,1)']);
    const esame = participationsOf(r, named(r, 'ESAME').id);
    expect(esame.map((p) => [named(r, 'PERSONA').id === p.entity, p.card])).toEqual([[true, '0,N'], [false, '1,N']]);
    expect(pendingRestructuring(r)).toEqual([]);
    expect(errors(r)).toEqual([]);
    expect(serialize(m)).not.toContain('"tipo"'); // the design itself is untouched
  });

  it('collapses the parent into the children only for total exclusive generalizations', () => {
    const partial = people();
    expect(restructureOptions(partial.m, partial.g.id).find((o) => o.op === 'collapseDown')?.disabled).toBeTruthy();

    const { m, g } = people(true, true);
    const r = replayRestructuring(m, [{ op: 'collapseDown', id: g.id }]);
    expect(named(r, 'PERSONA')).toBeUndefined();
    expect(attrNames(r, 'STUDENTE')).toEqual(['Matricola(1,1)', '#CF(1,1)', 'Nome(1,1)']);
    expect(named(r, 'RESIDENZA')).toBeUndefined();
    const res = participationsOf(r, named(r, 'RESIDENZA_DOCENTE').id);
    expect(res.map((p) => p.card)).toEqual(['1,1', '0,N']);
    expect(errors(r)).toEqual([]);
  });

  it('substitutes a generalization with identifying relationships', () => {
    const { m, g } = people();
    const r = replayRestructuring(m, [{ op: 'substitute', id: g.id }]);
    const isa = participationsOf(r, named(r, 'ISA_STUDENTE').id);
    expect(isa.map((p) => [p.card, p.external])).toEqual([['1,1', true], ['0,1', false]]);
    expect(errors(r)).toEqual([]);
  });

  it('splits or merges composite attributes', () => {
    const m = emptyModel();
    const e = ent(m, 'CLIENTE', ['#Codice']);
    const ind = Object.assign(addAttribute(m, e.id)!, { name: 'Indirizzo', card: '0,1' as Card });
    Object.assign(addAttribute(m, ind.id)!, { name: 'Via' });
    Object.assign(addAttribute(m, ind.id)!, { name: 'Citta' });
    expect(attrNames(replayRestructuring(m, [{ op: 'split', id: ind.id }]), 'CLIENTE'))
      .toEqual(['#Codice(1,1)', 'Indirizzo_Via(0,1)', 'Indirizzo_Citta(0,1)']);
    expect(attrNames(replayRestructuring(m, [{ op: 'merge', id: ind.id }]), 'CLIENTE'))
      .toEqual(['#Codice(1,1)', 'Indirizzo(0,1)']);
  });

  it('turns a multivalue attribute into an entity', () => {
    const m = emptyModel();
    const e = ent(m, 'CLIENTE', ['#Codice', 'Telefono*']);
    const tel = attributesOf(m, e.id)[1];
    const r = replayRestructuring(m, [{ op: 'multivalueToEntity', id: tel.id }]);
    expect(attrNames(r, 'TELEFONO')).toEqual(['#Telefono(1,1)']);
    expect(participationsOf(r, named(r, 'CLIENTE_TELEFONO').id).map((p) => p.card)).toEqual(['0,N', '1,N']);
    expect(errors(r)).toEqual([]);
  });

  it('rejects steps that do not apply', () => {
    const { m, g } = people();
    expect(() => replayRestructuring(m, [{ op: 'collapseDown', id: g.id }])).toThrow();
    expect(() => replayRestructuring(m, [{ op: 'split', id: g.id }])).toThrow();
  });
});

/** Translates every entity and relationship using the recommended option, in dependency order. */
function translateAll(m: Model) {
  const s = emptySchema();
  const steps: TranslateStep[] = [];
  for (let progress = true; progress;) {
    progress = false;
    for (const i of m.items) {
      const opt = translationStatus(m, s, i.id).options.find((o) => o.recommended);
      if (opt) { applyTranslation(m, s, opt.step); steps.push(opt.step); progress = true; }
    }
  }
  return { s, steps };
}
const linear = (m: Model, steps: TranslateStep[]) =>
  replayTranslation(m, steps).tables.map((t) =>
    `${t.name}(${t.columns.map((c) => `${t.primaryKey.includes(c.name) ? '#' : ''}${c.name}${c.nullable ? '*' : ''}`).join(', ')})`
    + t.foreignKeys.map((f) => ` ${f.columns.join('+')}→${f.table}`).join(''));

describe('translation', () => {
  it('translates many-to-many, one-to-many and external identifiers', () => {
    const m = emptyModel();
    const stud = ent(m, 'STUDENTE', ['#Matricola', 'Nome']);
    const corso = ent(m, 'CORSO', ['#Codice']);
    const dip = ent(m, 'DIPARTIMENTO', ['#Sigla']);
    const edif = ent(m, 'EDIFICIO', ['#Nome']);
    const aula = ent(m, 'AULA', ['#Numero', 'Posti?']);
    Object.assign(addAttribute(m, rel(m, 'ESAME', [stud, '0,N'], [corso, '0,N']).id)!, { name: 'Voto' });
    rel(m, 'AFFERENZA', [corso, '1,1'], [dip, '0,N']);
    rel(m, 'IN', [aula, '1,1', '', true], [edif, '1,N']);
    expect(errors(m)).toEqual([]);

    expect(translationStatus(m, emptySchema(), aula.id).blocked).toContain('EDIFICIO');

    const { s, steps } = translateAll(m);
    expect(s.done.length).toBe(8);
    expect(linear(m, steps)).toEqual([
      'STUDENTE(#Matricola, Nome)',
      'CORSO(#Codice, Sigla) Sigla→DIPARTIMENTO',
      'DIPARTIMENTO(#Sigla)',
      'EDIFICIO(#Nome)',
      'AULA(#Numero, #Nome, Posti*) Nome→EDIFICIO',
      'ESAME(#Matricola, #Codice, Voto) Matricola→STUDENTE Codice→CORSO',
    ]);
  });

  it('offers the right options for one-to-one relationships', () => {
    const m = emptyModel();
    const a = ent(m, 'DIRETTORE', ['#CF']);
    const b = ent(m, 'SEDE', ['#Citta']);
    const r = rel(m, 'DIRIGE', [a, '0,1'], [b, '1,1']);
    const s = emptySchema();
    applyTranslation(m, s, { id: a.id, strategy: 'entity' });
    applyTranslation(m, s, { id: b.id, strategy: 'entity' });
    const opts = translationStatus(m, s, r.id).options;
    expect(opts.map((o) => [o.label, !!o.recommended])).toEqual([
      ['Accorpa in DIRETTORE', false], ['Accorpa in SEDE', true], ['Tabella separata', false],
    ]);
    applyTranslation(m, s, opts[1].step);
    expect(s.tables[1]).toMatchObject({ uniques: [['CF']], columns: [{ name: 'Citta' }, { name: 'CF', nullable: false }] });
  });

  it('uses roles to name the columns of recursive relationships', () => {
    const m = emptyModel();
    const p = ent(m, 'PERSONA', ['#CF']);
    rel(m, 'GENITORE', [p, '0,N', 'figlio'], [p, '0,N', 'genitore']);
    expect(linear(m, translateAll(m).steps)[1]).toBe('GENITORE(#figlio_CF, #genitore_CF) figlio_CF→PERSONA genitore_CF→PERSONA');
  });

  it('generates SQL with referenced tables first', () => {
    const m = emptyModel();
    const stud = ent(m, 'STUDENTE', ['#Matricola', 'Email?']);
    const corso = ent(m, 'CORSO DI LAUREA', ['#Codice']);
    rel(m, 'ISCRIZIONE', [stud, '1,1'], [corso, '0,N']);
    expect(toSQL(translateAll(m).s)).toBe([
      'CREATE TABLE "CORSO DI LAUREA" (',
      '  Codice VARCHAR(100) NOT NULL,',
      '  PRIMARY KEY (Codice)',
      ');',
      '',
      'CREATE TABLE STUDENTE (',
      '  Matricola VARCHAR(100) NOT NULL,',
      '  Email VARCHAR(100),',
      '  Codice VARCHAR(100) NOT NULL,',
      '  PRIMARY KEY (Matricola),',
      '  FOREIGN KEY (Codice) REFERENCES "CORSO DI LAUREA" (Codice)',
      ');',
      '',
    ].join('\n'));
  });

  it('falls back to ALTER TABLE for circular references', () => {
    const m = emptyModel();
    const a = ent(m, 'A', ['#x']);
    const b = ent(m, 'B', ['#y']);
    rel(m, 'R1', [a, '1,1'], [b, '0,N']);
    rel(m, 'R2', [b, '1,1'], [a, '0,N']);
    const sql = toSQL(translateAll(m).s);
    expect(sql).toContain('  FOREIGN KEY (x) REFERENCES A (x)\n);');
    expect(sql).toContain('ALTER TABLE A ADD FOREIGN KEY (y) REFERENCES B (y);');
  });
});

describe('project files', () => {
  it('round-trips a project and still opens version 1 files', () => {
    const { m, g } = people();
    const restructure: RestructureStep[] = [{ op: 'collapseUp', id: g.id }];
    const translate = translateAll(replayRestructuring(m, restructure)).steps;
    const p = { ...emptyProject(), phase: 'translate' as const, design: m, restructure, translate };
    expect(deserializeProject(serializeProject(p))).toEqual(p);
    expect(deserializeProject(serialize(m))).toEqual({ ...emptyProject(), design: m });
  });

  it('rejects choices that do not fit the design', () => {
    const { m } = people();
    const bad = { ...emptyProject(), design: m, restructure: [{ op: 'split', id: 1 }] };
    expect(() => deserializeProject(JSON.stringify(bad))).toThrow();
    expect(() => deserializeProject(JSON.stringify({ ...bad, restructure: [{ op: 'nope', id: 1 }] }))).toThrow();
  });
});

describe('layout of the restructured diagram', () => {
  it('records the moved item with its attributes and applies it without touching the design', () => {
    const { m, g } = people();
    const r = replayRestructuring(m, [{ op: 'substitute', id: g.id }]);
    const studente = named(r, 'STUDENTE') as Entity;
    const matricola = attributesOf(r, studente.id)[0];
    const layout = layoutAfterMove(r, studente.id, 40, -10);
    expect(layout).toEqual({
      [studente.id]: [studente.x + 40, studente.y - 10],
      [matricola.id]: [matricola.x + 40, matricola.y - 10],
    });
    const placed = applyLayout(r, layout);
    expect(named(placed, 'STUDENTE')).toMatchObject({ x: studente.x + 40, y: studente.y - 10 });
    expect(named(r, 'STUDENTE')).toMatchObject({ x: studente.x, y: studente.y });
    expect(named(placed, 'CORSO')).toEqual(named(r, 'CORSO'));
  });

  it('saves the layout and rejects malformed positions', () => {
    const p = { ...emptyProject(), layout: { '3': [10, 20] as [number, number] } };
    expect(deserializeProject(serializeProject(p)).layout).toEqual({ '3': [10, 20] });
    expect(() => deserializeProject(JSON.stringify({ ...p, layout: { '3': [10] } }))).toThrow();
    expect(() => deserializeProject(JSON.stringify({ ...p, layout: { x: [1, 2] } }))).toThrow();
    const { layout: _omit, ...older } = p;
    expect(deserializeProject(JSON.stringify(older)).layout).toEqual({});
  });
});

describe('toText', () => {
  it('tags columns that are both primary and foreign key', () => {
    const m = emptyModel();
    const edif = ent(m, 'EDIFICIO', ['#Nome']);
    const aula = ent(m, 'AULA', ['#Numero']);
    rel(m, 'IN', [aula, '1,1', '', true], [edif, '1,N']);
    expect(toText(translateAll(m).s, '')).toContain('AULA(Numero (PK), Nome (PK, FK))\n  Nome fa riferimento a EDIFICIO(Nome)');
  });

  it('writes the logical schema with keys, constraints and a legend', () => {
    const m = emptyModel();
    const stud = ent(m, 'STUDENTE', ['#Matricola', 'Email?']);
    const sede = ent(m, 'SEDE', ['#Citta']);
    const corso = ent(m, 'CORSO', ['#Codice']);
    rel(m, 'ISCRIZIONE', [stud, '1,1'], [corso, '0,N']);
    rel(m, 'DIRIGE', [stud, '0,1'], [sede, '1,1']);
    expect(toText(translateAll(m).s, 'universita')).toBe([
      'Schema logico - universita',
      '==========================',
      '',
      'STUDENTE(Matricola (PK), Email*, Codice (FK))',
      '  Codice fa riferimento a CORSO(Codice)',
      '',
      'SEDE(Citta (PK), Matricola (FK))',
      '  Matricola fa riferimento a STUDENTE(Matricola)',
      '  unico: (Matricola)',
      '',
      'CORSO(Codice (PK))',
      '',
      'Legenda',
      '  (PK)                     la colonna fa parte della chiave primaria',
      '  (FK)                     la colonna fa parte di una chiave esterna',
      '  colonna*                 la colonna può essere NULL',
      '  X fa riferimento a T(Y)  la chiave esterna X punta alla colonna Y della tabella T',
      '  unico (…)                vincolo UNIQUE sulle colonne indicate',
      '',
    ].join('\n'));
  });
});
