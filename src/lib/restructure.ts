// Restructuring phase: removes generalizations, composite and multivalue attributes from an ER model.
// The project stores only the student's choices (steps) and replays them on a copy of the design.
import {
  type Model, type Item, type Card, type Entity, type Relationship, type Attribute, type Participation,
  type Generalization, type Node,
  get, attributesOf, participationsOf, isMany, addEntity, addRelationship, addAttribute, addParticipation,
  deleteItem, moveItem, freeName, topLevelNames, attributeSlot, cloneModel,
} from './model';

export type RestructureOp = 'collapseUp' | 'collapseDown' | 'substitute' | 'split' | 'merge' | 'multivalueToEntity';
export interface RestructureStep { op: RestructureOp; id: number }
export interface RestructureOption { op: RestructureOp; label: string; description: string; disabled?: string }

export const RESTRUCTURE_OPS: RestructureOp[] = ['collapseUp', 'collapseDown', 'substitute', 'split', 'merge', 'multivalueToEntity'];

/** Same cardinality with minimum 0: the instance may no longer be required to participate. */
const optional = (c: Card): Card => (c === '1,1' ? '0,1' : c === '1,N' ? '0,N' : c);
const mid = (a: Node, b: Node): [number, number] => [(a.x + b.x) / 2, (a.y + b.y) / 2];
const participationsOfEntity = (m: Model, entity: number) =>
  m.items.filter((i): i is Participation => i.kind === 'participation' && i.entity === entity);

/** Items that still need restructuring: generalizations first, as designER recommends. */
export function pendingRestructuring(m: Model): Item[] {
  const gens = m.items.filter((i) => i.kind === 'generalization');
  const attrs = m.items.filter((i): i is Attribute =>
    i.kind === 'attribute' && (attributesOf(m, i.id).length > 0 || isMany(i.card)));
  return [...gens, ...attrs];
}

export function restructureOptions(m: Model, id: number): RestructureOption[] {
  const i = get(m, id);
  if (i?.kind === 'generalization') {
    const parent = get(m, i.parent) as Entity;
    const rels = participationsOfEntity(m, parent.id).map((p) => p.relationship);
    const recursive = rels.some((r, k) => rels.indexOf(r) !== k);
    const identifies = rels.some((r) => participationsOf(m, r).some((q) => q.external && q.entity !== parent.id));
    return [
      {
        op: 'collapseUp', label: 'Accorpa le figlie nel padre',
        description: `Le figlie spariscono: i loro attributi e le loro relazioni passano a ${parent.name} come opzionali, e un attributo indica il tipo.`,
      },
      {
        op: 'collapseDown', label: 'Accorpa il padre nelle figlie',
        description: `${parent.name} sparisce: attributi, identificatore e relazioni vengono copiati in ogni figlia.`,
        disabled: !(i.total && i.exclusive) ? 'Possibile solo se la generalizzazione è totale ed esclusiva.'
          : recursive ? `${parent.name} partecipa a una relazione ricorsiva.`
          : identifies ? `${parent.name} identifica esternamente un'altra entità.`
          : undefined,
      },
      {
        op: 'substitute', label: 'Sostituisci con relazioni',
        description: `Ogni figlia resta un'entità, collegata a ${parent.name} da una relazione che la identifica esternamente.`,
      },
    ];
  }
  if (i?.kind === 'attribute' && attributesOf(m, i.id).length) {
    return [
      { op: 'split', label: 'Dividi nei sottoattributi', description: `Ogni sottoattributo diventa un attributo semplice (${i.name}_…).` },
      { op: 'merge', label: 'Fondi in un unico attributo', description: `I sottoattributi vengono eliminati e resta l'attributo semplice ${i.name}.` },
    ];
  }
  if (i?.kind === 'attribute' && isMany(i.card)) {
    return [{
      op: 'multivalueToEntity', label: 'Trasforma in entità',
      description: `Nasce l'entità ${i.name.toUpperCase()}, identificata dal valore, collegata da una relazione molti-a-molti.`,
      disabled: get(m, i.owner)?.kind !== 'entity' ? 'Solo gli attributi di entità si possono trasformare.' : undefined,
    }];
  }
  return [];
}

function copyAttribute(m: Model, a: Attribute, owner: number, name: string): Attribute {
  const c = addAttribute(m, owner)!;
  Object.assign(c, { name, card: a.card, identifier: a.identifier });
  for (const s of attributesOf(m, a.id)) Object.assign(addAttribute(m, c.id)!, { name: s.name, card: s.card });
  return c;
}

function collapseUp(m: Model, g: Generalization) {
  const parent = get(m, g.parent) as Entity;
  const taken = attributesOf(m, parent.id).map((a) => a.name);
  const addFlag = (name: string, card: Card) => {
    const a = Object.assign(addAttribute(m, parent.id)!, { name: freeName(taken, name), card });
    taken.push(a.name);
  };
  // discriminator: one "tipo" attribute if exclusive, one flag per child if overlapping
  if (g.exclusive) addFlag('tipo', g.total ? '1,1' : '0,1');
  else for (const c of g.children) addFlag(`tipo_${(get(m, c) as Entity).name}`, '1,1');

  for (const cid of g.children) {
    const child = get(m, cid) as Entity;
    for (const a of attributesOf(m, cid)) {
      const [x, y] = attributeSlot(m, parent);
      moveItem(m, a.id, x - a.x, y - a.y);
      a.owner = parent.id;
      a.card = optional(a.card);
      a.identifier = false;
      a.name = freeName(taken, taken.includes(a.name) ? `${child.name}_${a.name}` : a.name);
      taken.push(a.name);
    }
    for (const p of participationsOfEntity(m, cid)) {
      p.entity = parent.id;
      p.card = optional(p.card);
    }
  }
  const children = [...g.children];
  deleteItem(m, g.id);
  for (const c of children) deleteItem(m, c);
}

function collapseDown(m: Model, g: Generalization) {
  const parent = get(m, g.parent) as Entity;
  const children = g.children.map((c) => get(m, c) as Entity);
  for (const child of children) {
    const taken = attributesOf(m, child.id).map((a) => a.name);
    for (const a of attributesOf(m, parent.id)) {
      const name = freeName(taken, taken.includes(a.name) ? `${parent.name}_${a.name}` : a.name);
      taken.push(copyAttribute(m, a, child.id, name).name);
    }
  }
  const rels = [...new Set(participationsOfEntity(m, parent.id).map((p) => p.relationship))];
  for (const rid of rels) {
    const r = get(m, rid) as Relationship;
    for (const child of children) {
      const [x, y] = mid(r, child);
      const copy = Object.assign(addRelationship(m, x, y), { name: freeName(topLevelNames(m), `${r.name}_${child.name}`) });
      for (const a of attributesOf(m, r.id)) copyAttribute(m, a, copy.id, a.name);
      for (const q of participationsOf(m, r.id)) {
        const isParent = q.entity === parent.id;
        const p = addParticipation(m, copy.id, isParent ? child.id : q.entity)!;
        // the other side now relates to one child only, so its participation becomes optional
        Object.assign(p, { card: isParent ? q.card : optional(q.card), role: q.role, external: q.external });
      }
    }
    deleteItem(m, r.id);
  }
  deleteItem(m, g.id);
  deleteItem(m, parent.id);
}

function substitute(m: Model, g: Generalization) {
  const parent = get(m, g.parent) as Entity;
  for (const cid of g.children) {
    const child = get(m, cid) as Entity;
    const [x, y] = mid(parent, child);
    const r = Object.assign(addRelationship(m, x, y), { name: freeName(topLevelNames(m), `ISA_${child.name}`) });
    Object.assign(addParticipation(m, r.id, child.id)!, { card: '1,1', external: true });
    Object.assign(addParticipation(m, r.id, parent.id)!, { card: '0,1' });
  }
  deleteItem(m, g.id);
}

function split(m: Model, a: Attribute) {
  const taken = attributesOf(m, a.owner).map((s) => s.name);
  for (const s of attributesOf(m, a.id)) {
    Object.assign(s, { owner: a.owner, card: a.card, name: freeName(taken, `${a.name}_${s.name}`) });
    taken.push(s.name);
  }
  deleteItem(m, a.id);
}

function merge(m: Model, a: Attribute) {
  for (const s of attributesOf(m, a.id)) deleteItem(m, s.id);
}

function multivalueToEntity(m: Model, a: Attribute) {
  const owner = get(m, a.owner) as Entity;
  const dx = a.x - owner.x, dy = a.y - owner.y;
  const e = Object.assign(addEntity(m, owner.x + dx * 2.6, owner.y + dy * 2.6), { name: freeName(topLevelNames(m), a.name.toUpperCase()) });
  Object.assign(addAttribute(m, e.id)!, { name: a.name, identifier: true });
  const r = Object.assign(addRelationship(m, owner.x + dx * 1.3, owner.y + dy * 1.3), { name: freeName(topLevelNames(m), `${owner.name}_${e.name}`) });
  Object.assign(addParticipation(m, r.id, owner.id)!, { card: a.card });
  Object.assign(addParticipation(m, r.id, e.id)!, { card: '1,N' });
  deleteItem(m, a.id);
}

export function applyRestructure(m: Model, step: RestructureStep): void {
  const option = restructureOptions(m, step.id).find((o) => o.op === step.op);
  if (!option || option.disabled) throw new Error('Passo di ristrutturazione non valido.');
  const i = get(m, step.id)!;
  switch (step.op) {
    case 'collapseUp': return collapseUp(m, i as Generalization);
    case 'collapseDown': return collapseDown(m, i as Generalization);
    case 'substitute': return substitute(m, i as Generalization);
    case 'split': return split(m, i as Attribute);
    case 'merge': return merge(m, i as Attribute);
    case 'multivalueToEntity': return multivalueToEntity(m, i as Attribute);
  }
}

/** The restructured model: a copy of `design` with every step applied in order. Throws on an invalid step. */
export function replayRestructuring(design: Model, steps: RestructureStep[]): Model {
  const m = cloneModel(design);
  for (const s of steps) applyRestructure(m, s);
  return m;
}
