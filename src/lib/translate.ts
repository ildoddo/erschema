// Translation phase: turns a restructured ER model into a relational schema, one student choice at a time.
import {
  type Model, type Entity, type Relationship, type Participation,
  get, attributesOf, participationsOf, entities, relationships, isMany,
} from './model';

export const DEFAULT_TYPE = 'VARCHAR(100)';

export interface Column { name: string; type: string; nullable: boolean }
export interface ForeignKey { columns: string[]; table: string; refColumns: string[] }
export interface Table {
  name: string; source: number; columns: Column[];
  primaryKey: string[]; foreignKeys: ForeignKey[]; uniques: string[][];
}
/** `done` lists the ER entities and relationships already translated (including absorbed ones). */
export interface Schema { tables: Table[]; done: number[] }

export type Strategy = 'entity' | 'table' | 'into';
/** `target` (strategy 'into') is the participation whose entity receives the foreign key. */
export interface TranslateStep { id: number; strategy: Strategy; target?: number }
export interface TranslateOption { step: TranslateStep; label: string; description: string; recommended?: boolean }
export interface TranslateStatus { done: boolean; blocked?: string; options: TranslateOption[] }

export const STRATEGIES: Strategy[] = ['entity', 'table', 'into'];
export const emptySchema = (): Schema => ({ tables: [], done: [] });

const nameOf = (m: Model, id: number) => (get(m, id) as Entity).name;
const tableOf = (s: Schema, source: number) => s.tables.find((t) => t.source === source);
const isExternalRel = (m: Model, rid: number) => participationsOf(m, rid).some((p) => p.external);

/** Entities that must be translated before `e`: those identifying it externally. */
function identifyingEntities(m: Model, e: Entity): number[] {
  return m.items
    .filter((i): i is Participation => i.kind === 'participation' && i.entity === e.id && i.external)
    .flatMap((p) => participationsOf(m, p.relationship).filter((q) => q.id !== p.id).map((q) => q.entity));
}

export function translationStatus(m: Model, s: Schema, id: number): TranslateStatus {
  const item = get(m, id);
  if (s.done.includes(id)) return { done: true, options: [] };

  if (item?.kind === 'entity') {
    const missing = [...new Set(identifyingEntities(m, item))].filter((e) => !s.done.includes(e));
    if (missing.length) return { done: false, blocked: `Prima traduci ${missing.map((e) => nameOf(m, e)).join(', ')}, che identifica esternamente ${item.name}.`, options: [] };
    return {
      done: false,
      options: [{
        step: { id, strategy: 'entity' }, label: 'Traduci in tabella', recommended: true,
        description: `Nasce la tabella ${item.name}: gli attributi diventano colonne e l'identificatore la chiave primaria.`,
      }],
    };
  }

  if (item?.kind === 'relationship') {
    if (isExternalRel(m, id)) return { done: false, blocked: 'Questa relazione viene tradotta insieme all\'entità che identifica esternamente.', options: [] };
    const ps = participationsOf(m, id);
    const missing = [...new Set(ps.map((p) => p.entity))].filter((e) => !s.done.includes(e));
    if (missing.length) return { done: false, blocked: `Prima traduci le entità ${missing.map((e) => nameOf(m, e)).join(', ')}.`, options: [] };

    const table: TranslateOption = {
      step: { id, strategy: 'table' }, label: 'Tabella separata',
      description: `Nasce la tabella ${item.name}, con le chiavi delle entità partecipanti come chiavi esterne.`,
    };
    const ones = ps.filter((p) => !isMany(p.card));
    if (ps.length !== 2 || ones.length === 0) return { done: false, options: [{ ...table, recommended: true }] };

    const into = (p: Participation, recommended: boolean): TranslateOption => {
      const other = ps.find((q) => q !== p)!;
      const optional = p.card === '0,1';
      return {
        step: { id, strategy: 'into', target: p.id }, recommended,
        label: `Accorpa in ${nameOf(m, p.entity)}${p.role ? ` (${p.role})` : ''}`,
        description: `${nameOf(m, p.entity)} riceve la chiave esterna verso ${nameOf(m, other.entity)}`
          + `${optional ? ', che può essere NULL' : ''}${ones.length === 2 ? ' e unica' : ''}.`,
      };
    };
    if (ones.length === 1) return { done: false, options: [into(ones[0], true), table] };
    // one-to-one: prefer the side with mandatory participation (no NULLs); both optional → separate table
    const mandatory = ones.find((p) => p.card === '1,1');
    return {
      done: false,
      options: [...ones.map((p) => into(p, p === mandatory)), { ...table, recommended: !mandatory }],
    };
  }
  return { done: true, options: [] };
}

/** `name` if unused in `t`, else `prefix_name`, then numbered until unique. */
function freeColumn(t: { columns: Column[] }, name: string, prefix: string): string {
  const taken = (n: string) => t.columns.some((c) => c.name === n);
  const base = taken(name) ? `${prefix}_${name}` : name;
  let out = base;
  for (let n = 2; taken(out); n++) out = `${base}_${n}`;
  return out;
}

/** Adds to `t` columns referencing the primary key of `ref`; returns the new column names. */
function addReference(t: Table, ref: Table, prefix: string | null, nullable: boolean): string[] {
  const cols = ref.primaryKey.map((pk) => {
    const refCol = ref.columns.find((c) => c.name === pk)!;
    const name = prefix ? freeColumn(t, `${prefix}_${pk}`, ref.name) : freeColumn(t, pk, ref.name);
    t.columns.push({ name, type: refCol.type, nullable });
    return name;
  });
  t.foreignKeys.push({ columns: cols, table: ref.name, refColumns: [...ref.primaryKey] });
  return cols;
}

function addAttributes(t: Table, m: Model, owner: number, forceNullable: boolean, prefix: string) {
  for (const a of attributesOf(m, owner)) {
    t.columns.push({ name: freeColumn(t, a.name, prefix), type: DEFAULT_TYPE, nullable: forceNullable || a.card === '0,1' });
  }
}

const pkFirst = (t: Table) => {
  t.columns.sort((a, b) => Number(t.primaryKey.includes(b.name)) - Number(t.primaryKey.includes(a.name)));
};

function translateEntity(m: Model, s: Schema, e: Entity) {
  const t: Table = { name: e.name, source: e.id, columns: [], primaryKey: [], foreignKeys: [], uniques: [] };
  addAttributes(t, m, e.id, false, e.name);
  t.primaryKey = attributesOf(m, e.id).filter((a) => a.identifier).map((a) => a.name);
  for (const p of m.items.filter((i): i is Participation => i.kind === 'participation' && i.entity === e.id && i.external)) {
    for (const q of participationsOf(m, p.relationship).filter((q) => q.id !== p.id)) {
      t.primaryKey.push(...addReference(t, tableOf(s, q.entity)!, q.role || null, false));
    }
    s.done.push(p.relationship); // the identifying relationship is absorbed into this table
  }
  pkFirst(t);
  s.tables.push(t);
}

function translateRelationship(m: Model, s: Schema, r: Relationship, step: TranslateStep) {
  const ps = participationsOf(m, r.id);
  if (step.strategy === 'into') {
    const target = ps.find((p) => p.id === step.target)!;
    const other = ps.find((p) => p !== target)!;
    const t = tableOf(s, target.entity)!;
    const nullable = target.card === '0,1';
    const cols = addReference(t, tableOf(s, other.entity)!, other.role || null, nullable);
    if (!isMany(other.card)) t.uniques.push(cols);
    addAttributes(t, m, r.id, nullable, r.name);
    return;
  }
  const t: Table = { name: r.name, source: r.id, columns: [], primaryKey: [], foreignKeys: [], uniques: [] };
  const keyCols = ps.map((p) => addReference(t, tableOf(s, p.entity)!, p.role || null, false));
  // key: the side(s) with max cardinality 1 determine the rest; with none, all participants together
  const ones = ps.map((p, i) => (isMany(p.card) ? null : keyCols[i])).filter((c): c is string[] => c !== null);
  if (ps.length === 2 && ones.length) {
    t.primaryKey = ones[0];
    t.uniques.push(...ones.slice(1));
  } else {
    t.primaryKey = keyCols.flat();
  }
  addAttributes(t, m, r.id, false, r.name);
  s.tables.push(t);
}

const sameStep = (a: TranslateStep, b: TranslateStep) => a.id === b.id && a.strategy === b.strategy && a.target === b.target;

export function applyTranslation(m: Model, s: Schema, step: TranslateStep): void {
  const ok = translationStatus(m, s, step.id).options.some((o) => sameStep(o.step, step));
  if (!ok) throw new Error('Passo di traduzione non valido.');
  const item = get(m, step.id)!;
  if (item.kind === 'entity') translateEntity(m, s, item);
  else translateRelationship(m, s, item as Relationship, step);
  s.done.push(step.id);
}

export function replayTranslation(m: Model, steps: TranslateStep[]): Schema {
  const s = emptySchema();
  for (const step of steps) applyTranslation(m, s, step);
  return s;
}

/** Entities and relationships not yet translated. */
export const pendingTranslation = (m: Model, s: Schema) =>
  [...entities(m), ...relationships(m)].filter((i) => !s.done.includes(i.id));

const q = (name: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`);
const list = (cols: string[]) => cols.map(q).join(', ');
const fkClause = (fk: ForeignKey) => `FOREIGN KEY (${list(fk.columns)}) REFERENCES ${q(fk.table)} (${list(fk.refColumns)})`;

/** CREATE TABLE statements; tables are ordered so references come first, cycles fall back to ALTER TABLE. */
export function toSQL(s: Schema): string {
  const ordered: Table[] = [];
  const rest = [...s.tables];
  while (rest.length) {
    const placed = new Set(ordered.map((t) => t.name));
    const i = rest.findIndex((t) => t.foreignKeys.every((fk) => fk.table === t.name || placed.has(fk.table)));
    ordered.push(...rest.splice(Math.max(i, 0), 1));
  }
  const created = new Set<string>();
  const deferred: string[] = [];
  const statements = ordered.map((t) => {
    created.add(t.name);
    const lines = t.columns.map((c) => `  ${q(c.name)} ${c.type}${c.nullable ? '' : ' NOT NULL'}`);
    if (t.primaryKey.length) lines.push(`  PRIMARY KEY (${list(t.primaryKey)})`);
    for (const u of t.uniques) lines.push(`  UNIQUE (${list(u)})`);
    for (const fk of t.foreignKeys) {
      if (created.has(fk.table)) lines.push(`  ${fkClause(fk)}`);
      else deferred.push(`ALTER TABLE ${q(t.name)} ADD ${fkClause(fk)};`);
    }
    return `CREATE TABLE ${q(t.name)} (\n${lines.join(',\n')}\n);`;
  });
  return [...statements, ...deferred].join('\n\n') + '\n';
}

/** Column in linear notation: `name`, `*` if nullable, then `(PK)`, `(FK)` or `(PK, FK)`. */
export function columnLabel(t: Table, c: Column): string {
  const tags = [
    ...(t.primaryKey.includes(c.name) ? ['PK'] : []),
    ...(t.foreignKeys.some((fk) => fk.columns.includes(c.name)) ? ['FK'] : []),
  ];
  return `${c.name}${c.nullable ? '*' : ''}${tags.length ? ` (${tags.join(', ')})` : ''}`;
}

/** "X fa riferimento a T(Y)" line describing a foreign key. */
export const referenceLabel = (fk: ForeignKey) =>
  `${fk.columns.join(', ')} fa riferimento a ${fk.table}(${fk.refColumns.join(', ')})`;

/** Logical schema as plain text, in linear notation with (PK)/(FK) tags, foreign key references and UNIQUE constraints. */
export function toText(s: Schema, title: string): string {
  const heading = `Schema logico${title ? ` - ${title}` : ''}`;
  const tables = s.tables.map((t) => [
    `${t.name}(${t.columns.map((c) => columnLabel(t, c)).join(', ')})`,
    ...t.foreignKeys.map((fk) => `  ${referenceLabel(fk)}`),
    ...t.uniques.map((u) => `  unico: (${u.join(', ')})`),
  ].join('\n'));
  const legend = ['Legenda', ...[
    ['(PK)', 'la colonna fa parte della chiave primaria'],
    ['(FK)', 'la colonna fa parte di una chiave esterna'],
    ['colonna*', 'la colonna può essere NULL'],
    ['X fa riferimento a T(Y)', 'la chiave esterna X punta alla colonna Y della tabella T'],
    ['unico (…)', 'vincolo UNIQUE sulle colonne indicate'],
  ].map(([k, v]) => `  ${k.padEnd(25)}${v}`)].join('\n');
  return [`${heading}\n${'='.repeat(heading.length)}`, ...tables, legend].join('\n\n') + '\n';
}
