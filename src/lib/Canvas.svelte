<script module lang="ts">
  export type Tool = 'select' | 'entity' | 'relationship';
</script>

<script lang="ts">
  import {
    type Model, type Entity, type Relationship, type Attribute, type Participation, type Generalization,
    get, addEntity, addRelationship, moveItem, connect, canConnect,
  } from './model';
  import type { Issues } from './validate';
  import { entityHalf, relHalf } from './layout';

  let {
    model = $bindable(),
    selected = $bindable(),
    tool = $bindable(),
    issues,
    onchange,
    readonly = false,
    dimmed = [],
    onmove,
  }: {
    model: Model;
    selected: number | null;
    tool: Tool;
    issues: Map<number, Issues>;
    onchange: () => void;
    /** Selection and panning only: used for the derived models of the later phases. */
    readonly?: boolean;
    /** Items drawn in grey (e.g. already translated). */
    dimmed?: number[];
    /** Handles dragging when the model is derived and must not be mutated here (later phases). */
    onmove?: (id: number, dx: number, dy: number) => void;
  } = $props();

  // Colors are SVG attributes, not CSS, so the PNG export renders identically.
  const INK = '#222222', ERR = '#c62828', SEL = '#1565c0', FONT = 'system-ui, -apple-system, Segoe UI, sans-serif';
  const CARD_LABEL = (c: string) => `(${c})`;

  let svg: SVGSVGElement;
  let content: SVGGElement;
  let tx = $state(320), ty = $state(260), scale = $state(1);

  export function contentGroup() { return content; }

  /** Zooms and pans so the whole diagram is visible. */
  export function fit() {
    const b = content.getBBox(), r = svg.getBoundingClientRect(), pad = 40;
    if (!b.width || !b.height) return;
    scale = Math.min(1.5, Math.max(0.3, Math.min((r.width - 2 * pad) / b.width, (r.height - 2 * pad) / b.height)));
    tx = r.width / 2 - (b.x + b.width / 2) * scale;
    ty = r.height / 2 - (b.y + b.height / 2) * scale;
  }

  export function zoomAt(f: number, clientX?: number, clientY?: number) {
    const r = svg.getBoundingClientRect();
    const px = (clientX ?? r.left + r.width / 2) - r.left, py = (clientY ?? r.top + r.height / 2) - r.top;
    const ns = Math.min(3, Math.max(0.3, scale * f));
    tx = px - ((px - tx) * ns) / scale;
    ty = py - ((py - ty) * ns) / scale;
    scale = ns;
  }

  $effect(() => {
    // non-passive so the page does not scroll while zooming
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX, e.clientY); };
    svg.addEventListener('wheel', wheel, { passive: false });
    return () => svg.removeEventListener('wheel', wheel);
  });


  /** Point where the segment from the box center toward (px,py) leaves a w×h box. */
  function edge(cx: number, cy: number, hw: number, hh: number, px: number, py: number): [number, number] {
    const dx = px - cx, dy = py - cy;
    const k = Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9), 1);
    return [cx + dx * k, cy + dy * k];
  }

  const nodes = $derived(model.items.filter((i): i is Entity | Relationship => i.kind === 'entity' || i.kind === 'relationship'));
  const attrs = $derived(model.items.filter((i): i is Attribute => i.kind === 'attribute'));
  const parts = $derived(model.items.filter((i): i is Participation => i.kind === 'participation'));
  const gens = $derived(model.items.filter((i): i is Generalization => i.kind === 'generalization'));

  const color = (id: number) =>
    id === selected || id === link?.over ? SEL : issues.get(id)?.errors.length ? ERR : dimmed.includes(id) ? '#a0a0a0' : INK;
  const strokeW = (id: number) => (id === selected ? 3 : 1.5);

  function partGeom(p: Participation) {
    const r = get(model, p.relationship) as Relationship, e = get(model, p.entity) as Entity;
    // parallel participations (recursive relationships) are bent apart
    const twins = parts.filter((q) => q.relationship === p.relationship && q.entity === p.entity);
    const k = twins.indexOf(p) - (twins.length - 1) / 2;
    const dx = e.x - r.x, dy = e.y - r.y, len = Math.hypot(dx, dy) || 1;
    const cx = (r.x + e.x) / 2 - (dy / len) * k * 90, cy = (r.y + e.y) / 2 + (dx / len) * k * 90;
    const { hw, hh } = entityHalf(e.name);
    const [ex, ey] = edge(e.x, e.y, hw, hh, cx, cy);
    const ul = Math.hypot(cx - ex, cy - ey) || 1, ux = (cx - ex) / ul, uy = (cy - ey) / ul;
    return {
      d: `M${r.x},${r.y} Q${cx},${cy} ${e.x},${e.y}`,
      lx: ex + ux * 24 - uy * 12, ly: ey + uy * 24 + ux * 12,
      dot: [ex + ux * 9, ey + uy * 9],
    };
  }

  function genGeom(g: Generalization) {
    const p = get(model, g.parent) as Entity;
    const ph = entityHalf(p.name);
    const arrows = g.children.map((cid) => {
      const c = get(model, cid) as Entity;
      const ch = entityHalf(c.name);
      const [sx, sy] = edge(c.x, c.y, ch.hw, ch.hh, p.x, p.y);
      const [ex, ey] = edge(p.x, p.y, ph.hw, ph.hh, c.x, c.y);
      return { sx, sy, ex, ey };
    });
    return { arrows, lx: p.x - ph.hw, ly: p.y - ph.hh - 6, label: `(${g.total ? 't' : 'p'},${g.exclusive ? 'e' : 'o'})` };
  }

  function ownerPoint(a: Attribute) {
    const o = get(model, a.owner) as Entity | Relationship | Attribute;
    return { x: o.x, y: o.y };
  }

  // --- pointer interaction ---
  let drag: { id: number | null; x: number; y: number; moved: boolean } | null = null;

  function toModel(e: PointerEvent) {
    const r = svg.getBoundingClientRect();
    return { x: (e.clientX - r.left - tx) / scale, y: (e.clientY - r.top - ty) / scale };
  }

  function down(e: PointerEvent, id: number | null) {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (readonly && id !== null && !onmove) { selected = id; return; }
    if (id === null && tool !== 'select' && !readonly) {
      const { x, y } = toModel(e);
      selected = (tool === 'entity' ? addEntity(model, x, y) : addRelationship(model, x, y)).id;
      tool = 'select';
      onchange();
      return;
    }
    if (id !== null) selected = id;
    svg.setPointerCapture(e.pointerId);
    drag = { id, x: e.clientX, y: e.clientY, moved: false };
  }

  // --- linking by drag: from the handle of the selected node to another node ---
  let link = $state<{ from: number; sx: number; sy: number; x: number; y: number; over: number | null } | null>(null);

  const linkable = $derived.by(() => {
    const n = readonly ? undefined : get(model, selected);
    if (n?.kind === 'entity') { const h = entityHalf(n.name); return { id: n.id, x: n.x + h.hw + 12, y: n.y }; }
    if (n?.kind === 'relationship') { const h = relHalf(n.name); return { id: n.id, x: n.x + h.hw + 12, y: n.y }; }
    return null;
  });

  /** Node under the pointer that the link can be dropped on, if any. */
  function linkTarget(e: PointerEvent): number | null {
    const id = Number(document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-id]')?.getAttribute('data-id'));
    return link && id && canConnect(model, link.from, id) ? id : null;
  }

  function startLink(e: PointerEvent, handle: { id: number; x: number; y: number }) {
    if (e.button !== 0) return;
    e.stopPropagation();
    svg.setPointerCapture(e.pointerId);
    link = { from: handle.id, sx: handle.x, sy: handle.y, ...toModel(e), over: null };
  }

  function move(e: PointerEvent) {
    if (link) {
      Object.assign(link, toModel(e), { over: linkTarget(e) });
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.id === null) { tx += dx; ty += dy; }
    else if (onmove) onmove(drag.id, dx / scale, dy / scale);
    else moveItem(model, drag.id, dx / scale, dy / scale);
  }

  function up(e: PointerEvent) {
    if (link) {
      const target = linkTarget(e);
      const created = target ? connect(model, link.from, target) : undefined;
      link = null;
      if (created) { selected = created.id; onchange(); }
      return;
    }
    if (drag?.moved && drag.id !== null) onchange();
    if (drag && !drag.moved && drag.id === null) selected = null;
    drag = null;
  }
</script>

<div class="wrap" class:placing={tool !== 'select' && !readonly} class:readonly={readonly && !onmove}>
  <svg
    bind:this={svg}
    role="application"
    aria-label="Diagramma ER"
    onpointerdown={(e) => down(e, null)}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
  >
    <g bind:this={content} transform="translate({tx},{ty}) scale({scale})" font-family={FONT}>
      <defs>
        <marker id="arrow-open" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="10" markerHeight="10" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#ffffff" stroke={INK} stroke-width="1" />
        </marker>
        <marker id="arrow-full" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="10" markerHeight="10" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill={INK} />
        </marker>
      </defs>

      {#each parts as p (p.id)}
        {@const g = partGeom(p)}
        <g
          class="hit" tabindex="0" role="button" aria-label="Partecipazione {(get(model, p.relationship) as Relationship).name} – {(get(model, p.entity) as Entity).name}"
          onpointerdown={(e) => down(e, p.id)} onfocus={() => (selected = p.id)}
        >
          <path d={g.d} fill="none" stroke="transparent" stroke-width="14" />
          <path d={g.d} fill="none" stroke={color(p.id)} stroke-width={strokeW(p.id)} />
          {#if p.external}<circle cx={g.dot[0]} cy={g.dot[1]} r="4.5" fill={color(p.id)} />{/if}
          <text x={g.lx} y={g.ly} font-size="12" text-anchor="middle" fill={color(p.id)}>
            {p.role ? `${p.role} ` : ''}{CARD_LABEL(p.card)}
          </text>
        </g>
      {/each}

      {#each gens as gen (gen.id)}
        {@const g = genGeom(gen)}
        <g class="hit" tabindex="0" role="button" aria-label="Generalizzazione" onpointerdown={(e) => down(e, gen.id)} onfocus={() => (selected = gen.id)}>
          {#each g.arrows as a}
            <line x1={a.sx} y1={a.sy} x2={a.ex} y2={a.ey} stroke="transparent" stroke-width="14" />
            <line
              x1={a.sx} y1={a.sy} x2={a.ex} y2={a.ey} stroke={color(gen.id)} stroke-width={strokeW(gen.id)}
              marker-end={gen.total ? 'url(#arrow-full)' : 'url(#arrow-open)'}
            />
          {/each}
          <text x={g.lx} y={g.ly} font-size="12" fill={color(gen.id)}>{g.label}</text>
        </g>
      {/each}

      {#each attrs as a (a.id)}
        {@const o = ownerPoint(a)}
        <line x1={o.x} y1={o.y} x2={a.x} y2={a.y} stroke={INK} stroke-width="1.2" />
      {/each}

      {#each nodes as n (n.id)}
        <g
          class="node" tabindex="0" role="button" data-id={n.id}
          aria-label="{n.kind === 'entity' ? 'Entità' : 'Relazione'} {n.name}"
          onpointerdown={(e) => down(e, n.id)} onfocus={() => (selected = n.id)}
        >
          {#if n.kind === 'entity'}
            {@const h = entityHalf(n.name)}
            <rect x={n.x - h.hw} y={n.y - h.hh} width={h.hw * 2} height={h.hh * 2} fill="#ffffff" stroke={color(n.id)} stroke-width={strokeW(n.id)} />
          {:else}
            {@const h = relHalf(n.name)}
            <polygon
              points="{n.x},{n.y - h.hh} {n.x + h.hw},{n.y} {n.x},{n.y + h.hh} {n.x - h.hw},{n.y}"
              fill="#ffffff" stroke={color(n.id)} stroke-width={strokeW(n.id)}
            />
          {/if}
          <text x={n.x} y={n.y + 5} font-size="15" text-anchor="middle" fill={color(n.id)}>{n.name}</text>
        </g>
      {/each}

      {#each attrs as a (a.id)}
        {@const o = ownerPoint(a)}
        {@const right = a.x >= o.x}
        <g class="node" tabindex="0" role="button" aria-label="Attributo {a.name}" onpointerdown={(e) => down(e, a.id)} onfocus={() => (selected = a.id)}>
          <circle cx={a.x} cy={a.y} r="10" fill="transparent" />
          <circle
            cx={a.x} cy={a.y} r={a.id === selected ? 6.5 : 5}
            fill={a.identifier ? color(a.id) : '#ffffff'} stroke={color(a.id)} stroke-width="1.5"
          />
          <text x={a.x + (right ? 9 : -9)} y={a.y - 7} font-size="13" text-anchor={right ? 'start' : 'end'} fill={color(a.id)}>
            {a.name}{a.card !== '1,1' ? ` ${CARD_LABEL(a.card)}` : ''}
          </text>
        </g>
      {/each}

      {#if link}
        <line class="preview" x1={link.sx} y1={link.sy} x2={link.x} y2={link.y} stroke={SEL} stroke-width="2" stroke-dasharray="6 4" />
      {:else if linkable}
        <!-- pointer-only shortcut: keyboard users link from the properties panel -->
        <g class="handle" role="button" tabindex="-1" aria-label="Collega" onpointerdown={(e) => startLink(e, linkable)}>
          <title>Trascina su un'entità o una relazione per collegarla</title>
          <circle cx={linkable.x} cy={linkable.y} r="12" fill="transparent" />
          <circle cx={linkable.x} cy={linkable.y} r="7" fill={SEL} />
          <path d="M{linkable.x - 3.5},{linkable.y} h7 M{linkable.x},{linkable.y - 3.5} v7" stroke="#ffffff" stroke-width="1.6" />
        </g>
      {/if}
    </g>
  </svg>

  <div class="zoom">
    <button onclick={() => zoomAt(1 / 1.2)} aria-label="Riduci zoom">−</button>
    <button onclick={() => zoomAt(1.2)} aria-label="Aumenta zoom">+</button>
  </div>
  {#if model.items.length === 0 && !readonly}
    <p class="empty">Scegli <b>Entità</b> o <b>Relazione</b> nella barra a sinistra, poi clicca sul foglio.</p>
  {/if}
</div>

<style>
  .wrap {
    position: relative;
    flex: 1;
    min-width: 0;
    background-color: #f4f5f2;
    background-image: radial-gradient(#d4d6d0 1px, transparent 1px);
    background-size: 22px 22px;
  }
  svg { display: block; width: 100%; height: 100%; touch-action: none; user-select: none; }
  .placing svg { cursor: crosshair; }
  .node { cursor: move; }
  .readonly .node { cursor: pointer; }
  .hit { cursor: pointer; }
  .handle { cursor: crosshair; }
  .preview { pointer-events: none; }
  g:focus { outline: none; }
  .zoom { position: absolute; right: 16px; bottom: 16px; display: flex; gap: 6px; }
  .zoom button { width: 36px; height: 36px; font-size: 20px; }
  .empty {
    position: absolute; inset: 40% 0 auto; text-align: center; color: #666; pointer-events: none; margin: 0;
  }
</style>
