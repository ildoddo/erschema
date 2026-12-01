// A project: the ER design plus the student's restructuring, translation and column type choices.
import { type Model, emptyModel, parseModel } from './model';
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
}

export const emptyProject = (): Project =>
  ({ version: 2, phase: 'design', design: emptyModel(), restructure: [], translate: [], types: {} });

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
  // types were added later: older version 2 files have none
  const types = data.types ?? {};
  const typesOk = typeof types === 'object' && !Array.isArray(types) &&
    Object.values(types).every((t) => typeof t === 'string' && parseType(t) !== null);
  if (!typesOk) throw new Error('File .er non valido: tipi delle colonne non riconosciuti.');
  const project: Project = {
    version: 2, phase: data.phase, design,
    restructure: data.restructure.map((s: RestructureStep) => ({ op: s.op, id: s.id })),
    translate: data.translate.map((s: TranslateStep) => ({ id: s.id, strategy: s.strategy, ...(s.target !== undefined && { target: s.target }) })),
    types: { ...types },
  };
  // the stored choices must still apply to the stored design
  replayTranslation(replayRestructuring(project.design, project.restructure), project.translate);
  return project;
}
