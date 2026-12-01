<script lang="ts">
  import { tick } from 'svelte';
  import { emptyModel, serialize, deserialize, deleteItem, moveItem, get, type Model } from './lib/model';
  import { validate } from './lib/validate';
  import { toERCode } from './lib/ercode';
  import { download, exportPng } from './lib/png';
  import Canvas, { type Tool } from './lib/Canvas.svelte';
  import Inspector from './lib/Inspector.svelte';

  const MODEL_KEY = 'erschema.model', NAME_KEY = 'erschema.name', HISTORY_SIZE = 50;

  // localStorage can throw (private mode, blocked storage): the app must still work without it
  function readStored(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function store(key: string, value: string) {
    try { localStorage.setItem(key, value); } catch { /* autosave unavailable */ }
  }
  function loadModel(): Model {
    const text = readStored(MODEL_KEY);
    if (text) try { return deserialize(text); } catch { /* corrupted autosave: start empty */ }
    return emptyModel();
  }

  const initial = loadModel();
  let model = $state(initial);
  let name = $state(readStored(NAME_KEY) ?? '');
  let selected = $state<number | null>(null);
  let tool = $state<Tool>('select');
  let showCode = $state(true);
  let canvas: Canvas;

  const issues = $derived(validate(model));
  const code = $derived(toERCode(model));
  const fileBase = $derived((name.trim() || 'progetto-er').replace(/[^\p{L}\p{N}_-]+/gu, '_'));

  // undo history of serialized snapshots
  let history = [serialize(initial)];
  let pointer = $state(0);
  let historyLength = $state(1);

  function resetHistory() {
    history = [serialize(model)];
    pointer = 0;
    historyLength = 1;
    store(MODEL_KEY, history[0]);
  }

  function commit() {
    const snap = serialize(model);
    if (snap === history[pointer]) return;
    history = [...history.slice(0, pointer + 1), snap].slice(-HISTORY_SIZE);
    pointer = history.length - 1;
    historyLength = history.length;
    store(MODEL_KEY, snap);
  }

  function restore(i: number) {
    pointer = i;
    model = deserialize(history[i]);
    if (!get(model, selected)) selected = null;
    store(MODEL_KEY, history[i]);
  }
  const undo = () => pointer > 0 && restore(pointer - 1);
  const redo = () => pointer < historyLength - 1 && restore(pointer + 1);

  $effect(() => store(NAME_KEY, name));

  const confirmReplace = () =>
    model.items.length === 0 || confirm('Il progetto corrente verrà sostituito. Se non l\'hai salvato andrà perso. Continuare?');

  function newProject() {
    if (!confirmReplace()) return;
    model = emptyModel();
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
      model = deserialize(await file.text());
    } catch (e) {
      alert(`Impossibile aprire il file: ${(e as Error).message}`);
      return;
    }
    name = file.name.replace(/\.er$/i, '');
    selected = null;
    resetHistory();
  }

  const saveFile = () => download(new Blob([serialize(model)], { type: 'application/json' }), `${fileBase}.er`);

  async function savePng() {
    selected = null; // no selection highlight in the exported image
    await tick();
    try { await exportPng(canvas.contentGroup(), `${fileBase}.png`); }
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
    if (selected === null) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deleteItem(model, selected);
      selected = null;
      commit();
    } else if (ARROWS[e.key]) {
      e.preventDefault();
      const step = e.shiftKey ? 1 : 10;
      moveItem(model, selected, ARROWS[e.key][0] * step, ARROWS[e.key][1] * step);
      commit();
    }
  }
</script>

<svelte:window onkeydown={onkey} />

<header>
  <strong class="logo">erschema</strong>
  <input class="pname" bind:value={name} placeholder="Nome progetto" aria-label="Nome progetto" />
  <nav>
    <button onclick={newProject}>Nuovo</button>
    <button onclick={() => fileInput.click()}>Apri…</button>
    <button onclick={saveFile} disabled={model.items.length === 0}>Salva .er</button>
    <button onclick={savePng} disabled={model.items.length === 0}>Esporta PNG</button>
  </nav>
  <input bind:this={fileInput} type="file" accept=".er,application/json" hidden onchange={openFile} />
</header>

<main>
  {#if showCode}
    <section class="code" aria-label="Codice ER">
      <h2>Codice ER</h2>
      <pre>{code || '/* modello vuoto */'}</pre>
    </section>
  {/if}

  <div class="toolbox" role="toolbar" aria-label="Strumenti">
    <button onclick={undo} disabled={pointer === 0} title="Annulla (Ctrl/⌘+Z)">↶<span>Annulla</span></button>
    <button onclick={redo} disabled={pointer >= historyLength - 1} title="Ripeti (Ctrl/⌘+Shift+Z)">↷<span>Ripeti</span></button>
    <hr />
    <button aria-pressed={tool === 'entity'} onclick={() => (tool = tool === 'entity' ? 'select' : 'entity')}>▭<span>Entità</span></button>
    <button aria-pressed={tool === 'relationship'} onclick={() => (tool = tool === 'relationship' ? 'select' : 'relationship')}>◇<span>Relazione</span></button>
    <hr />
    <button aria-pressed={showCode} onclick={() => (showCode = !showCode)}>{'{ }'}<span>Codice</span></button>
  </div>

  <Canvas bind:this={canvas} bind:model bind:selected bind:tool {issues} onchange={commit} />
  <Inspector bind:model bind:selected {issues} onchange={commit} />
</main>

<style>
  header {
    display: flex; align-items: center; gap: 16px; padding: 8px 16px; background: #1d1b1a; color: #fff;
  }
  .logo { letter-spacing: .08em; font-size: 17px; }
  .pname {
    flex: 0 1 260px; min-width: 0; font: inherit; padding: 5px 8px; color: #fff;
    background: #2c2a28; border: 1px solid #4a4744; border-radius: 4px;
  }
  nav { margin-left: auto; display: flex; gap: 6px; flex-wrap: wrap; }
  nav button { background: transparent; color: #fff; border-color: #4a4744; }
  nav button:hover:not(:disabled) { background: #2c2a28; }
  main { flex: 1; display: flex; min-height: 0; }
  .code { width: 300px; flex: none; overflow: auto; padding: 14px 16px; border-right: 1px solid var(--line); background: var(--panel); }
  .code h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); margin: 0 0 8px; }
  pre { margin: 0; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre; }
  .toolbox {
    flex: none; display: flex; flex-direction: column; gap: 4px; padding: 10px 6px;
    background: var(--panel); border-right: 1px solid var(--line);
  }
  .toolbox button { display: flex; flex-direction: column; align-items: center; font-size: 20px; line-height: 1; padding: 6px 4px; width: 68px; }
  .toolbox span { font-size: 11px; margin-top: 3px; }
  .toolbox button[aria-pressed='true'] { background: #f1c75b; border-color: #d4a52c; }
  hr { width: 100%; border: none; border-top: 1px dashed var(--line); margin: 4px 0; }
  @media (max-width: 700px) {
    header { flex-wrap: wrap; }
    main { flex-wrap: wrap; }
    .code { display: none; }
  }
</style>
