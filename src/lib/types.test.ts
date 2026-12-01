import { describe, it, expect } from 'vitest';
import { parseType, formatType, applyTypes, referencedColumn } from './types';
import { toSQL, type Schema } from './translate';
import { deserializeProject, serializeProject, emptyProject } from './project';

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
