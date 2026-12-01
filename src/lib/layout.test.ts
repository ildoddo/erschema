import { describe, it, expect } from 'vitest';
import {
  emptyModel, addEntity, addRelationship, addAttribute, addParticipation, addChild,
  type Model, type Entity, type Relationship,
} from './model';
import { autoLayout, entityHalf, relHalf } from './layout';

/** A university schema with every node piled on the origin: the worst starting point. */
function piled(): Model {
  const m = emptyModel();
  const e = (name: string, attrs: number) => {
    const x = Object.assign(addEntity(m, 0, 0), { name });
    for (let k = 0; k < attrs; k++) addAttribute(m, x.id);
    return x;
  };
  const persona = e('PERSONA', 3), studente = e('STUDENTE', 1), docente = e('DOCENTE', 1);
  const corso = e('CORSO', 2), aula = e('AULA', 1), dip = e('DIPARTIMENTO', 2);
  const ind = addAttribute(m, persona.id)!;
  addAttribute(m, ind.id);
  addAttribute(m, ind.id);
  addChild(m, persona.id, studente.id);
  addChild(m, persona.id, docente.id);
  const rel = (name: string, ...ents: Entity[]) => {
    const r = Object.assign(addRelationship(m, 0, 0), { name });
    for (const x of ents) addParticipation(m, r.id, x.id);
    return r;
  };
  addAttribute(m, rel('ESAME', studente, corso).id);
  rel('TIENE', docente, corso);
  rel('LEZIONE', corso, aula);
  rel('AFFERENZA', docente, dip);
  return m;
}

const box = (n: Entity | Relationship) => (n.kind === 'entity' ? entityHalf(n.name) : relHalf(n.name));

describe('autoLayout', () => {
  it('places every node and attribute without overlapping boxes', () => {
    const m = piled();
    const pos = autoLayout(m);
    expect(Object.keys(pos).length).toBe(m.items.filter((i) => 'x' in i).length);

    const nodes = m.items.filter((i): i is Entity | Relationship => i.kind === 'entity' || i.kind === 'relationship');
    for (const [k, a] of nodes.entries()) {
      for (const b of nodes.slice(k + 1)) {
        const [ax, ay] = pos[a.id], [bx, by] = pos[b.id];
        const overlap = Math.abs(ax - bx) < box(a).hw + box(b).hw && Math.abs(ay - by) < box(a).hh + box(b).hh;
        expect(overlap, `${a.name} / ${b.name}`).toBe(false);
      }
    }
    // no attribute circle lands inside a node box
    for (const a of m.items.filter((i) => i.kind === 'attribute')) {
      for (const n of nodes) {
        const [x, y] = pos[a.id], [nx, ny] = pos[n.id];
        expect(Math.abs(x - nx) < box(n).hw && Math.abs(y - ny) < box(n).hh, `attribute inside ${n.name}`).toBe(false);
      }
    }
  });

  it('keeps related nodes close, children below their parent, and is deterministic', () => {
    const m = piled();
    const pos = autoLayout(m);
    const at = (name: string) => pos[m.items.find((i) => 'name' in i && i.name === name)!.id];
    const dist = (a: string, b: string) => Math.hypot(at(a)[0] - at(b)[0], at(a)[1] - at(b)[1]);
    expect(dist('ESAME', 'STUDENTE')).toBeLessThan(450);
    expect(dist('LEZIONE', 'AULA')).toBeLessThan(450);
    expect(at('STUDENTE')[1]).toBeGreaterThan(at('PERSONA')[1]);
    expect(at('DOCENTE')[1]).toBeGreaterThan(at('PERSONA')[1]);
    expect(autoLayout(piled())).toEqual(pos);
  });

  it('handles empty and single-node models', () => {
    expect(autoLayout(emptyModel())).toEqual({});
    const m = emptyModel();
    const e = addEntity(m, 40, 60);
    addAttribute(m, e.id);
    const pos = autoLayout(m);
    expect(pos[e.id]).toEqual([40, 60]); // stays centred where it was
    expect(pos[e.id + 1][1]).toBeLessThan(60); // lone attribute goes on top
  });
});
