<script lang="ts">
  // Phase 4: one card per table, to choose type, NULL, UNIQUE and order of every column.
  import type { Schema, Table, Column } from './translate';
  import {
    BASE_TYPES, TYPE_PARAMS, DEFAULT_PARAMS, type BaseType, type ColumnSettings,
    parseType, formatType, columnKey, referencedColumn, isUnique,
  } from './types';

  let {
    schema,
    types = $bindable(),
    columns = $bindable(),
    order = $bindable(),
    onchange,
  }: {
    schema: Schema;
    types: Record<string, string>;
    columns: Record<string, ColumnSettings>;
    order: Record<string, string[]>;
    onchange: () => void;
  } = $props();

  function setBase(t: Table, c: Column, base: BaseType) {
    types[columnKey(t.name, c.name)] = formatType({ base, params: DEFAULT_PARAMS[base] ?? [] });
    onchange();
  }

  function setParam(e: Event, t: Table, c: Column, i: number) {
    const input = e.currentTarget as HTMLInputElement;
    const current = parseType(c.type)!;
    const params = [...current.params];
    params[i] = Number(input.value);
    const next = formatType({ base: current.base, params });
    if (!parseType(next)) { input.value = String(current.params[i]); return; } // out of range: keep the old value
    types[columnKey(t.name, c.name)] = next;
    onchange();
  }

  function setFlag(t: Table, c: Column, flag: keyof ColumnSettings, value: boolean) {
    const key = columnKey(t.name, c.name);
    columns[key] = { ...columns[key], [flag]: value };
    onchange();
  }

  function move(t: Table, index: number, delta: -1 | 1) {
    const names = t.columns.map((c) => c.name);
    [names[index], names[index + delta]] = [names[index + delta], names[index]];
    order[t.name] = names;
    onchange();
  }
</script>

<div class="editor">
  <p class="intro">
    Per ogni colonna scegli tipo, se può essere NULL e se è UNIQUE, e riordina le colonne con le frecce. Le colonne
    della chiave primaria sono sempre NOT NULL e uniche. Le chiavi esterne prendono il tipo della colonna a cui fanno
    riferimento.
  </p>
  <div class="cards">
    {#each schema.tables as t (t.name)}
      <section class="card" aria-label="Tabella {t.name}">
        <h3>{t.name}</h3>
        <table>
          <thead>
            <tr><th>Colonna</th><th>Tipo</th><th>NULL</th><th>UNIQUE</th><th><span class="sr">Ordine</span></th></tr>
          </thead>
          <tbody>
            {#each t.columns as c, i (c.name)}
              {@const ref = referencedColumn(t, c.name)}
              {@const ty = parseType(c.type)!}
              {@const pk = t.primaryKey.includes(c.name)}
              <tr>
                <th scope="row"><span class:pk>{c.name}</span>{c.nullable ? '*' : ''}</th>
                <td>
                  {#if ref}
                    <span class="inherited" title="Segue il tipo di {ref[0]}.{ref[1]}">{c.type}</span>
                    <span class="ref">→ {ref[0]}.{ref[1]}</span>
                  {:else}
                    <div class="type">
                      <select value={ty.base} onchange={(e) => setBase(t, c, e.currentTarget.value as BaseType)} aria-label="Tipo di {t.name}.{c.name}">
                        {#each BASE_TYPES as b}<option value={b}>{b}</option>{/each}
                      </select>
                      {#each TYPE_PARAMS[ty.base] ?? [] as p, k}
                        <input
                          type="number" min={p.min} max={p.max} value={ty.params[k]} title={p.label}
                          aria-label="{p.label} di {t.name}.{c.name}" onchange={(e) => setParam(e, t, c, k)}
                        />
                      {/each}
                    </div>
                  {/if}
                </td>
                <td class="flag">
                  <input
                    type="checkbox" checked={c.nullable} disabled={pk} title={pk ? 'Chiave primaria: sempre NOT NULL' : ''}
                    aria-label="{t.name}.{c.name} può essere NULL" onchange={(e) => setFlag(t, c, 'nullable', e.currentTarget.checked)}
                  />
                </td>
                <td class="flag">
                  <input
                    type="checkbox" checked={pk || isUnique(t, c.name)} disabled={pk} title={pk ? 'Chiave primaria: già unica' : ''}
                    aria-label="{t.name}.{c.name} UNIQUE" onchange={(e) => setFlag(t, c, 'unique', e.currentTarget.checked)}
                  />
                </td>
                <td class="order">
                  <button class="small" disabled={i === 0} onclick={() => move(t, i, -1)} aria-label="Sposta {c.name} su">↑</button>
                  <button class="small" disabled={i === t.columns.length - 1} onclick={() => move(t, i, 1)} aria-label="Sposta {c.name} giù">↓</button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
        {#each t.uniques.filter((u) => u.length > 1) as u}
          <p class="muted">UNIQUE({u.join(', ')}), dalla traduzione</p>
        {/each}
      </section>
    {/each}
  </div>
  <p class="muted"><span class="pk">sottolineato</span>: chiave primaria · *: può essere NULL · →: chiave esterna</p>
</div>

<style>
  .editor { flex: 1; min-width: 0; overflow: auto; padding: 16px 20px; background: #f4f5f2; }
  .intro { margin: 0 0 14px; color: var(--muted); max-width: 75ch; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(420px, 1fr)); gap: 14px; align-items: start; }
  @media (max-width: 700px) { .cards { grid-template-columns: 1fr; } }
  .card { background: #fff; border: 1px solid var(--line); border-radius: 6px; padding: 10px 12px; overflow-x: auto; }
  h3 { margin: 0 0 8px; font-size: 15px; }
  table { width: 100%; border-collapse: collapse; }
  thead th { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); font-weight: 600; text-align: left; padding: 0 6px 4px 0; }
  tbody th { text-align: left; font-weight: normal; padding: 4px 8px 4px 0; white-space: nowrap; vertical-align: middle; }
  td { padding: 4px 6px 4px 0; vertical-align: middle; }
  .flag { text-align: center; }
  .order { white-space: nowrap; }
  .small { padding: 0 6px; }
  .pk { text-decoration: underline; }
  .type { display: flex; gap: 4px; }
  select, input[type='number'] { font: inherit; padding: 3px 5px; border: 1px solid var(--line); border-radius: 4px; background: #fff; }
  input[type='number'] { width: 64px; }
  .inherited { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; color: var(--muted); }
  .ref { display: block; font-size: 12px; color: var(--muted); }
  .muted { color: var(--muted); font-size: 12.5px; margin: 8px 0 0; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
</style>
