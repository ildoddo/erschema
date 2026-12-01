<script lang="ts">
  // Logical schema in linear notation: primary key underlined, nullable columns with *, foreign keys listed below.
  import type { Schema } from './translate';

  let { schema, complete, onexport, ontext }: { schema: Schema; complete: boolean; onexport: () => void; ontext: () => void } = $props();
</script>

<h2>Schema logico</h2>
{#if schema.tables.length === 0}
  <p class="muted">Lo schema si costruisce man mano che traduci entità e relazioni.</p>
{:else}
  {#each schema.tables as t (t.name)}
    <div class="table">
      <b>{t.name}</b>(<!--
      -->{#each t.columns as c, i}{i ? ', ' : ''}<span class:pk={t.primaryKey.includes(c.name)}>{c.name}</span>{c.nullable ? '*' : ''}{/each}<!--
      -->)
      {#each t.foreignKeys as fk}
        <div class="fk">{fk.columns.join(', ')} → {fk.table}({fk.refColumns.join(', ')})</div>
      {/each}
      {#each t.uniques as u}
        <div class="fk">UNIQUE({u.join(', ')})</div>
      {/each}
    </div>
  {/each}
  <p class="muted legend"><span class="pk">sottolineato</span>: chiave primaria · *: può essere NULL · →: chiave esterna</p>
{/if}
<div class="actions">
  <button onclick={onexport} disabled={!complete} title={complete ? '' : 'Completa la traduzione per esportare'}>Esporta SQL</button>
  <button onclick={ontext} disabled={!complete} title={complete ? '' : 'Completa la traduzione per esportare'}>Esporta testo</button>
</div>
{#if !complete && schema.tables.length}<p class="muted">SQL e testo si possono esportare a traduzione completata.</p>{/if}

<style>
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); margin: 0 0 8px; }
  .table { font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; margin-bottom: 10px; overflow-wrap: anywhere; }
  .pk { text-decoration: underline; }
  .fk { color: var(--muted); padding-left: 14px; }
  .muted { color: var(--muted); font-size: 12.5px; margin: 6px 0; }
  .legend { margin-top: 4px; }
  .actions { display: flex; gap: 6px; margin-top: 6px; flex-wrap: wrap; }
</style>
