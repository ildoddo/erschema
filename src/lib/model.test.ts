import { describe, it, expect } from 'vitest';
import {
  emptyModel, addEntity, addRelationship, addAttribute, addParticipation, addChild,
  deleteItem, moveItem, serialize, deserialize, get, connect, canConnect, participationsOf,
  type Model, type Attribute, type Participation,
} from './model';
import { validate } from './validate';
import { toERCode } from './ercode';

/** STUDENTE(id Matricola, Nome) --ESAME(Voto)-- CORSO(id Codice) */
function school(): Model {
  const m = emptyModel();
  const s = addEntity(m, 0, 0); s.name = 'STUDENTE';
  const c = addEntity(m, 300, 0); c.name = 'CORSO';
  const r = addRelationship(m, 150, 0); r.name = 'ESAME';
  const mat = addAttribute(m, s.id)!; mat.name = 'Matricola'; mat.identifier = true;
  addAttribute(m, s.id)!.name = 'Nome';
  const cod = addAttribute(m, c.id)!; cod.name = 'Codice'; cod.identifier = true;
  addAttribute(m, c.id)!.name = 'Titolo';
  addAttribute(m, r.id)!.name = 'Voto';
  addParticipation(m, r.id, s.id)!;
  addParticipation(m, r.id, c.id)!.card = '1,N';
  return m;
}
const errorsOf = (m: Model, id: number) => validate(m).get(id)?.errors ?? [];
const allErrors = (m: Model) => [...validate(m).values()].flatMap((i) => i.errors);
const byName = (m: Model, name: string) => m.items.find((i) => 'name' in i && i.name === name)!;

describe('model', () => {
  it('generates unique default names', () => {
    const m = emptyModel();
    expect([addEntity(m, 0, 0).name, addEntity(m, 0, 0).name, addRelationship(m, 0, 0).name])
      .toEqual(['ENTITY1', 'ENTITY2', 'RELATION1']);
  });

  it('allows only one level of subattributes', () => {
    const m = emptyModel();
    const e = addEntity(m, 0, 0);
    const a = addAttribute(m, e.id)!;
    const sub = addAttribute(m, a.id)!;
    expect(addAttribute(m, sub.id)).toBeUndefined();
  });

  it('deletes dependents in cascade', () => {
    const m = school();
    deleteItem(m, byName(m, 'STUDENTE').id);
    expect(m.items.some((i) => 'name' in i && ['Matricola', 'Nome'].includes(i.name))).toBe(false);
    expect(m.items.filter((i) => i.kind === 'participation')).toHaveLength(1);
    expect(byName(m, 'Voto')).toBeDefined();
  });

  it('removes a generalization when its last child is deleted', () => {
    const m = emptyModel();
    const p = addEntity(m, 0, 0), c = addEntity(m, 0, 100);
    addChild(m, p.id, c.id);
    deleteItem(m, c.id);
    expect(m.items.some((i) => i.kind === 'generalization')).toBe(false);
  });

  it('moves a node together with its attributes', () => {
    const m = school();
    const s = byName(m, 'STUDENTE');
    const mat = byName(m, 'Matricola') as Attribute;
    const before = { x: mat.x, y: mat.y };
    moveItem(m, s.id, 10, 20);
    expect(get(m, s.id)).toMatchObject({ x: 10, y: 20 });
    expect(mat).toMatchObject({ x: before.x + 10, y: before.y + 20 });
    expect(byName(m, 'CORSO')).toMatchObject({ x: 300, y: 0 });
  });

  it('round-trips through serialize/deserialize', () => {
    const m = school();
    expect(deserialize(serialize(m))).toEqual(m);
  });

  it('rejects malformed files', () => {
    expect(() => deserialize('{"version":2,"nextId":1,"items":[]}')).toThrow();
    expect(() => deserialize('{"version":1,"nextId":1,"items":[{"kind":"entity","id":5,"name":"A","x":0,"y":0}]}')).toThrow();
    expect(() => deserialize('{"version":1,"nextId":9,"items":[{"kind":"attribute","id":1,"name":"a","x":0,"y":0,"owner":7,"card":"1,1","identifier":false}]}')).toThrow();
    expect(() => deserialize('not json')).toThrow();
  });
});

describe('validate', () => {
  it('accepts a correct schema', () => {
    expect(allErrors(school())).toEqual([]);
  });

  it('requires an identifier', () => {
    const m = emptyModel();
    const e = addEntity(m, 0, 0);
    expect(errorsOf(m, e.id)).toContain('L\'entità non ha un identificatore interno o esterno.');
  });

  it('accepts an external identifier on a (1,1) participation', () => {
    const m = school();
    const s = byName(m, 'STUDENTE');
    (byName(m, 'Matricola') as Attribute).identifier = false;
    const p = m.items.find((i): i is Participation => i.kind === 'participation' && i.entity === s.id)!;
    p.external = true;
    expect(errorsOf(m, p.id)).toContain('L\'identificazione esterna richiede una partecipazione (1,1).');
    p.card = '1,1';
    deleteItem(m, byName(m, 'Voto').id);
    expect(allErrors(m)).toEqual([]);
  });

  it('flags relationships with too few or too many participations', () => {
    const m = school();
    const r = byName(m, 'ESAME');
    const extra = addEntity(m, 0, 0);
    addParticipation(m, r.id, extra.id);
    addParticipation(m, r.id, extra.id);
    expect(errorsOf(m, r.id)).toContain('Una relazione può avere al massimo tre entità partecipanti.');
    const lone = addRelationship(m, 0, 0);
    expect(errorsOf(m, lone.id)).toContain('La relazione deve avere almeno due partecipazioni (collegamenti a entità).');
  });

  it('requires roles in recursive relationships', () => {
    const m = school();
    const s = byName(m, 'STUDENTE');
    const r = addRelationship(m, 0, 0);
    const p1 = addParticipation(m, r.id, s.id)!, p2 = addParticipation(m, r.id, s.id)!;
    expect(errorsOf(m, r.id)).toContain('Una relazione ricorsiva richiede di specificare i ruoli di partecipazione.');
    p1.role = 'tutor'; p2.role = 'allievo';
    expect(errorsOf(m, r.id)).toEqual([]);
  });

  it('checks identifier attributes', () => {
    const m = school();
    const voto = byName(m, 'Voto') as Attribute;
    voto.identifier = true;
    expect(errorsOf(m, voto.id)).toContain('Solo gli attributi di entità possono essere identificatori.');
    const mat = byName(m, 'Matricola') as Attribute;
    mat.card = '0,1';
    expect(errorsOf(m, mat.id)).toContain('Un attributo identificatore deve avere cardinalità (1,1).');
  });

  it('checks generalizations', () => {
    const m = school();
    const persona = addEntity(m, 0, 0);
    const id = addAttribute(m, persona.id)!; id.identifier = true;
    addAttribute(m, persona.id);
    const g = addChild(m, persona.id, byName(m, 'STUDENTE').id)!;
    expect(errorsOf(m, byName(m, 'STUDENTE').id)).toContain('Un\'entità figlia non deve avere identificatori interni o esterni.');
    g.total = true;
    expect(errorsOf(m, g.id)).toContain('Una generalizzazione con un solo figlio (subset) deve essere (p,e).');
  });
});

describe('toERCode', () => {
  it('renders entities, relationships and generalizations', () => {
    const m = school();
    const tel = addAttribute(m, byName(m, 'STUDENTE').id)!; tel.name = 'Telefono'; tel.card = '0,N';
    const p = addEntity(m, 0, 0); p.name = 'PERSONA';
    addChild(m, p.id, byName(m, 'STUDENTE').id);
    expect(toERCode(m)).toBe([
      '/* Entities */',
      'entity STUDENTE {', '  id Matricola', '  Nome', '  Telefono optional multi', '}',
      'entity CORSO {', '  id Codice', '  Titolo', '}',
      'entity PERSONA',
      '',
      '/* Relationships */',
      'relationship ESAME {', '  STUDENTE zero..many', '  CORSO one..many', '  Voto', '}',
      '',
      '/* Generalizations */',
      'generalization PERSONA partial exclusive {', '  STUDENTE', '}',
    ].join('\n'));
  });
});

describe('connect', () => {
  it('adds a participation between an entity and a relationship, in either direction', () => {
    const m = emptyModel();
    const e = addEntity(m, 0, 0), r = addRelationship(m, 100, 0);
    const p1 = connect(m, e.id, r.id) as Participation;
    const p2 = connect(m, r.id, e.id) as Participation; // a second one: recursive relationship
    expect([p1.kind, p1.entity, p1.relationship, p2.entity]).toEqual(['participation', e.id, r.id, e.id]);
  });

  it('creates a relationship between two entities', () => {
    const m = emptyModel();
    const a = addEntity(m, 0, 0), b = addEntity(m, 200, 100);
    const r = connect(m, a.id, b.id)!;
    expect(r).toMatchObject({ kind: 'relationship', x: 100, y: 50 });
    expect(participationsOf(m, r.id).map((p) => p.entity)).toEqual([a.id, b.id]);
  });

  it('ignores everything else', () => {
    const m = emptyModel();
    const e = addEntity(m, 0, 0), r1 = addRelationship(m, 0, 0), r2 = addRelationship(m, 0, 0);
    const a = addAttribute(m, e.id)!;
    for (const [from, to] of [[e.id, e.id], [r1.id, r2.id], [e.id, a.id], [a.id, r1.id], [e.id, 999]]) {
      expect(canConnect(m, from, to)).toBe(false);
      expect(connect(m, from, to)).toBeUndefined();
    }
    expect(m.items).toHaveLength(4);
  });
});
