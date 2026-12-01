<script lang="ts">
  // Right-hand panel of the restructuring and translation phases: what is left to do and the choices for the selection.
  import { type Model, get } from './model';
  import { describe, KIND_LABEL } from './validate';
  import { pendingRestructuring, restructureOptions, type RestructureStep } from './restructure';
  import { pendingTranslation, translationStatus, type Schema, type TranslateStep } from './translate';

  let {
    phase,
    model,
    schema,
    selected = $bindable(),
    onstep,
    onnext,
  }: {
    phase: 'restructure' | 'translate';
    model: Model;
    schema: Schema | null;
    selected: number | null;
    onstep: (step: RestructureStep | TranslateStep) => void;
    onnext: () => void;
  } = $props();

  interface Choice { label: string; description: string; disabled?: string; recommended?: boolean; step: RestructureStep | TranslateStep }

  const restructuring = $derived(phase === 'restructure');
  const pending = $derived(restructuring ? pendingRestructuring(model) : pendingTranslation(model, schema!));
  const item = $derived(get(model, selected));

  function choicesFor(id: number): { blocked?: string; options: Choice[] } {
    if (restructuring) {
      return { options: restructureOptions(model, id).map((o) => ({ ...o, step: { op: o.op, id } })) };
    }
    const st = translationStatus(model, schema!, id);
    return { blocked: st.blocked, options: st.options };
  }
  const current = $derived(item ? choicesFor(item.id) : null);
  const label = (id: number) => {
    const i = get(model, id)!;
    return `${KIND_LABEL[i.kind]} ${describe(model, i)}`;
  };
</script>

<aside class="panel" aria-label={restructuring ? 'Ristrutturazione' : 'Traduzione'}>
  {#if item && current}
    <h2>{label(item.id)}</h2>
    {#if current.blocked}
      <p class="blocked">{current.blocked}</p>
    {:else if current.options.length}
      <p class="muted">{restructuring ? 'Come vuoi ristrutturarlo?' : 'Come vuoi tradurlo?'}</p>
      {#each current.options as o}
        <button class="choice" disabled={!!o.disabled} onclick={() => onstep(o.step)}>
          <b>{o.label}</b>{#if o.recommended}<span class="badge">consigliata</span>{/if}
          <span>{o.disabled ?? o.description}</span>
        </button>
      {/each}
    {:else if restructuring}
      <p class="muted">Questo elemento non richiede ristrutturazione.</p>
    {:else if item.kind === 'entity' || item.kind === 'relationship'}
      <p class="ok">Già tradotto.</p>
    {:else}
      <p class="muted">Si traducono entità e relazioni: seleziona una di queste.</p>
    {/if}
    <button onclick={() => (selected = null)}>Chiudi</button>
  {:else}
    <h2>{restructuring ? 'Ristrutturazione' : 'Traduzione'}</h2>
    {#if pending.length}
      <p class="muted">
        {restructuring
          ? 'Seleziona un elemento evidenziato e scegli come ristrutturarlo. Conviene partire dalle generalizzazioni.'
          : 'Traduci entità e relazioni una alla volta. Le entità identificate esternamente vanno tradotte dopo quelle da cui dipendono.'}
      </p>
      <h3>Da {restructuring ? 'ristrutturare' : 'tradurre'} ({pending.length})</h3>
      <ul>
        {#each pending as p (p.id)}
          {@const blocked = !restructuring && !!translationStatus(model, schema!, p.id).blocked}
          <li><button class="link" class:blocked onclick={() => (selected = p.id)}>{label(p.id)}</button>{#if blocked}<span class="muted"> · in attesa</span>{/if}</li>
        {/each}
      </ul>
    {:else if restructuring}
      <p class="ok">Ristrutturazione completata: non restano generalizzazioni né attributi composti o multivalore.</p>
      <button class="primary" onclick={onnext}>Procedi alla traduzione →</button>
    {:else}
      <p class="ok">Traduzione completata. Puoi già esportare l'SQL dal pannello dello schema logico, oppure definire prima tipi, NULL, UNIQUE e ordine delle colonne.</p>
      <button class="primary" onclick={onnext}>Definisci le colonne →</button>
    {/if}
    <p class="muted">Ctrl/⌘+Z annulla l'ultima scelta.</p>
  {/if}
</aside>

<style>
  .panel {
    width: 280px; flex: none; overflow-y: auto; padding: 14px 16px; border-left: 1px solid var(--line);
    background: var(--panel); display: flex; flex-direction: column; gap: 10px;
  }
  h2 { font-size: 16px; margin: 0; }
  h3 { font-size: 13px; margin: 6px 0 0; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
  ul { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 4px; }
  .muted { color: var(--muted); font-size: 13px; margin: 0; }
  .ok { color: #2e7d32; margin: 0; }
  .blocked { color: #8a6100; background: #fff7e0; border-left: 3px solid #e0a100; padding: 6px 8px; margin: 0; font-size: 13px; }
  .choice { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; text-align: left; padding: 8px 10px; }
  .choice span { font-size: 12.5px; color: var(--muted); }
  .badge { font-size: 11px; color: #2e7d32 !important; }
  .link { background: none; border: none; padding: 0; color: #1565c0; cursor: pointer; font: inherit; text-align: left; }
  .link.blocked { color: var(--muted); background: none; border: none; padding: 0; }
  .link:hover { text-decoration: underline; }
  .primary { background: #1565c0; color: #fff; border-color: #1565c0; }
  .primary:hover:not(:disabled) { background: #0d47a1; }
  @media (max-width: 700px) {
    .panel { width: auto; max-height: 40vh; border-left: none; border-top: 1px solid var(--line); }
  }
</style>
