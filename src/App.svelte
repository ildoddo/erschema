<script lang="ts">
  import { tick } from 'svelte';
  import { deleteItem, moveItem, get } from './lib/model';
  import { validate, hasErrors } from './lib/validate';
  import { toERCode } from './lib/ercode';
  import { download, exportPng } from './lib/png';
  import {
    type Project, type Phase, emptyProject, serializeProject, deserializeProject, applyLayout, layoutAfterMove, pruneOrphans,
  } from './lib/project';
  import { replayRestructuring, pendingRestructuring, type RestructureStep } from './lib/restructure';
  import { replayTranslation, pendingTranslation, toSQL, toText, type TranslateStep } from './lib/translate';
  import Canvas, { type Tool } from './lib/Canvas.svelte';
  import Inspector from './lib/Inspector.svelte';
  import StepsPanel from './lib/StepsPanel.svelte';
  import SchemaView from './lib/SchemaView.svelte';
  import TypesEditor from './lib/TypesEditor.svelte';
  import { applyTypes, applyColumns } from './lib/types';
  import { autoLayout } from './lib/layout';

  const PROJECT_KEY = 'erschema.model', NAME_KEY = 'erschema.name', HISTORY_SIZE = 50;
  const PHASE_LABEL: Record<Phase, string> = {
    design: 'Progettazione ER', restructure: 'Ristrutturazione', translate: 'Traduzione', schema: 'Colonne e SQL',
  };

  // localStorage can throw (private mode, blocked storage): the app must still work without it
  function readStored(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function store(key: string, value: string) {
    try { localStorage.setItem(key, value); } catch { /* autosave unavailable */ }
  }
  function loadProject(): Project {
    const text = readStored(PROJECT_KEY);
    if (text) try { return deserializeProject(text); } catch { /* corrupted autosave: start empty */ }
    return emptyProject();
  }

  const initial = loadProject();
  let project = $state(initial);
  let name = $state(readStored(NAME_KEY) ?? '');
  let selected = $state<number | null>(null);
  let tool = $state<Tool>('select');
  let showCode = $state(true);
  let canvas = $state<Canvas>();

  // later phases work on models derived from the design plus the student's choices
  const restructured = $derived(
    project.phase === 'design' ? null : applyLayout(replayRestructuring(project.design, project.restructure), project.layout),
  );

  /** Dragging in the later phases: the derived model is rebuilt, so the new positions go into the project layout. */
  function moveDerived(id: number, dx: number, dy: number) {
    if (restructured) Object.assign(project.layout, layoutAfterMove(restructured, id, dx, dy));
  }

  /** Lays out the diagram on screen: the design itself in phase 1, the restructured layout afterwards. */
  async function arrange() {
    if (project.phase === 'design') {
      const pos = autoLayout(project.design);
      for (const i of project.design.items) if ('x' in i && pos[i.id]) [i.x, i.y] = pos[i.id];
    } else if (restructured) {
      Object.assign(project.layout, autoLayout(restructured));
    }
    commit();
    await tick(); // let the canvas redraw before measuring it
    canvas?.fit();
  }
  const translated = $derived(
    (project.phase === 'translate' || project.phase === 'schema') && restructured ? replayTranslation(restructured, project.translate) : null,
  );
  const schema = $derived(translated ? applyColumns(applyTypes(translated, project.types), project.columns, project.order) : null);
  const sql = $derived(schema ? toSQL(schema) : '');
  const shown = $derived(restructured ?? project.design);
  const issues = $derived(validate(shown));
  const code = $derived(toERCode(shown));
  const translationComplete = $derived(!!restructured && !!schema && pendingTranslation(restructured, schema).length === 0);
  const dimmed = $derived.by(() => {
    if (!restructured) return [];
    if (schema) return schema.done;
    const pending = new Set(pendingRestructuring(restructured).map((i) => i.id));
    return restructured.items.filter((i) => !pending.has(i.id)).map((i) => i.id);
  });
  const fileBase = $derived((name.trim() || 'progetto-er').replace(/[^\p{L}\p{N}_-]+/gu, '_'));

  // undo history of serialized snapshots
  let history = [serializeProject(initial)];
  let pointer = $state(0);
  let historyLength = $state(1);

  function resetHistory() {
    history = [serializeProject(project)];
    pointer = 0;
    historyLength = 1;
    store(PROJECT_KEY, history[0]);
  }

  function commit() {
    pruneOrphans(project, restructured, translated, translationComplete);
    const snap = serializeProject(project);
    if (snap === history[pointer]) return;
    history = [...history.slice(0, pointer + 1), snap].slice(-HISTORY_SIZE);
    pointer = history.length - 1;
    historyLength = history.length;
    store(PROJECT_KEY, snap);
  }

  function restore(i: number) {
    pointer = i;
    project = deserializeProject(history[i]);
    if (!get(restructured ?? project.design, selected)) selected = null;
    store(PROJECT_KEY, history[i]);
  }
  const undo = () => pointer > 0 && restore(pointer - 1);
  const redo = () => pointer < historyLength - 1 && restore(pointer + 1);

  $effect(() => store(NAME_KEY, name));

  function goto(phase: Phase) {
    if (phase === project.phase) return;
    if (phase === 'design') {
      const hasChoices = project.restructure.length || project.translate.length;
      if (hasChoices && !confirm('Tornando alla progettazione ER le scelte di ristrutturazione e traduzione, e la disposizione del diagramma ristrutturato, verranno annullate. Continuare?')) return;
      project.restructure = [];
      project.translate = [];
      project.layout = {};
    } else {
      if (project.design.items.length === 0 || hasErrors(validate(project.design))) {
        alert('Il modello ER deve essere non vuoto e senza errori prima di procedere.');
        return;
      }
      if (phase === 'translate' || phase === 'schema') {
        const r = replayRestructuring(project.design, project.restructure);
        if (pendingRestructuring(r).length) { alert('Completa la ristrutturazione prima di procedere alla traduzione.'); return; }
        if (hasErrors(validate(r))) { alert('Il modello ristrutturato contiene errori: annulla le ultime scelte o torna alla progettazione.'); return; }
        if (phase === 'schema' && pendingTranslation(r, replayTranslation(r, project.translate)).length) {
          alert('Completa la traduzione prima di definire le colonne.');
          return;
        }
      }
    }
    project.phase = phase;
    selected = null;
    tool = 'select';
    commit();
  }

  function onstep(step: RestructureStep | TranslateStep) {
    if ('op' in step) {
      project.restructure.push({ ...step });
      project.translate = []; // a different restructured model invalidates earlier translation choices
    } else {
      project.translate.push({ ...step });
    }
    selected = null;
    commit();
  }

  const confirmReplace = () =>
    project.design.items.length === 0 || confirm('Il progetto corrente verrà sostituito. Se non l\'hai salvato andrà perso. Continuare?');

  function newProject() {
    if (!confirmReplace()) return;
    project = emptyProject();
    name = '';
    selected = null;
    resetHistory();
  }

  let fileInput: HTMLInputElement;
  async function openFile() {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file || !confirmReplace()) return;
    try {
      project = deserializeProject(await file.text());
    } catch (e) {
      alert(`Impossibile aprire il file: ${(e as Error).message}`);
      return;
    }
    name = file.name.replace(/\.er$/i, '');
    selected = null;
    resetHistory();
  }

  const saveFile = () => download(new Blob([serializeProject(project)], { type: 'application/json' }), `${fileBase}.er`);
  const saveSql = () => sql && download(new Blob([sql], { type: 'text/plain' }), `${fileBase}.sql`);
  const saveText = () => schema && download(new Blob([toText(schema, name.trim())], { type: 'text/plain;charset=utf-8' }), `${fileBase}.txt`);

  async function savePng() {
    selected = null; // no selection highlight in the exported image
    await tick();
    try { await exportPng(canvas!.contentGroup(), `${fileBase}.png`); }
    catch (e) { alert((e as Error).message); }
  }

  const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

  function onkey(e: KeyboardEvent) {
    if ((e.target as HTMLElement).closest('input, select, textarea')) return;
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    if (mod && (k === 'z' || k === 'y')) {
      e.preventDefault();
      if (k === 'y' || e.shiftKey) redo(); else undo();
      return;
    }
    if (e.key === 'Escape') { selected = null; tool = 'select'; return; }
    if (selected === null || project.phase === 'schema') return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && project.phase === 'design') {
      e.preventDefault();
      deleteItem(project.design, selected);
      selected = null;
      commit();
    } else if (ARROWS[e.key]) {
      e.preventDefault();
      const step = e.shiftKey ? 1 : 10;
      const [dx, dy] = [ARROWS[e.key][0] * step, ARROWS[e.key][1] * step];
      if (project.phase === 'design') moveItem(project.design, selected, dx, dy);
      else moveDerived(selected, dx, dy);
      commit();
    }
  }
</script>

<svelte:window onkeydown={onkey} />

<header>
  <strong class="logo">erschema</strong>
  <input class="pname" bind:value={name} placeholder="Nome progetto" aria-label="Nome progetto" />
  <nav class="phases" aria-label="Fasi">
    {#each Object.entries(PHASE_LABEL) as [id, label], i}
      <button aria-current={project.phase === id ? 'step' : undefined} onclick={() => goto(id as Phase)}>{i + 1}. {label}</button>
    {/each}
  </nav>
  <nav class="files">
    <button onclick={newProject}>Nuovo</button>
    <button onclick={() => fileInput.click()}>Apri…</button>
    <button onclick={saveFile} disabled={project.design.items.length === 0}>Salva .er</button>
    <button onclick={savePng} disabled={shown.items.length === 0 || project.phase === 'schema'}>Esporta PNG</button>
  </nav>
  <input bind:this={fileInput} type="file" accept=".er,application/json" hidden onchange={openFile} />
</header>

<main>
  {#if showCode}
    <section class="code" aria-label="Codice">
      {#if project.phase === 'schema'}
        <h2>SQL</h2>
        <pre>{sql}</pre>
        <div class="export">
          <button onclick={saveSql}>Esporta SQL</button>
          <button onclick={saveText}>Esporta testo</button>
        </div>
      {:else if schema}
        <SchemaView {schema} complete={translationComplete} onexport={saveSql} ontext={saveText} />
      {:else}
        <h2>Codice ER{restructured ? ' ristrutturato' : ''}</h2>
        <pre>{code || '/* modello vuoto */'}</pre>
      {/if}
    </section>
  {/if}

  <div class="toolbox" role="toolbar" aria-label="Strumenti">
    <button onclick={undo} disabled={pointer === 0} title="Annulla (Ctrl/⌘+Z)">↶<span>Annulla</span></button>
    <button onclick={redo} disabled={pointer >= historyLength - 1} title="Ripeti (Ctrl/⌘+Shift+Z)">↷<span>Ripeti</span></button>
    <hr />
    {#if project.phase === 'design'}
      <button aria-pressed={tool === 'entity'} onclick={() => (tool = tool === 'entity' ? 'select' : 'entity')}>▭<span>Entità</span></button>
      <button aria-pressed={tool === 'relationship'} onclick={() => (tool = tool === 'relationship' ? 'select' : 'relationship')}>◇<span>Relazione</span></button>
      <hr />
    {/if}
    {#if project.phase !== 'schema'}
      <button onclick={arrange} disabled={shown.items.length === 0} title="Disponi automaticamente entità, relazioni e attributi">
        ✣<span>Disponi</span>
      </button>
      <hr />
    {/if}
    <button aria-pressed={showCode} onclick={() => (showCode = !showCode)}>
      {schema ? '▤' : '{ }'}<span>{project.phase === 'schema' ? 'SQL' : schema ? 'Schema' : 'Codice'}</span>
    </button>
  </div>

  {#if project.phase === 'design'}
    <Canvas bind:this={canvas} bind:model={project.design} bind:selected bind:tool {issues} onchange={commit} />
    <Inspector bind:model={project.design} bind:selected {issues} onchange={commit} />
  {:else if project.phase === 'schema'}
    <TypesEditor schema={schema!} bind:types={project.types} bind:columns={project.columns} bind:order={project.order} onchange={commit} />
  {:else}
    <Canvas bind:this={canvas} model={shown} bind:selected bind:tool {issues} {dimmed} readonly onmove={moveDerived} onchange={commit} />
    <StepsPanel
      phase={project.phase} model={shown} {schema} bind:selected {onstep}
      onnext={() => goto(project.phase === 'restructure' ? 'translate' : 'schema')}
    />
  {/if}
</main>

<style>
  header {
    display: flex; align-items: center; gap: 16px; padding: 8px 16px; background: #1d1b1a; color: #fff; flex-wrap: wrap;
  }
  .logo { letter-spacing: .08em; font-size: 17px; }
  .pname {
    flex: 0 1 220px; min-width: 0; font: inherit; padding: 5px 8px; color: #fff;
    background: #2c2a28; border: 1px solid #4a4744; border-radius: 4px;
  }
  nav { display: flex; gap: 6px; flex-wrap: wrap; }
  .files { margin-left: auto; }
  nav button { background: transparent; color: #fff; border-color: #4a4744; }
  nav button:hover:not(:disabled) { background: #2c2a28; }
  .phases button[aria-current='step'] { background: #f1c75b; border-color: #d4a52c; color: #1d1b1a; }
  main { flex: 1; display: flex; min-height: 0; }
  .code { width: 300px; flex: none; overflow: auto; padding: 14px 16px; border-right: 1px solid var(--line); background: var(--panel); }
  .code h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); margin: 0 0 8px; }
  pre { margin: 0; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre; }
  .export { margin-top: 10px; display: flex; gap: 6px; }
  .toolbox {
    flex: none; display: flex; flex-direction: column; gap: 4px; padding: 10px 6px;
    background: var(--panel); border-right: 1px solid var(--line);
  }
  .toolbox button { display: flex; flex-direction: column; align-items: center; font-size: 20px; line-height: 1; padding: 6px 4px; width: 68px; }
  .toolbox span { font-size: 11px; margin-top: 3px; }
  .toolbox button[aria-pressed='true'] { background: #f1c75b; border-color: #d4a52c; }
  hr { width: 100%; border: none; border-top: 1px dashed var(--line); margin: 4px 0; }
  @media (max-width: 700px) {
    main { flex-wrap: wrap; }
    .code { display: none; }
  }
</style>
