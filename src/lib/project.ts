// A project: the ER design plus the student's restructuring, translation and column type choices.
import { type Model, emptyModel, parseModel, cloneModel, moveItem } from './model';
import { type RestructureStep, RESTRUCTURE_OPS, replayRestructuring } from './restructure';
import { type TranslateStep, type Schema, STRATEGIES, replayTranslation } from './translate';
import { parseType, columnKey, type ColumnSettings } from './types';

export type Phase = 'design' | 'restructure' | 'translate' | 'schema';
export const PHASES: Phase[] = ['design', 'restructure', 'translate', 'schema'];

export interface Project {
  version: 2;
  phase: Phase;
  design: Model;
  restructure: RestructureStep[];
  translate: TranslateStep[];
  /** Column types set by the student, keyed by `table.column`; the rest use the default type. */
  types: Record<string, string>;
  /** Positions moved by the student in the restructured diagram, keyed by item id; the design is untouched. */
  layout: Record<string, [number, number]>;
  /** NULL / UNIQUE set by the student, keyed by `table.column`. */
  columns: Record<string, ColumnSettings>;
  /** Column order chosen by the student, keyed by table name. */
  order: Record<string, string[]>;
}

export const emptyProject = (): Project => ({
  version: 2, phase: 'design', design: emptyModel(), restructure: [], translate: [], types: {}, layout: {}, columns: {}, order: {},
});

/** Copy of `m` with the saved positions applied. */
export function applyLayout(m: Model, layout: Record<string, [number, number]>): Model {
  const out = cloneModel(m);
  for (const i of out.items) {
    const pos = layout[i.id];
    if (pos && 'x' in i) [i.x, i.y] = pos;
  }
  return out;
}

/** Layout entries for moving item `id` (and the attributes hanging from it) by dx, dy in model `m`. */
export function layoutAfterMove(m: Model, id: number, dx: number, dy: number): Record<string, [number, number]> {
  const moved = cloneModel(m);
  moveItem(moved, id, dx, dy);
  const changes: Record<string, [number, number]> = {};
  moved.items.forEach((i, k) => {
    const before = m.items[k];
    if ('x' in i && 'x' in before && (i.x !== before.x || i.y !== before.y)) changes[i.id] = [i.x, i.y];
  });
  return changes;
}

export const serializeProject = (p: Project): string => JSON.stringify(p);

const isId = (v: unknown) => typeof v === 'number' && Number.isInteger(v);

/** Parses a project file (or a version 1 file holding only the ER design); throws if malformed. */
export function deserializeProject(text: string): Project {
  const data = JSON.parse(text);
  if (data?.version === 1) return { ...emptyProject(), design: parseModel(data) };
  if (data?.version !== 2) throw new Error('Formato file non supportato.');
  const design = parseModel(data.design);
  const stepsOk =
    PHASES.includes(data.phase) &&
    Array.isArray(data.restructure) &&
    data.restructure.every((s: any) => isId(s?.id) && RESTRUCTURE_OPS.includes(s.op)) &&
    Array.isArray(data.translate) &&
    data.translate.every((s: any) => isId(s?.id) && STRATEGIES.includes(s.strategy) && (s.target === undefined || isId(s.target)));
  if (!stepsOk) throw new Error('File .er non valido: scelte di ristrutturazione o traduzione malformate.');
  // types, layout, columns and order were added later: older version 2 files may lack them
  const types = data.types ?? {};
  const typesOk = typeof types === 'object' && !Array.isArray(types) &&
    Object.values(types).every((t) => typeof t === 'string' && parseType(t) !== null);
  if (!typesOk) throw new Error('File .er non valido: tipi delle colonne non riconosciuti.');
  const layout = data.layout ?? {};
  const layoutOk = typeof layout === 'object' && !Array.isArray(layout) &&
    Object.entries(layout).every(([k, v]) => /^\d+$/.test(k) && Array.isArray(v) && v.length === 2 && v.every(Number.isFinite));
  if (!layoutOk) throw new Error('File .er non valido: posizioni malformate.');
  const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const isBoolOrUnset = (v: unknown) => v === undefined || typeof v === 'boolean';
  const columns = data.columns ?? {};
  const order = data.order ?? {};
  const columnsOk = isRecord(columns) &&
    Object.values(columns).every((c) => isRecord(c) && isBoolOrUnset(c.nullable) && isBoolOrUnset(c.unique));
  const orderOk = isRecord(order) &&
    Object.values(order).every((o) => Array.isArray(o) && o.every((n) => typeof n === 'string'));
  if (!columnsOk || !orderOk) throw new Error('File .er non valido: impostazioni delle colonne malformate.');
  const project: Project = {
    version: 2, phase: data.phase, design,
    restructure: data.restructure.map((s: RestructureStep) => ({ op: s.op, id: s.id })),
    translate: data.translate.map((s: TranslateStep) => ({ id: s.id, strategy: s.strategy, ...(s.target !== undefined && { target: s.target }) })),
    types: { ...types },
    layout: { ...layout },
    columns: Object.fromEntries(Object.entries(columns as Record<string, ColumnSettings>)
      .map(([k, c]) => [k, { ...(c.nullable !== undefined && { nullable: c.nullable }), ...(c.unique !== undefined && { unique: c.unique }) }])),
    order: { ...(order as Record<string, string[]>) },
  };
  // the stored choices must still apply to the stored design
  replayTranslation(replayRestructuring(project.design, project.restructure), project.translate);
  return project;
}

/**
 * Removes settings that no longer refer to anything; mutates `p` and returns true if something was removed.
 * Positions are checked against the restructured model; column settings only against a complete translation,
 * since a table that is not translated yet is not orphaned.
 */
export function pruneOrphans(p: Project, restructured: Model | null, schema: Schema | null, translationComplete: boolean): boolean {
  let changed = false;
  const drop = (rec: Record<string, unknown>, key: string) => { delete rec[key]; changed = true; };

  if (restructured) {
    const ids = new Set(restructured.items.filter((i) => 'x' in i).map((i) => String(i.id)));
    for (const k of Object.keys(p.layout)) if (!ids.has(k)) drop(p.layout, k);
  }

  if (schema && translationComplete) {
    const keys = new Set(schema.tables.flatMap((t) => t.columns.map((c) => columnKey(t.name, c.name))));
    for (const k of Object.keys(p.types)) if (!keys.has(k)) drop(p.types, k);
    for (const k of Object.keys(p.columns)) if (!keys.has(k)) drop(p.columns, k);
    for (const [table, names] of Object.entries(p.order)) {
      const t = schema.tables.find((t) => t.name === table);
      const kept = t ? names.filter((n) => t.columns.some((c) => c.name === n)) : [];
      if (!kept.length) drop(p.order, table);
      else if (kept.length !== names.length) { p.order[table] = kept; changed = true; }
    }
  }
  return changed;
}
