// Validation rules for the ER design phase (ported from designER, messages in Italian).
import {
  type Model, type Item, attributesOf, participationsOf, generalizations, entities, relationships,
  isMany, isSubattribute,
} from './model';

export interface Issues { errors: string[]; warnings: string[] }

const dupNames = (names: string[]) => names.some((n, i) => names.indexOf(n) !== i);

export function validate(m: Model): Map<number, Issues> {
  const out = new Map<number, Issues>();
  const issues = (id: number) => {
    let i = out.get(id);
    if (!i) out.set(id, (i = { errors: [], warnings: [] }));
    return i;
  };
  const err = (id: number, msg: string) => issues(id).errors.push(msg);
  const warn = (id: number, msg: string) => issues(id).warnings.push(msg);
  const gens = generalizations(m);
  const parts = m.items.filter((i) => i.kind === 'participation');

  const topLevel = [...entities(m), ...relationships(m)];
  for (const i of m.items) {
    if ('name' in i && !i.name.trim()) err(i.id, 'Il nome non può essere vuoto.');
  }
  for (const i of topLevel) {
    if (topLevel.some((o) => o !== i && o.name === i.name)) err(i.id, 'Esiste già un\'entità o relazione con questo nome.');
  }

  for (const e of entities(m)) {
    const attrs = attributesOf(m, e.id);
    const ids = attrs.filter((a) => a.identifier);
    const ext = parts.filter((p) => p.entity === e.id && p.external);
    const parentsOf = gens.filter((g) => g.children.includes(e.id));
    const isChild = parentsOf.length > 0;
    const isParent = gens.some((g) => g.parent === e.id);

    if (parentsOf.length > 1) err(e.id, 'Un\'entità non può avere più di un padre.');
    if (isChild && isParent) err(e.id, 'Un\'entità non può essere contemporaneamente padre e figlia.');
    if (isChild && (ids.length || ext.length)) err(e.id, 'Un\'entità figlia non deve avere identificatori interni o esterni.');
    if (!isChild && !ids.length && !ext.length) err(e.id, 'L\'entità non ha un identificatore interno o esterno.');
    if (dupNames(attrs.map((a) => a.name))) err(e.id, 'L\'entità ha più attributi con lo stesso nome.');
    if (!attrs.some((a) => !a.identifier)) warn(e.id, 'L\'entità non ha attributi (a parte gli identificatori).');
  }

  for (const r of relationships(m)) {
    const ps = participationsOf(m, r.id);
    const attrs = attributesOf(m, r.id);
    const ents = ps.map((p) => p.entity);
    const recursive = ents.some((e, i) => ents.indexOf(e) !== i);
    const external = ps.some((p) => p.external);

    if (ps.length < 2) err(r.id, 'La relazione deve avere almeno due partecipazioni (collegamenti a entità).');
    if (ps.length > 3) err(r.id, 'Una relazione può avere al massimo tre entità partecipanti.');
    if (recursive && ps.some((p) => !p.role.trim())) err(r.id, 'Una relazione ricorsiva richiede di specificare i ruoli di partecipazione.');
    if (dupNames(attrs.map((a) => a.name))) err(r.id, 'La relazione ha più attributi con lo stesso nome.');
    if (external && attrs.length) err(r.id, 'Una relazione coinvolta in un\'identificazione esterna non può avere attributi.');
    if (external && recursive) err(r.id, 'Una relazione coinvolta in un\'identificazione esterna non può essere ricorsiva.');
  }

  for (const a of m.items) {
    if (a.kind !== 'attribute') continue;
    const subs = attributesOf(m, a.id);
    const ownerKind = m.items.find((o) => o.id === a.owner)?.kind;
    if (a.identifier && ownerKind !== 'entity') err(a.id, 'Solo gli attributi di entità possono essere identificatori.');
    // restructuring turns a multivalue attribute into an entity, which only works for entity attributes
    if (ownerKind === 'relationship' && isMany(a.card)) err(a.id, 'Gli attributi di una relazione non possono essere multivalore.');
    if (a.identifier && subs.length) err(a.id, 'Gli attributi composti non possono essere identificatori.');
    if (a.identifier && a.card !== '1,1') err(a.id, 'Un attributo identificatore deve avere cardinalità (1,1).');
    if (subs.length && isMany(a.card)) err(a.id, 'Gli attributi multivalore non possono essere composti.');
    if (subs.length && isSubattribute(m, a.id)) err(a.id, 'Un sottoattributo non può avere sottoattributi.');
    if (dupNames(subs.map((s) => s.name))) err(a.id, 'L\'attributo ha più sottoattributi con lo stesso nome.');
  }

  for (const p of parts) {
    if (p.external && p.card !== '1,1') err(p.id, 'L\'identificazione esterna richiede una partecipazione (1,1).');
  }

  for (const g of gens) {
    if (g.children.includes(g.parent)) err(g.id, 'Un\'entità non può generalizzare sé stessa.');
    if (g.children.length === 1 && (g.total || !g.exclusive)) {
      err(g.id, 'Una generalizzazione con un solo figlio (subset) deve essere (p,e).');
    }
  }

  return out;
}

export const hasErrors = (issues: Map<number, Issues>) => [...issues.values()].some((i) => i.errors.length > 0);

export const KIND_LABEL: Record<Item['kind'], string> = {
  entity: 'Entità', relationship: 'Relazione', attribute: 'Attributo',
  participation: 'Partecipazione', generalization: 'Generalizzazione',
};

/** Item label for error lists. */
export function describe(m: Model, i: Item): string {
  const name = (id: number) => m.items.find((o) => o.id === id && 'name' in o) as { name: string } | undefined;
  switch (i.kind) {
    case 'participation': return `${name(i.relationship)?.name ?? '?'} — ${name(i.entity)?.name ?? '?'}`;
    case 'generalization': return name(i.parent)?.name ?? '?';
    default: return i.name;
  }
}
