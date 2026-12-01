// A project: the ER design plus the student's restructuring, translation and column type choices.
import { type Model, emptyModel, parseModel, cloneModel, moveItem } from './model';
import { type RestructureStep, RESTRUCTURE_OPS, replayRestructuring } from './restructure';
import { type TranslateStep, STRATEGIES, replayTranslation } from './translate';
import { parseType } from './types';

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
}

export const emptyProject = (): Project =>
  ({ version: 2, phase: 'design', design: emptyModel(), restructure: [], translate: [], types: {}, layout: {} });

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
  // types and layout were added later: older version 2 files have neither
  const types = data.types ?? {};
  const typesOk = typeof types === 'object' && !Array.isArray(types) &&
    Object.values(types).every((t) => typeof t === 'string' && parseType(t) !== null);
  if (!typesOk) throw new Error('File .er non valido: tipi delle colonne non riconosciuti.');
  const layout = data.layout ?? {};
  const layoutOk = typeof layout === 'object' && !Array.isArray(layout) &&
    Object.entries(layout).every(([k, v]) => /^\d+$/.test(k) && Array.isArray(v) && v.length === 2 && v.every(Number.isFinite));
  if (!layoutOk) throw new Error('File .er non valido: posizioni malformate.');
  const project: Project = {
    version: 2, phase: data.phase, design,
    restructure: data.restructure.map((s: RestructureStep) => ({ op: s.op, id: s.id })),
    translate: data.translate.map((s: TranslateStep) => ({ id: s.id, strategy: s.strategy, ...(s.target !== undefined && { target: s.target }) })),
    types: { ...types },
    layout: { ...layout },
  };
  // the stored choices must still apply to the stored design
  replayTranslation(replayRestructuring(project.design, project.restructure), project.translate);
  return project;
}
