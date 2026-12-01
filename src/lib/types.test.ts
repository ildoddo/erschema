import { describe, it, expect } from 'vitest';
import { parseType, formatType, applyTypes, referencedColumn, applyColumns, isUnique } from './types';
import { toSQL, type Schema } from './translate';
import { deserializeProject, serializeProject, emptyProject, pruneOrphans } from './project';
import { emptyModel, addEntity } from './model';

describe('parseType', () => {
  it('accepts known types with valid parameters', () => {
    expect(parseType('INTEGER')).toEqual({ base: 'INTEGER', params: [] });
    expect(parseType('VARCHAR(30)')).toEqual({ base: 'VARCHAR', params: [30] });
    expect(parseType('NUMERIC(10,2)')).toEqual({ base: 'NUMERIC', params: [10, 2] });
    expect(formatType({ base: 'NUMERIC', params: [6, 0] })).toBe('NUMERIC(6,0)');
  });

  it('rejects unknown types, wrong parameters and injected text', () => {
    for (const bad of ['FLOAT', 'VARCHAR', 'VARCHAR(0)', 'INTEGER(4)', 'NUMERIC(2,5)', 'CHAR(999)', 'TEXT); DROP TABLE x;--', 'varchar(10)']) {
      expect(parseType(bad), bad).toBeNull();
    }
  });
});

/** CORSO(Codice) ← AULA(Numero, Codice) ← PRENOTAZIONE(Aula): a chain of foreign keys. */
const schema = (): Schema => ({
  done: [],
  tables: [
    { name: 'CORSO', source: 1, columns: [{ name: 'Codice', type: 'VARCHAR(100)', nullable: false }, { name: 'Crediti', type: 'VARCHAR(100)', nullable: false }], primaryKey: ['Codice'], foreignKeys: [], uniques: [] },
    { name: 'AULA', source: 2, columns: [{ name: 'Numero', type: 'VARCHAR(100)', nullable: false }, { name: 'Codice', type: 'VARCHAR(100)', nullable: true }], primaryKey: ['Numero'], foreignKeys: [{ columns: ['Codice'], table: 'CORSO', refColumns: ['Codice'] }], uniques: [] },
    { name: 'PRENOTAZIONE', source: 3, columns: [{ name: 'Aula', type: 'VARCHAR(100)', nullable: false }], primaryKey: ['Aula'], foreignKeys: [{ columns: ['Aula'], table: 'AULA', refColumns: ['Numero'] }], uniques: [] },
  ],
});

describe('applyTypes', () => {
  it('applies chosen types and propagates them along foreign keys', () => {
    const s = applyTypes(schema(), { 'CORSO.Codice': 'CHAR(6)', 'CORSO.Crediti': 'SMALLINT', 'AULA.Numero': 'INTEGER', 'AULA.Codice': 'TEXT' });
    const types = s.tables.flatMap((t) => t.columns.map((c) => `${t.name}.${c.name}:${c.type}`));
    expect(types).toEqual([
      'CORSO.Codice:CHAR(6)', 'CORSO.Crediti:SMALLINT',
      'AULA.Numero:INTEGER', 'AULA.Codice:CHAR(6)', // a foreign key ignores its own entry
      'PRENOTAZIONE.Aula:INTEGER',
    ]);
    expect(referencedColumn(s.tables[2], 'Aula')).toEqual(['AULA', 'Numero']);
    expect(toSQL(s)).toContain('  Codice CHAR(6),\n  PRIMARY KEY (Numero)');
  });

  it('ignores invalid stored types and leaves the input untouched', () => {
    const input = schema();
    const s = applyTypes(input, { 'CORSO.Codice': 'BOGUS' });
    expect(s.tables[0].columns[0].type).toBe('VARCHAR(100)');
    applyTypes(input, { 'CORSO.Codice': 'DATE' });
    expect(input.tables[0].columns[0].type).toBe('VARCHAR(100)');
  });
});

describe('project types', () => {
  it('saves types and rejects unknown ones', () => {
    const p = { ...emptyProject(), types: { 'CORSO.Codice': 'CHAR(6)' } };
    expect(deserializeProject(serializeProject(p)).types).toEqual({ 'CORSO.Codice': 'CHAR(6)' });
    expect(() => deserializeProject(serializeProject({ ...p, types: { 'CORSO.Codice': 'TEXT); DROP' } }))).toThrow();
    const { types: _omit, ...older } = p;
    expect(deserializeProject(JSON.stringify(older)).types).toEqual({});
  });
});

describe('applyColumns', () => {
  it('applies NULL, UNIQUE and order, keeping primary keys NOT NULL', () => {
    const input = schema();
    const s = applyColumns(input, {
      'AULA.Codice': { nullable: false, unique: true },
      'AULA.Numero': { nullable: true, unique: false }, // primary key: ignored
      'CORSO.Crediti': { nullable: true },
    }, { AULA: ['Codice', 'Numero'], CORSO: ['Crediti'] });
    const aula = s.tables[1];
    expect(aula.columns.map((c) => `${c.name}${c.nullable ? '*' : ''}`)).toEqual(['Codice', 'Numero']);
    expect(isUnique(aula, 'Codice')).toBe(true);
    expect(s.tables[0].columns.map((c) => `${c.name}${c.nullable ? '*' : ''}`)).toEqual(['Crediti*', 'Codice']);
    expect(toSQL(s)).toContain('  Codice VARCHAR(100) NOT NULL,\n  Numero VARCHAR(100) NOT NULL,\n  PRIMARY KEY (Numero),\n  UNIQUE (Codice),');
    expect(input.tables[1].columns[1].nullable).toBe(true); // input untouched
  });

  it('can drop a single-column UNIQUE and ignores unknown names in the order', () => {
    const input = schema();
    input.tables[1].uniques = [['Codice']];
    const s = applyColumns(input, { 'AULA.Codice': { unique: false } }, { AULA: ['Sparita', 'Codice'] });
    expect(s.tables[1].uniques).toEqual([]);
    expect(s.tables[1].columns.map((c) => c.name)).toEqual(['Codice', 'Numero']);
  });
});

describe('project column settings', () => {
  it('saves columns and order and rejects malformed ones', () => {
    const p = { ...emptyProject(), columns: { 'A.x': { nullable: true } }, order: { A: ['x', 'y'] } };
    const back = deserializeProject(serializeProject(p));
    expect([back.columns, back.order]).toEqual([{ 'A.x': { nullable: true } }, { A: ['x', 'y'] }]);
    expect(() => deserializeProject(JSON.stringify({ ...p, columns: { 'A.x': { nullable: 'yes' } } }))).toThrow();
    expect(() => deserializeProject(JSON.stringify({ ...p, order: { A: [1] } }))).toThrow();
    const { columns: _c, order: _o, ...older } = p;
    expect(deserializeProject(JSON.stringify(older))).toMatchObject({ columns: {}, order: {} });
  });
});

describe('pruneOrphans', () => {
  const settings = () => ({
    ...emptyProject(),
    types: { 'CORSO.Codice': 'CHAR(6)', 'CORSO.Vecchia': 'DATE', 'SPARITA.x': 'INTEGER' },
    columns: { 'AULA.Codice': { unique: true }, 'AULA.Vecchia': { nullable: true } },
    order: { AULA: ['Vecchia', 'Codice', 'Numero'], SPARITA: ['x'], CORSO: ['Vecchia'] },
    layout: { '1': [0, 0] as [number, number], '99': [5, 5] as [number, number] },
  });

  it('removes settings that no longer match a complete translation', () => {
    const p = settings();
    const m = emptyModel();
    addEntity(m, 0, 0); // id 1
    expect(pruneOrphans(p, m, schema(), true)).toBe(true);
    expect(p.types).toEqual({ 'CORSO.Codice': 'CHAR(6)' });
    expect(p.columns).toEqual({ 'AULA.Codice': { unique: true } });
    expect(p.order).toEqual({ AULA: ['Codice', 'Numero'] });
    expect(p.layout).toEqual({ '1': [0, 0] });
    expect(pruneOrphans(p, m, schema(), true)).toBe(false); // nothing left to remove
  });

  it('keeps column settings while the translation is incomplete or absent', () => {
    const p = settings();
    expect(pruneOrphans(p, null, schema(), false)).toBe(false);
    expect(pruneOrphans(p, null, null, false)).toBe(false);
    expect(p).toEqual(settings());
  });
});
