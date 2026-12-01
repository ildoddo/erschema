<script lang="ts">
  import {
    CARDS, type Model, type Item, get, entities, relationships, participationsOf, attributesOf,
    addAttribute, addParticipation, addChild, deleteItem, isSubattribute,
  } from './model';
  import { type Issues, describe } from './validate';

  let {
    model = $bindable(),
    selected = $bindable(),
    issues,
    onchange,
  }: { model: Model; selected: number | null; issues: Map<number, Issues>; onchange: () => void } = $props();

  const KIND: Record<Item['kind'], string> = {
    entity: 'Entità', relationship: 'Relazione', attribute: 'Attributo',
    participation: 'Partecipazione', generalization: 'Generalizzazione',
  };

  const item = $derived(get(model, selected));
  const own = $derived(item ? issues.get(item.id) : undefined);
  const all = $derived(
    [...issues].flatMap(([id, i]) => {
      const it = get(model, id);
      if (!it) return [];
      const label = `${KIND[it.kind]} ${describe(model, it)}`;
      return [
        ...i.errors.map((msg) => ({ id, label, msg, level: 'error' })),
        ...i.warnings.map((msg) => ({ id, label, msg, level: 'warning' })),
      ];
    }),
  );

  /** Runs a model edit from a <select> whose value is an item id, then resets the select. */
  function pick(e: Event, f: (id: number) => unknown) {
    const sel = e.currentTarget as HTMLSelectElement;
    const id = Number(sel.value);
    sel.value = '';
    if (id) { f(id); onchange(); }
  }

  function newAttribute(owner: number) {
    const a = addAttribute(model, owner);
    if (a) { selected = a.id; onchange(); }
  }

  function remove() {
    if (selected === null) return;
    deleteItem(model, selected);
    selected = null;
    onchange();
  }

  function removeChild(gid: number, child: number) {
    const g = get(model, gid);
    if (g?.kind !== 'generalization') return;
    g.children = g.children.filter((c) => c !== child);
    if (!g.children.length) { deleteItem(model, gid); selected = null; }
    onchange();
  }

  const nameOf = (id: number) => (get(model, id) as { name?: string } | undefined)?.name ?? '?';
</script>

<aside class="inspector" aria-label="Proprietà">
  {#if !item}
    <h2>Problemi del modello</h2>
    {#if model.items.length === 0}
      <p class="muted">Il modello è vuoto.</p>
    {:else if all.length === 0}
      <p class="ok">Nessun problema: il modello è corretto.</p>
    {:else}
      <ul class="issues">
        {#each all as p}
          <li class={p.level}>
            <button class="link" onclick={() => (selected = p.id)}><b>{p.label}</b></button>
            {p.msg}
          </li>
        {/each}
      </ul>
    {/if}
    <h3>Comandi</h3>
    <ul class="muted help">
      <li>Trascina un elemento per spostarlo, lo sfondo per scorrere, la rotella per lo zoom.</li>
      <li>Canc elimina l'elemento selezionato, le frecce lo spostano.</li>
      <li>Ctrl/⌘+Z annulla, Ctrl/⌘+Shift+Z ripete.</li>
    </ul>
  {:else}
    <h2>{KIND[item.kind]}</h2>

    {#if item.kind === 'entity' || item.kind === 'relationship' || item.kind === 'attribute'}
      <label>Nome <input bind:value={item.name} onchange={onchange} /></label>
    {/if}

    {#if item.kind === 'entity'}
      <button onclick={() => newAttribute(item.id)}>+ Attributo</button>
      <label>
        Collega a relazione
        <select onchange={(e) => pick(e, (r) => addParticipation(model, r, item.id))}>
          <option value="">— scegli —</option>
          {#each relationships(model) as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
        </select>
      </label>
      <label>
        Aggiungi entità figlia
        <select onchange={(e) => pick(e, (c) => addChild(model, item.id, c))}>
          <option value="">— scegli —</option>
          {#each entities(model).filter((e) => e.id !== item.id) as e (e.id)}<option value={e.id}>{e.name}</option>{/each}
        </select>
      </label>
    {:else if item.kind === 'relationship'}
      <button onclick={() => newAttribute(item.id)}>+ Attributo</button>
      <label>
        Collega entità
        <select onchange={(e) => pick(e, (en) => addParticipation(model, item.id, en))}>
          <option value="">— scegli —</option>
          {#each entities(model) as e (e.id)}<option value={e.id}>{e.name}</option>{/each}
        </select>
      </label>
      {#if participationsOf(model, item.id).length}
        <h3>Partecipazioni</h3>
        <ul class="plain">
          {#each participationsOf(model, item.id) as p (p.id)}
            <li><button class="link" onclick={() => (selected = p.id)}>{nameOf(p.entity)}{p.role ? ` (${p.role})` : ''} ({p.card})</button></li>
          {/each}
        </ul>
      {/if}
    {:else if item.kind === 'attribute'}
      <p class="muted">di <button class="link" onclick={() => (selected = item.owner)}>{nameOf(item.owner)}</button></p>
      {#if !isSubattribute(model, item.id)}
        <label>
          Cardinalità
          <select bind:value={item.card} onchange={onchange}>
            {#each CARDS as c}<option value={c}>({c})</option>{/each}
          </select>
        </label>
      {:else}
        <p class="muted">I sottoattributi ereditano la cardinalità dall'attributo padre.</p>
      {/if}
      {#if get(model, item.owner)?.kind === 'entity'}
        <label class="check"><input type="checkbox" bind:checked={item.identifier} onchange={onchange} /> Identificatore</label>
      {/if}
      {#if !isSubattribute(model, item.id)}
        <button onclick={() => newAttribute(item.id)}>+ Sottoattributo</button>
      {/if}
      {#if attributesOf(model, item.id).length}
        <p class="muted">Attributo composto da {attributesOf(model, item.id).map((s) => s.name).join(', ')}.</p>
      {/if}
    {:else if item.kind === 'participation'}
      <p>
        <button class="link" onclick={() => (selected = item.relationship)}>{nameOf(item.relationship)}</button>
        —
        <button class="link" onclick={() => (selected = item.entity)}>{nameOf(item.entity)}</button>
      </p>
      <label>
        Cardinalità
        <select bind:value={item.card} onchange={onchange}>
          {#each CARDS as c}<option value={c}>({c})</option>{/each}
        </select>
      </label>
      <label>Ruolo <input bind:value={item.role} onchange={onchange} placeholder="facoltativo" /></label>
      <label class="check"><input type="checkbox" bind:checked={item.external} onchange={onchange} /> Identificatore esterno</label>
    {:else if item.kind === 'generalization'}
      <p class="muted">Padre: <button class="link" onclick={() => (selected = item.parent)}>{nameOf(item.parent)}</button></p>
      <label class="check"><input type="checkbox" bind:checked={item.total} onchange={onchange} /> Totale</label>
      <label class="check"><input type="checkbox" bind:checked={item.exclusive} onchange={onchange} /> Esclusiva</label>
      <h3>Figlie</h3>
      <ul class="plain">
        {#each item.children as c (c)}
          <li>
            <button class="link" onclick={() => (selected = c)}>{nameOf(c)}</button>
            <button class="small" aria-label="Rimuovi {nameOf(c)}" onclick={() => removeChild(item.id, c)}>✕</button>
          </li>
        {/each}
      </ul>
    {/if}

    {#if own?.errors.length || own?.warnings.length}
      <ul class="issues">
        {#each own.errors as msg}<li class="error">{msg}</li>{/each}
        {#each own.warnings as msg}<li class="warning">{msg}</li>{/each}
      </ul>
    {/if}

    <div class="actions">
      <button class="danger" onclick={remove}>Elimina</button>
      <button onclick={() => (selected = null)}>Chiudi</button>
    </div>
  {/if}
</aside>

<style>
  .inspector {
    width: 280px; flex: none; overflow-y: auto; padding: 14px 16px; border-left: 1px solid var(--line);
    background: var(--panel); display: flex; flex-direction: column; gap: 10px;
  }
  h2 { font-size: 16px; margin: 0; }
  h3 { font-size: 13px; margin: 6px 0 0; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
  label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
  label.check { flex-direction: row; align-items: center; gap: 8px; }
  input:not([type]), select { font: inherit; padding: 5px 7px; border: 1px solid var(--line); border-radius: 4px; background: #fff; }
  .muted { color: var(--muted); font-size: 13px; margin: 0; }
  .ok { color: #2e7d32; margin: 0; }
  .issues { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; font-size: 13px; }
  .issues li { padding: 6px 8px; border-radius: 4px; border-left: 3px solid; }
  .issues .error { background: #fdecea; border-color: #c62828; }
  .issues .warning { background: #fff7e0; border-color: #e0a100; }
  .help { padding-left: 18px; display: flex; flex-direction: column; gap: 4px; }
  .plain { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 4px; }
  .plain li { display: flex; justify-content: space-between; align-items: center; }
  .link { background: none; border: none; padding: 0; color: #1565c0; cursor: pointer; font: inherit; text-align: left; }
  .link:hover { text-decoration: underline; }
  .small { padding: 0 6px; }
  .actions { display: flex; gap: 8px; margin-top: 4px; }
  .danger { color: #c62828; }
  @media (max-width: 700px) {
    .inspector { width: auto; max-height: 40vh; border-left: none; border-top: 1px solid var(--line); }
  }
</style>
