// ER model: plain JSON-serializable data plus operations that mutate it.

export type Card = '0,1' | '1,1' | '0,N' | '1,N';
export const CARDS: Card[] = ['0,1', '1,1', '0,N', '1,N'];
export const isMany = (c: Card) => c.endsWith('N');

export interface Entity { kind: 'entity'; id: number; name: string; x: number; y: number }
export interface Relationship { kind: 'relationship'; id: number; name: string; x: number; y: number }
export interface Attribute {
  kind: 'attribute'; id: number; name: string; x: number; y: number;
  owner: number; card: Card; identifier: boolean;
}
export interface Participation {
  kind: 'participation'; id: number; relationship: number; entity: number;
  card: Card; role: string; external: boolean;
}
export interface Generalization {
  kind: 'generalization'; id: number; parent: number; children: number[];
  total: boolean; exclusive: boolean;
}
export type Item = Entity | Relationship | Attribute | Participation | Generalization;
export type Node = Entity | Relationship | Attribute;

export interface Model { version: 1; nextId: number; items: Item[] }

export const FORMAT_VERSION = 1;

export function emptyModel(): Model {
  return { version: 1, nextId: 1, items: [] };
}

// shortcut: linear lookups, fine for classroom-sized diagrams; index by id if models grow to thousands of items
export function get(m: Model, id: number | null | undefined): Item | undefined {
  return m.items.find((i) => i.id === id);
}
export const entities = (m: Model) => m.items.filter((i): i is Entity => i.kind === 'entity');
export const relationships = (m: Model) => m.items.filter((i): i is Relationship => i.kind === 'relationship');
export const attributesOf = (m: Model, owner: number) =>
  m.items.filter((i): i is Attribute => i.kind === 'attribute' && i.owner === owner);
export const participationsOf = (m: Model, relationship: number) =>
  m.items.filter((i): i is Participation => i.kind === 'participation' && i.relationship === relationship);
export const generalizations = (m: Model) =>
  m.items.filter((i): i is Generalization => i.kind === 'generalization');

function uniqueName(taken: string[], base: string): string {
  for (let n = 1; ; n++) if (!taken.includes(base + n)) return base + n;
}

/** `name` itself if free, otherwise `name_2`, `name_3`, … */
export function freeName(taken: string[], name: string): string {
  if (!taken.includes(name)) return name;
  for (let n = 2; ; n++) if (!taken.includes(`${name}_${n}`)) return `${name}_${n}`;
}

/** Deep copy that also works on Svelte $state proxies (structuredClone does not). */
export const cloneModel = (m: Model): Model => JSON.parse(JSON.stringify(m));

function add<T extends Item>(m: Model, item: Omit<T, 'id'>): T {
  const full = { ...item, id: m.nextId++ } as T;
  m.items.push(full);
  return full;
}

export const topLevelNames = (m: Model) => [...entities(m), ...relationships(m)].map((i) => i.name);

export function addEntity(m: Model, x: number, y: number): Entity {
  return add<Entity>(m, { kind: 'entity', name: uniqueName(topLevelNames(m), 'ENTITY'), x, y });
}

export function addRelationship(m: Model, x: number, y: number): Relationship {
  return add<Relationship>(m, { kind: 'relationship', name: uniqueName(topLevelNames(m), 'RELATION'), x, y });
}

/** True when `id` is an attribute nested inside another attribute (no further nesting allowed). */
export const isSubattribute = (m: Model, id: number) => {
  const i = get(m, id);
  return i?.kind === 'attribute' && get(m, i.owner)?.kind === 'attribute';
};

/** Where the next attribute of `owner` goes: fanned out above it, alternating right/left. */
export function attributeSlot(m: Model, owner: Node): [number, number] {
  const n = attributesOf(m, owner.id).length;
  return [owner.x + (n % 2 ? -1 : 1) * (30 + 40 * Math.floor(n / 2)), owner.y - (owner.kind === 'attribute' ? 45 : 70)];
}

export function addAttribute(m: Model, ownerId: number): Attribute | undefined {
  const owner = get(m, ownerId);
  if (!owner || !('x' in owner) || isSubattribute(m, ownerId)) return;
  const siblings = attributesOf(m, ownerId);
  const [x, y] = attributeSlot(m, owner);
  return add<Attribute>(m, {
    kind: 'attribute', name: uniqueName(siblings.map((s) => s.name), 'attr'),
    x, y, owner: ownerId, card: '1,1', identifier: false,
  });
}

export function addParticipation(m: Model, relationship: number, entity: number): Participation | undefined {
  if (get(m, relationship)?.kind !== 'relationship' || get(m, entity)?.kind !== 'entity') return;
  return add<Participation>(m, { kind: 'participation', relationship, entity, card: '0,N', role: '', external: false });
}

/** Whether dragging a link from `from` onto `to` does something (see `connect`). */
export function canConnect(m: Model, from: number, to: number): boolean {
  const a = get(m, from)?.kind, b = get(m, to)?.kind;
  return (a === 'entity' && b === 'relationship') || (a === 'relationship' && b === 'entity') ||
    (a === 'entity' && b === 'entity' && from !== to);
}

/**
 * Result of dragging a link between two nodes: entity and relationship get a participation,
 * two distinct entities get a new relationship between them. Returns the created item.
 */
export function connect(m: Model, from: number, to: number): Participation | Relationship | undefined {
  if (!canConnect(m, from, to)) return;
  const a = get(m, from) as Entity | Relationship, b = get(m, to) as Entity | Relationship;
  if (a.kind === 'relationship') return addParticipation(m, a.id, b.id);
  if (b.kind === 'relationship') return addParticipation(m, b.id, a.id);
  const r = addRelationship(m, (a.x + b.x) / 2, (a.y + b.y) / 2);
  addParticipation(m, r.id, a.id);
  addParticipation(m, r.id, b.id);
  return r;
}

/** Makes `child` a specialization of `parent`, reusing the parent's generalization if it has one. */
export function addChild(m: Model, parent: number, child: number): Generalization | undefined {
  if (get(m, parent)?.kind !== 'entity' || get(m, child)?.kind !== 'entity') return;
  let g = generalizations(m).find((g) => g.parent === parent);
  if (!g) g = add<Generalization>(m, { kind: 'generalization', parent, children: [], total: false, exclusive: true });
  if (!g.children.includes(child)) g.children.push(child);
  return g;
}

/** Ids of an item plus everything that cannot exist without it. */
function dependents(m: Model, id: number): Set<number> {
  const out = new Set<number>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const i of m.items) {
      if (out.has(i.id)) continue;
      const dead =
        (i.kind === 'attribute' && out.has(i.owner)) ||
        (i.kind === 'participation' && (out.has(i.relationship) || out.has(i.entity))) ||
        (i.kind === 'generalization' && out.has(i.parent));
      if (dead) { out.add(i.id); grew = true; }
    }
  }
  return out;
}

export function deleteItem(m: Model, id: number): void {
  const gone = dependents(m, id);
  m.items = m.items.filter((i) => !gone.has(i.id));
  for (const g of generalizations(m)) g.children = g.children.filter((c) => !gone.has(c));
  m.items = m.items.filter((i) => i.kind !== 'generalization' || i.children.length > 0);
}

/** Moves a node together with the attributes hanging from it. */
export function moveItem(m: Model, id: number, dx: number, dy: number): void {
  for (const dep of dependents(m, id)) {
    const i = get(m, dep);
    if (i && 'x' in i && (dep === id || i.kind === 'attribute')) { i.x += dx; i.y += dy; }
  }
}

export function serialize(m: Model): string {
  return JSON.stringify(m);
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isCard = (v: unknown): v is Card => CARDS.includes(v as Card);

function validItem(i: any): i is Item {
  if (!i || !isNum(i.id)) return false;
  const node = isStr(i.name) && isNum(i.x) && isNum(i.y);
  switch (i.kind) {
    case 'entity':
    case 'relationship': return node;
    case 'attribute': return node && isNum(i.owner) && isCard(i.card) && typeof i.identifier === 'boolean';
    case 'participation':
      return isNum(i.relationship) && isNum(i.entity) && isCard(i.card) && isStr(i.role) && typeof i.external === 'boolean';
    case 'generalization':
      return isNum(i.parent) && Array.isArray(i.children) && i.children.every(isNum)
        && typeof i.total === 'boolean' && typeof i.exclusive === 'boolean';
    default: return false;
  }
}

/** Parses a .er model file; throws on anything that is not a well-formed model. */
export const deserialize = (text: string): Model => parseModel(JSON.parse(text));

/** Checks already-parsed JSON data and returns it as a model; throws if malformed. */
export function parseModel(data: any): Model {
  if (data?.version !== FORMAT_VERSION) throw new Error('Formato file non supportato.');
  if (!isNum(data.nextId) || !Array.isArray(data.items) || !data.items.every(validItem)) {
    throw new Error('File .er non valido.');
  }
  const items = data.items as Item[];
  const ids = new Set(items.map((i) => i.id));
  if (ids.size !== items.length || items.some((i) => i.id >= data.nextId)) {
    throw new Error('File .er non valido: id duplicati o incoerenti.');
  }
  // references must point at existing items of the right kind
  const kindOf = (id: number) => get({ version: 1, nextId: 0, items }, id)?.kind;
  const refsOk = items.every((i) =>
    i.kind === 'attribute' ? ['entity', 'relationship', 'attribute'].includes(kindOf(i.owner) ?? '')
    : i.kind === 'participation' ? kindOf(i.relationship) === 'relationship' && kindOf(i.entity) === 'entity'
    : i.kind === 'generalization' ? kindOf(i.parent) === 'entity' && i.children.every((c) => kindOf(c) === 'entity')
    : true);
  if (!refsOk) throw new Error('File .er non valido: riferimenti mancanti.');
  return { version: 1, nextId: data.nextId, items };
}
