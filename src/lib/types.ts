// SQL column types chosen by the student, applied on top of the translated schema.
import { type Schema, type Table, DEFAULT_TYPE } from './translate';

export const BASE_TYPES = [
  'INTEGER', 'SMALLINT', 'BIGINT', 'NUMERIC', 'REAL', 'VARCHAR', 'CHAR', 'TEXT', 'DATE', 'TIME', 'TIMESTAMP', 'BOOLEAN',
] as const;
export type BaseType = (typeof BASE_TYPES)[number];

export interface TypeParam { label: string; min: number; max: number }
export const TYPE_PARAMS: Partial<Record<BaseType, TypeParam[]>> = {
  VARCHAR: [{ label: 'lunghezza', min: 1, max: 65535 }],
  CHAR: [{ label: 'lunghezza', min: 1, max: 255 }],
  NUMERIC: [{ label: 'cifre', min: 1, max: 1000 }, { label: 'decimali', min: 0, max: 1000 }],
};
export const DEFAULT_PARAMS: Partial<Record<BaseType, number[]>> = { VARCHAR: [100], CHAR: [10], NUMERIC: [10, 2] };

export interface SqlType { base: BaseType; params: number[] }

/** Parses a type like `NUMERIC(10,2)`; null if unknown or with invalid parameters. */
export function parseType(text: string): SqlType | null {
  const m = /^([A-Z]+)(?:\((\d+)(?:,(\d+))?\))?$/.exec(text);
  if (!m || !BASE_TYPES.includes(m[1] as BaseType)) return null;
  const base = m[1] as BaseType;
  const params = [m[2], m[3]].filter((p) => p !== undefined).map(Number);
  const spec = TYPE_PARAMS[base] ?? [];
  if (params.length !== spec.length || params.some((p, i) => p < spec[i].min || p > spec[i].max)) return null;
  if (base === 'NUMERIC' && params[1] > params[0]) return null; // scale cannot exceed precision
  return { base, params };
}

export const formatType = (t: SqlType) => (t.params.length ? `${t.base}(${t.params.join(',')})` : t.base);

export const columnKey = (table: string, column: string) => `${table}.${column}`;

/** [table, column] referenced by `column` of `t`, if it is part of a foreign key. */
export function referencedColumn(t: Table, column: string): [string, string] | null {
  for (const fk of t.foreignKeys) {
    const i = fk.columns.indexOf(column);
    if (i >= 0) return [fk.table, fk.refColumns[i]];
  }
  return null;
}

/** Copy of `s` with the chosen types; foreign key columns always take the type of the column they reference. */
export function applyTypes(s: Schema, types: Record<string, string>): Schema {
  const out: Schema = JSON.parse(JSON.stringify(s));
  const resolve = (t: Table, column: string, seen: Set<string>): string => {
    const key = columnKey(t.name, column);
    if (seen.has(key)) return DEFAULT_TYPE; // circular references: fall back to the default
    seen.add(key);
    const ref = referencedColumn(t, column);
    const refTable = ref && out.tables.find((r) => r.name === ref[0]);
    if (ref && refTable) return resolve(refTable, ref[1], seen);
    return types[key] && parseType(types[key]) ? types[key] : DEFAULT_TYPE;
  };
  for (const t of out.tables) for (const c of t.columns) c.type = resolve(t, c.name, new Set());
  return out;
}

/** NULL and UNIQUE chosen by the student for a column; unset fields keep the translation's value. */
export interface ColumnSettings { nullable?: boolean; unique?: boolean }

/**
 * Copy of `s` with the student's column settings and order.
 * Primary key columns stay NOT NULL; columns missing from a stored order keep their place after the ordered ones.
 */
export function applyColumns(s: Schema, columns: Record<string, ColumnSettings>, order: Record<string, string[]>): Schema {
  const out: Schema = JSON.parse(JSON.stringify(s));
  for (const t of out.tables) {
    for (const c of t.columns) {
      const set = columns[columnKey(t.name, c.name)];
      if (!set || t.primaryKey.includes(c.name)) continue;
      if (set.nullable !== undefined) c.nullable = set.nullable;
      const alreadyUnique = t.uniques.some((u) => u.length === 1 && u[0] === c.name);
      if (set.unique && !alreadyUnique) t.uniques.push([c.name]);
      if (set.unique === false) t.uniques = t.uniques.filter((u) => !(u.length === 1 && u[0] === c.name));
    }
    const wanted = order[t.name] ?? [];
    const rank = (name: string) => (wanted.includes(name) ? wanted.indexOf(name) : wanted.length);
    t.columns = t.columns.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c.name) - rank(b.c.name) || a.i - b.i).map((x) => x.c);
  }
  return out;
}

/** True if `column` alone is declared UNIQUE in `t`. */
export const isUnique = (t: Table, column: string) => t.uniques.some((u) => u.length === 1 && u[0] === column);
