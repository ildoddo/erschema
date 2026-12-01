// Textual ER code (read-only view of the model), same keywords as designER's `er` language.
import { type Model, type Card, type Attribute, attributesOf, participationsOf, entities, relationships, generalizations, get } from './model';

const PART_CARD: Record<Card, string> = { '0,1': 'zero..one', '1,1': 'one..one', '0,N': 'zero..many', '1,N': 'one..many' };
const ATTR_CARD: Record<Card, string> = { '0,1': ' optional', '1,1': '', '0,N': ' optional multi', '1,N': ' multi' };

function attrLines(m: Model, owner: number, indent: string): string[] {
  return attributesOf(m, owner).flatMap((a: Attribute) => {
    const head = `${indent}${a.identifier ? 'id ' : ''}${a.name}${ATTR_CARD[a.card]}`;
    const subs = attrLines(m, a.id, indent + '  ');
    return subs.length ? [`${head} {`, ...subs, `${indent}}`] : [head];
  });
}

const block = (head: string, body: string[]) => (body.length ? [`${head} {`, ...body, '}'] : [head]);

export function toERCode(m: Model): string {
  const name = (id: number) => (get(m, id) as { name?: string } | undefined)?.name ?? '?';
  const sections: string[][] = [];

  const ents = entities(m).map((e) => block(`entity ${e.name}`, attrLines(m, e.id, '  ')).join('\n'));
  if (ents.length) sections.push(['/* Entities */', ...ents]);

  const rels = relationships(m).map((r) => {
    const parts = participationsOf(m, r.id).map((p) =>
      `  ${name(p.entity)}${p.role ? ` as ${p.role}` : ''} ${PART_CARD[p.card]}${p.external ? ' external' : ''}`);
    return block(`relationship ${r.name}`, [...parts, ...attrLines(m, r.id, '  ')]).join('\n');
  });
  if (rels.length) sections.push(['/* Relationships */', ...rels]);

  const gens = generalizations(m).map((g) =>
    `generalization ${name(g.parent)} ${g.total ? 'total' : 'partial'} ${g.exclusive ? 'exclusive' : 'overlapping'} {\n  ${g.children.map(name).join(', ')}\n}`);
  if (gens.length) sections.push(['/* Generalizations */', ...gens]);

  return sections.map((s) => s.join('\n')).join('\n\n');
}
