<script lang="ts">
  // Phase 4: one card per table, with a type picker for every column that is not a foreign key.
  import type { Schema, Table, Column } from './translate';
  import { BASE_TYPES, TYPE_PARAMS, DEFAULT_PARAMS, type BaseType, parseType, formatType, columnKey, referencedColumn } from './types';

  let {
    schema,
    types = $bindable(),
    onchange,
  }: { schema: Schema; types: Record<string, string>; onchange: () => void } = $props();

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
</script>

<div class="editor">
  <p class="intro">
    Scegli il tipo di ogni colonna. Le chiavi esterne prendono automaticamente il tipo della colonna a cui fanno
    riferimento, così restano compatibili.
  </p>
  <div class="cards">
    {#each schema.tables as t (t.name)}
      <section class="card" aria-label="Tabella {t.name}">
        <h3>{t.name}</h3>
        <table>
          <tbody>
            {#each t.columns as c (c.name)}
              {@const ref = referencedColumn(t, c.name)}
              {@const ty = parseType(c.type)!}
              <tr>
                <th scope="row"><span class:pk={t.primaryKey.includes(c.name)}>{c.name}</span>{c.nullable ? '*' : ''}</th>
                <td>
                  {#if ref}
                    <span class="inherited" title="Segue il tipo di {ref[0]}.{ref[1]}">{c.type}</span>
                    <span class="ref">→ {ref[0]}.{ref[1]}</span>
                  {:else}
                    <div class="type">
                      <select value={ty.base} onchange={(e) => setBase(t, c, e.currentTarget.value as BaseType)} aria-label="Tipo di {t.name}.{c.name}">
                        {#each BASE_TYPES as b}<option value={b}>{b}</option>{/each}
                      </select>
                      {#each TYPE_PARAMS[ty.base] ?? [] as p, i}
                        <input
                          type="number" min={p.min} max={p.max} value={ty.params[i]} title={p.label}
                          aria-label="{p.label} di {t.name}.{c.name}" onchange={(e) => setParam(e, t, c, i)}
                        />
                      {/each}
                    </div>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </section>
    {/each}
  </div>
  <p class="muted"><span class="pk">sottolineato</span>: chiave primaria · *: può essere NULL · →: chiave esterna</p>
</div>

<style>
  .editor { flex: 1; min-width: 0; overflow: auto; padding: 16px 20px; background: #f4f5f2; }
  .intro { margin: 0 0 14px; color: var(--muted); max-width: 70ch; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 14px; align-items: start; }
  .card { background: #fff; border: 1px solid var(--line); border-radius: 6px; padding: 10px 12px; }
  h3 { margin: 0 0 8px; font-size: 15px; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; font-weight: normal; padding: 4px 8px 4px 0; white-space: nowrap; vertical-align: middle; }
  td { padding: 4px 0; }
  .pk { text-decoration: underline; }
  .type { display: flex; gap: 4px; }
  select, input { font: inherit; padding: 3px 5px; border: 1px solid var(--line); border-radius: 4px; background: #fff; }
  input { width: 64px; }
  .inherited { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; color: var(--muted); }
  .ref { display: block; font-size: 12px; color: var(--muted); }
  .muted { color: var(--muted); font-size: 12.5px; margin: 14px 0 0; }
</style>
