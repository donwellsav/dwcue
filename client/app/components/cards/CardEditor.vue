<template>
  <section class="card-editor">
    <p v-if="error || nativeError" role="alert">{{ error || nativeError }}</p>
    <p v-if="message" role="status">{{ message }}</p>
    <div class="design-workspace">
    <div class="cards-mode-switch" role="tablist" aria-label="Cards screen">
      <button type="button" role="tab" :aria-selected="screenMode === 'design'" :class="{ chosen: screenMode === 'design' }" @click="screenMode = 'design'">Design</button>
      <button type="button" role="tab" :aria-selected="screenMode === 'builtin'" :class="{ chosen: screenMode === 'builtin' }" @click="screenMode = 'builtin'">Built-in cards</button>
    </div>
    <div v-if="screenMode === 'builtin'" class="builtin-workspace"><slot name="built-in-view" :edit="editBuiltInAndDesign" /></div>
    <div v-show="screenMode === 'design'" class="design-toolbar toolbar">
      <button class="new-card" :disabled="busy" @click="newCard('blank')">New blank card</button>
      <button :disabled="busy || !connected" @click="importCard(false)">Open…</button>
      <button :disabled="busy || !connected" title="Export a portable card file" @click="exportCard">Export…</button>
      <label class="card-name"><span class="sr-only">Card name</span><input aria-label="Card name" :value="document.name" @change="edit(card => { card.name = value($event); })"></label>
      <span class="draft-state" :class="{ 'is-dirty': draftDirty }" role="status">{{ draftDirty ? 'Unsaved draft' : currentPresetKey ? 'My card saved' : editDestination ? `Editing ${editDestination.label}` : 'Draft only' }}</span>
      <button :disabled="busy || !connected" :title="currentPresetKey ? 'Update this design in My cards' : 'Save this design in My cards on this computer. Premade defaults are never overwritten.'" @click="save(false)">{{ currentPresetKey ? 'Update My card' : 'Save to My cards' }}</button>
      <button v-if="currentPresetKey" :disabled="busy || !connected" @click="save(true)" title="Keep the original preset and save this design separately">Save a copy</button>
      <div class="history-controls" role="group" aria-label="Design history">
      <button :disabled="!canUndo" @click="history('undo')" title="Undo design"><span class="material-symbols-rounded" aria-hidden="true">undo</span><span class="sr-only">Undo design</span></button>
      <button :disabled="!canRedo" @click="history('redo')" title="Redo design"><span class="material-symbols-rounded redo-symbol" aria-hidden="true">undo</span><span class="sr-only">Redo design</span></button>
      </div>
      <button class="apply-design" :disabled="busy || diagnostics.length > 0 || !connected" @click="apply">{{ outputSelected ? 'Update on output' : 'Apply design' }}</button>
      <slot name="window-controls" />
    </div>
    <CardAssignment :card="document" :font-document="fontDocument" :unavailable="busy || diagnostics.length > 0 || !connected" @destination-change="destinationChanged" />
    <div v-if="pending" class="notice">Replace your current draft with “{{ pending.name }}”? Unsaved design changes will be discarded.
      <button @click="attempt(() => replace(pending!, pendingPresetKey, pendingDestination))">Replace draft</button><button @click="pending = null; pendingDestination = null">Keep editing</button></div>
    <ul v-if="diagnostics.length" role="alert"><li v-for="item in diagnostics" :key="item">{{ item }}</li></ul>
    <details v-if="warnings.length"><summary>Font portability/style notes</summary><p v-for="warning in warnings" :key="warning">{{ warning }}</p></details>
    <div v-show="screenMode === 'design'" class="workspace" :class="{ 'has-selection': selected }">
      <aside class="layers" aria-label="Card parts">
        <section class="parts-list" aria-label="Card parts">
        <h4 class="workspace-panel-header">Parts <span>{{ layers.length }}</span></h4>
        <!-- A real parts palette instead of a pull-down: one button per part,
             grouped, added to the middle of the card (or into the selected group). -->
        <div class="part-palette" aria-label="Add a part">
          <section v-for="group in partPalette" :key="group.label" class="part-palette__group">
            <h5>{{ group.label }}</h5>
            <div class="part-palette__grid">
              <button v-for="part in group.parts" :key="part.id" type="button" class="part-palette__button" :disabled="busy || (part.id === 'media' && !connected)" :title="part.title" @click="addPalettePart(part.id)">
                <span class="material-symbols-rounded" aria-hidden="true">{{ part.icon }}</span><span>{{ part.label }}</span>
              </button>
            </div>
          </section>
          <section class="part-palette__group">
            <h5>Saved parts</h5>
            <div class="part-palette__grid">
              <button v-for="preset in presets" :key="preset.key" type="button" class="part-palette__button" :disabled="busy || !connected || !!preset.error" :title="preset.error ? `${preset.name} — unreadable` : `Insert ${preset.name}`" @click="recall(preset.key, true)">
                <span class="material-symbols-rounded" aria-hidden="true">bookmark</span><span>{{ preset.name }}</span>
              </button>
              <button type="button" class="part-palette__button" :disabled="busy || !connected" title="Insert parts from a .dwcard file" @click="importCard(true)">
                <span class="material-symbols-rounded" aria-hidden="true">file_open</span><span>From file…</span>
              </button>
            </div>
          </section>
        </div>
        <div class="layer-items" role="group" aria-label="Parts in canvas">
        <template v-for="entry in layers" :key="entry.module.id">
        <div v-if="editingLayerId === entry.module.id" class="layer-button layer-rename" :style="{ paddingLeft: `${8 + entry.depth * 14}px` }"><input :data-layer-rename="entry.module.id" v-model="editingLayerName" maxlength="200" aria-label="Part name" @keydown.enter.prevent="commitLayerRename(entry.module)" @keydown.esc.prevent="cancelLayerRename" @blur="commitLayerRename(entry.module)"></div>
        <button v-else class="layer-button" :class="{ chosen: selectedId === entry.module.id }"
          :aria-pressed="selectedId === entry.module.id" :draggable="!draft.isLocked(entry.module.id)" :title="draft.isLocked(entry.module.id) ? 'Locked part' : 'Double-click or press F2 to rename · drag to reorder'" @keydown.f2.stop.prevent="beginLayerRename(entry.module, $event)" @dragstart="startLayerDrag($event, entry.module.id)" @dragover.prevent @drop.stop.prevent="dropLayer(entry.module.id)" @dragend="draggedLayer = ''" :style="{ paddingLeft: `${8 + entry.depth * 14}px` }" @click="selectedId = entry.module.id"><span class="layer-name" @dblclick.stop.prevent="beginLayerRename(entry.module, $event)">{{ entry.module.name }}</span><span class="layer-kind">{{ entry.module.locked ? 'Locked · ' : '' }}{{ entry.module.kind }}{{ !entry.module.visible ? ' · hidden' : '' }}</span></button>
        </template>
        </div>
        <div v-if="selected" class="layer-actions"><button title="Duplicate part" aria-label="Duplicate part" :disabled="ancestorLocked" @click="duplicate"><span class="material-symbols-rounded" aria-hidden="true">content_copy</span></button><button title="Remove part" aria-label="Remove part" :disabled="selectionLocked" @click="remove"><span class="material-symbols-rounded" aria-hidden="true">delete</span></button><button title="Bring forward" aria-label="Bring part forward" :disabled="selectionLocked" @click="reorder(1)"><span class="material-symbols-rounded" aria-hidden="true">flip_to_front</span></button><button title="Send backward" aria-label="Send part backward" :disabled="selectionLocked" @click="reorder(-1)"><span class="material-symbols-rounded" aria-hidden="true">flip_to_back</span></button><button class="layer-file-action" aria-label="Save selected parts" title="Save selected parts as a reusable preset" :disabled="busy || !connected" @click="saveSelection(false)">Save parts</button><button class="layer-file-action" aria-label="Export selected parts" title="Export selected parts to a portable card file" :disabled="busy || !connected" @click="saveSelection(true)">Export parts</button></div>
        </section>
        <section v-if="unusedTimerSources.length" class="unused-sources" aria-label="Unused timer sources"><h4>Unused timers</h4><div v-for="timer in unusedTimerSources" :key="timer.id"><span>{{ timer.name }}</span><button :aria-label="`Remove unused timer ${timer.name}`" title="Remove unused timer source from the draft" @click="removeTimerSource(timer.id)"><span class="material-symbols-rounded" aria-hidden="true">delete</span></button></div></section>
      </aside>
      <div class="preview"><div class="canvas-heading"><strong>Canvas</strong>
        <select aria-label="Canvas size preset" title="Canvas size preset" value="" @change="canvasPreset(takeChoice($event))"><option value="">Size preset…</option><option v-for="size in canvasSizes" :key="size.id" :value="size.id">{{ size.label }}</option></select>
        <label>W <input aria-label="Canvas width in pixels" type="number" min="1" max="16384" step="any" v-model.number="canvasWidth"></label><label>H <input aria-label="Canvas height in pixels" type="number" min="1" max="16384" step="any" v-model.number="canvasHeight"></label><button title="Resize canvas; existing parts keep their positions and sizes" @click="resizeCanvas">Resize</button>
        <label>Output <select aria-label="Card output sizing" title="Match height scales proportionally; narrow outputs can crop the sides. Whole card fits without cropping. Apply sends this setting to output." :value="document.outputFit" @change="edit(card => { card.outputFit = value($event) as CardDocument['outputFit']; })"><option value="height">Fit height</option><option value="contain">Whole card</option></select></label><span>Draft preview</span>
        <InlineColorPicker label="Background" :value="document.background || '#000000'" fine-tune opaque
          :extra-presets="backgroundColorPresets.map(preset => preset.color)"
          title="Background (matte) colour behind every part; it fills the whole screen on output"
          @change="edit(card => { card.background = $event; })" />
      </div>
      <CardScene :document="document" :font-document="fontDocument" :editable="props.active !== false" :selected-id="selectedId" :project-bands="projectBands"
        @select="selectedId = $event" @move="moveLayer" @resize="resizeLayer" @diagnostics="diagnostics = $event" @warnings="warnings = $event" /></div>
    <section v-if="selected" ref="inspector" class="inspector" :aria-label="`${selected.kind} properties`">
      <p v-if="ancestorLocked">This layer belongs to a locked group. Select and unlock that group to edit its contents.</p>
      <header class="part-identity inspector-heading"><label><span class="sr-only">Part name</span><input :value="selected.name" :disabled="selectionLocked" @change="update(module => { module.name = value($event); })"></label>
      <div class="part-switches"><label><input type="checkbox" :checked="selected.locked" :disabled="ancestorLocked" @change="update(module => { module.locked = checked($event); }, true)"> Lock</label>
      <label><input type="checkbox" :checked="selected.visible" :disabled="selectionLocked" @change="update(module => { module.visible = checked($event); })"> Visible</label></div></header>
      <fieldset :disabled="selectionLocked" class="inspector-fields property-grid">
        <fieldset v-if="selected && selectedTimer" :disabled="selectionLocked" class="timer-setup-row timer-setup-inspector" aria-label="Selected timer setup" title="Draft setup only. Apply, then Reset to use a changed duration. Shared displays use the same source.">
          <label>Timer name<input maxlength="200" :value="selectedTimer.name" @change="edit(card => { card.timers.find(timer => timer.id === selectedTimer!.id)!.name = value($event); })"></label>
          <label>Mode<select :value="selectedTimer.mode" @change="edit(card => { card.timers.find(timer => timer.id === selectedTimer!.id)!.mode = value($event) as CardTimerDefinition['mode']; })"><option value="countdown">Countdown timer</option><option value="countup">Stopwatch</option><option value="target">Countdown to time</option></select></label>
          <div v-if="selectedTimer.mode !== 'target'" class="duration-editor"><span>Duration</span>
            <div class="duration-fields" role="group" aria-label="Timer duration">
              <label>H<input type="number" min="0" max="9999" step="1" aria-label="Duration hours" :value="Math.floor(selectedTimer.durationSeconds / 3600)" @change="setSelectedTimerDurationPart('hours', number($event))"></label>
              <label>Min<input type="number" min="0" max="59" step="1" aria-label="Duration minutes" :value="Math.floor(selectedTimer.durationSeconds / 60) % 60" @change="setSelectedTimerDurationPart('minutes', number($event))"></label>
              <label>Sec<input type="number" min="0" max="59" step="1" aria-label="Duration seconds" :value="Math.floor(selectedTimer.durationSeconds) % 60" @change="setSelectedTimerDurationPart('seconds', number($event))"></label>
            </div>
            <div class="duration-presets" role="group" aria-label="Quick durations"><button v-for="minutes in [5, 10, 15, 30, 60]" :key="minutes" type="button" :class="{ chosen: selectedTimer.durationSeconds === minutes * 60 }" :aria-label="`Set duration to ${minutes} minutes`" @click="setSelectedTimerMinutes(minutes)">{{ minutes }}m</button></div>
          </div>
          <label v-else>Target date / time<input type="datetime-local" step="1" :value="localDateTime(selectedTimer.targetEpochMs)" @change="edit(card => { card.timers.find(timer => timer.id === selectedTimer!.id)!.targetEpochMs = new Date(value($event)).getTime(); })"></label>
          <label>At zero<select :value="selectedTimer.endBehavior" @change="edit(card => { card.timers.find(timer => timer.id === selectedTimer!.id)!.endBehavior = value($event) as CardTimerDefinition['endBehavior']; })"><option value="hold">Hold at zero</option><option value="overtime">Show overtime</option></select></label>
          <label>Display<select :value="selected.timerFormat" @change="update(module => { module.timerFormat = value($event) as CardModule['timerFormat']; })"><option v-for="format in ['auto', 'hms', 'ms', 'seconds', 'stacked', 'bar', 'ring']" :key="format">{{ format }}</option></select></label>
          <small>Draft setup · Apply, then Reset</small>
        </fieldset>
        <fieldset v-if="selected.kind === 'clock'" class="timer-setup-row timer-setup-inspector" aria-label="Selected clock setup">
          <label>Clock format<select :value="selected.clockFormat" @change="update(module => { module.clockFormat = value($event) as CardModule['clockFormat']; })"><option value="24h">24 hour</option><option value="12h">12 hour</option><option value="analog">Analog</option></select></label>
          <label>Time zone<input :value="selected.timeZone" list="card-time-zone-options" placeholder="Local, or choose a zone" @change="update(module => { module.timeZone = value($event); })"><datalist id="card-time-zone-options"><option value="" label="Local (this computer)"></option><option value="UTC"></option><option value="Europe/London"></option><option value="Europe/Paris"></option><option value="America/New_York"></option><option value="America/Chicago"></option><option value="America/Denver"></option><option value="America/Los_Angeles"></option><option value="Asia/Dubai"></option><option value="Asia/Tokyo"></option><option value="Australia/Sydney"></option></datalist></label>
          <small>Simple clock setup · no start/stop needed</small>
        </fieldset>
        <section class="content-tools tool-tile" aria-label="Part content"><h4>Content &amp; appearance</h4>
        <TestCardControls v-if="selectedPatternConfig" :key="selected.id" :config="selectedPatternConfig" :disabled="selectionLocked" visual-only @change="changePattern" />
        <div v-if="(selected.kind === 'image' || selected.kind === 'video')" class="text-field">
          <p>Media: {{ selectedMedia?.name || 'Missing asset' }} · {{ selected.kind }}</p>
          <button :disabled="busy" @click="replaceSelectedMedia">Replace {{ selected.kind }}…</button>
          <label>Fit inside layer <select :value="selected.fit" @change="update(module => { module.fit = value($event) as CardModule['fit']; })"><option value="contain">Show all (may letterbox)</option><option value="cover">Fill and crop edges</option><option value="fill">Stretch to fit</option></select></label>
          <small>Changes only this layer’s media. Keeps its name, position, size, transforms and animation; duplicated layers keep their original media. Undo restores the previous asset.</small>
        </div>
        <template v-if="selected.kind === 'text'">
          <label v-if="selected.runs.length" class="text-run-choice">Text part<select v-model.number="styledRunIndex"><option v-for="(_, index) in selected.runs" :key="index" :value="index">Part {{ index + 1 }}</option></select></label>
          <label v-if="!selected.runs.length" class="text-field">Text <textarea rows="3" :value="selected.text" @change="update(module => { module.text = value($event); })" /></label>
          <label v-for="(run, index) in selected.runs" v-show="index === styledRunIndex" :key="index" class="text-field"><span class="sr-only">Text · part {{ index + 1 }}</span><textarea rows="2" :data-run-index="index" :value="run.text" @change="editRuns(runs => { runs[index]!.text = value($event); })" /></label>
        </template>
        <div class="text-appearance" v-if="(selected.kind === 'text' || (selected.kind === 'timer' && selected.timerFormat !== 'bar') || (selected.kind === 'clock' && selected.clockFormat !== 'analog'))">
          <template v-if="selected.kind !== 'text' || !selected.runs.length">
          <label class="font-family">Bundled font <select :value="selected.typography.font.family" @change="update(module => { module.typography.font = { source: 'builtin', family: value($event), version: cardFontRevision }; })"><option v-for="font in cardFontFamilies" :key="font.id" :value="font.id">{{ font.family }}</option></select></label>
          <label>Size <input type="number" min="1" max="16384" :value="selected.typography.size" @change="update(module => { module.typography.size = number($event); module.typography.minSize = Math.min(module.typography.minSize, module.typography.size); })"></label>
          <label>Color <input type="color" :value="selected.typography.color" @input="update(module => { module.typography.color = value($event); })"></label>
          </template>
          <template v-for="(run, index) in selected.kind === 'text' ? selected.runs : []" :key="index">
            <template v-if="index === styledRunIndex">
              <label class="font-family">Part font <select :value="run.typography.font.family" @change="editRuns(runs => { runs[index]!.typography.font = { source: 'builtin', family: value($event), version: cardFontRevision }; })"><option v-for="font in cardFontFamilies" :key="font.id" :value="font.id">{{ font.family }}</option></select></label>
              <label>Part size <input type="number" min="1" max="16384" :value="run.typography.size" @change="editRuns(runs => { const style = runs[index]!.typography; style.size = number($event); style.minSize = Math.min(style.minSize, style.size); })"></label>
              <label>Part color <input type="color" :value="run.typography.color" @change="editRuns(runs => { runs[index]!.typography.color = value($event); })"></label>
              <label class="run-weight">Part weight <input type="number" min="1" max="1000" :value="run.typography.weight" @change="editRuns(runs => { runs[index]!.typography.weight = number($event); })"></label>
              <label class="run-italic"><input type="checkbox" :checked="run.typography.italic" @change="editRuns(runs => { runs[index]!.typography.italic = checked($event); })"> Part italic</label>
            </template>
          </template>
          <label>Align <select :value="selected.typography.align" @change="update(module => { module.typography.align = value($event) as CardTypography['align']; })"><option>left</option><option>center</option><option>right</option><option>justify</option></select></label>
          <label>Text fit <select :disabled="selected.warp.mode === 'arc'" :value="selected.typography.fit" @change="update(module => { module.typography.fit = value($event) as CardTypography['fit']; })"><option value="fixed">Keep size</option><option value="shrink">Shrink</option></select></label>
          <div v-if="selected.kind !== 'text' || !selected.runs.length" class="font-toggles"><label><input type="checkbox" :checked="selected.typography.weight >= 600" @change="update(module => { module.typography.weight = checked($event) ? 700 : 400; })"> Bold</label><label><input type="checkbox" :checked="selected.typography.italic" @change="update(module => { module.typography.italic = checked($event); })"> Italic</label></div>
        </div>
        <section v-if="selected.kind === 'text'" class="text-field styled-parts"><h4 class="sr-only">Styled text</h4>
          <button v-if="!selected.runs.length" @click="enableStyledText">Enable styled text</button>
          <template v-else>
            <button :disabled="selected.runs.length >= 1024" aria-label="Add text part" @click="addTextPart">Add part</button>
            <button aria-label="Remove text part" @click="editRuns(runs => { runs.splice(styledRunIndex, 1); })">Remove part</button>
            <button class="plain-text" title="Keep words and use the base text style" @click="update(module => { module.text = module.runs.map(run => run.text).join(''); module.runs = []; })">Use plain text</button>
          </template>
        </section>
        <div v-if="selected.kind === 'shape'" class="background-fill text-field"><div class="shape-style-toggle" role="group" aria-label="Shape style"><button type="button" :class="{ chosen: !shapeIsOutline(selected) }" :aria-pressed="!shapeIsOutline(selected)" title="Filled with the fill colour" @click="setShapeStyle('solid')">Solid</button><button type="button" :class="{ chosen: shapeIsOutline(selected) }" :aria-pressed="shapeIsOutline(selected)" title="Only the border is drawn; the inside is see-through" @click="setShapeStyle('outline')">Outline</button></div><label>Fill <input type="color" :value="selected.fill.slice(0, 7)" :disabled="shapeIsOutline(selected)" title="Fill colour (Outline shapes have no fill)" @input="update(module => { module.fill = value($event); })"></label>
          <div class="background-presets" role="group" aria-label="Background color presets"><button v-for="preset in backgroundColorPresets" :key="preset.id" type="button" class="background-swatch" :class="{ chosen: selected.fill.toUpperCase() === preset.color }" :style="{ backgroundColor: preset.color }" :title="preset.name" :aria-label="`Use ${preset.name} background`" :aria-pressed="selected.fill.toUpperCase() === preset.color" @click="update(module => { module.fill = preset.color; })"></button></div>
        </div>
        <section v-if="selected.kind === 'timer'" class="timer-sharing text-field"><label>Source <select title="Displays sharing a source stay synchronized" :value="selected.timerId" @change="update(module => { module.timerId = value($event); })"><option v-for="(timer, index) in document.timers" :key="timer.id" :value="timer.id">{{ index + 1 }} · {{ timer.name || 'Unnamed source' }} · {{ timerDisplayCounts.get(timer.id) || 0 }} display(s)</option></select></label><button :disabled="(timerDisplayCounts.get(selected.timerId) || 0) < 2" title="Copy setup for this display only. Other displays keep their source; this copy starts stopped on Apply. Undo rejoins the original." @click="independentTimer">Independent</button></section>
        </section>
        <section class="position-settings tool-tile" aria-label="Position and size"><h4>Position &amp; size</h4><div class="inspector-fields">
        <label v-for="field in geometry" :key="field">{{ geometryLabels[field] }} <input type="number" step="any" :value="selected[field]" @change="update(module => { module[field] = number($event); })"></label>
        <div class="text-field">
          <div class="toolbar"><button class="fit-part" @click="fitLayout">Fit to {{ layers.find(entry => entry.module.id === selectedId)?.depth ? 'group' : 'canvas' }}</button><button v-for="alignment in ['left', 'center', 'right', 'top', 'middle', 'bottom'] as const" :key="alignment" :title="`Align ${alignment}`" :aria-label="`Align ${alignment}`" @click="align(alignment)">{{ alignment }}</button></div>
          <div class="toolbar"><span title="Move the selected part by 10 pixels">10 px</span><button aria-label="Move layer left 10 pixels" @click="nudge(-10, 0)">←</button><button aria-label="Move layer up 10 pixels" @click="nudge(0, -10)">↑</button><button aria-label="Move layer down 10 pixels" @click="nudge(0, 10)">↓</button><button aria-label="Move layer right 10 pixels" @click="nudge(10, 0)">→</button></div>
        </div>
        </div></section>
        <section v-if="selected.kind === 'timer'" class="timer-color-settings text-field">
          <label>Timer colors <select :value="selected.colorMode" @change="update(module => { module.colorMode = value($event) as CardModule['colorMode']; if (!module.bands.length) module.bands = [{ startSeconds: 120, color: '#ffffff' }, { startSeconds: 30, color: '#eab308' }, { startSeconds: 0, color: '#ef4444' }]; })"><option value="project">Project clock colors</option><option value="custom">Custom thresholds</option><option value="fixed">Fixed text color</option></select></label>
          <div v-if="selected.colorMode === 'custom'" class="timer-band-grid"><label v-for="(band, index) in selected.bands" :key="index"><span>≥ seconds</span><input type="number" min="0" :value="band.startSeconds" :aria-label="`Threshold ${index + 1} seconds`" @change="update(module => { module.bands[index]!.startSeconds = number($event); })"><input type="color" :value="band.color" :aria-label="`Threshold ${index + 1} color`" @input="update(module => { module.bands[index]!.color = value($event); })"></label></div>
        </section>
        <details class="advanced-tools"><summary>Style, transform &amp; motion</summary><section class="effect-settings">
        <section class="transform-tools tool-tile" aria-label="Transform"><h4>Transform</h4><div class="inspector-fields">
          <label v-for="field in transforms" :key="field">{{ geometryLabels[field] }} <input type="number" step="any" :value="selected[field]" @change="update(module => { module[field] = number($event); })"></label>
          <small>Scale 1 = normal; −1 = mirror. Fit keeps transforms.</small>
        </div></section>
        <section class="motion-tools tool-tile" aria-label="Warp and animation"><h4>Warp &amp; animation</h4>
          <label>Warp <select :value="selected.warp.mode" @change="update(module => { module.warp.mode = value($event) as CardModule['warp']['mode']; if (module.warp.mode === 'arc') module.typography.fit = 'fixed'; })"><option value="none">None</option><option v-if="['text', 'clock', 'timer'].includes(selected.kind)" value="arc">Curve text</option><option value="perspective">Four-corner perspective</option></select></label>
          <template v-if="selected.warp.mode === 'arc'"><label>Curve degrees <input type="number" min="-180" max="180" :value="selected.warp.amount" @change="update(module => { module.warp.amount = number($event); })"></label><p>Fixed-size text with explicit line breaks. Positive values arch upward; negative values bend downward.</p></template>
          <template v-if="selected.warp.mode === 'perspective'"><p>Corner positions as fractions of the layer size. 0 is left/top; 1 is right/bottom. Keep the four corners in order without crossing.</p><label v-for="(label, index) in ['Top left X', 'Top left Y', 'Top right X', 'Top right Y', 'Bottom right X', 'Bottom right Y', 'Bottom left X', 'Bottom left Y']" :key="label">{{ label }} <input type="number" min="-10" max="10" step="0.05" :value="selected.warp.corners[index]" @change="update(module => { module.warp.corners[index] = number($event); })"></label><button @click="update(module => { module.warp.corners = [0, 0, 1, 0, 1, 1, 0, 1]; })">Reset corners</button></template>
          <label>Animation <select :value="selected.animation.kind" @change="update(module => { module.animation.kind = value($event) as CardModule['animation']['kind']; })"><option>none</option><option>pulse</option><option>pan</option><option>gradient</option></select></label>
          <label v-if="selected.animation.kind !== 'none'">Cycle (sec) <input type="number" min="0.1" :value="selected.animation.duration" @change="update(module => { module.animation.duration = number($event); })"></label><small>Animation is paused in the draft.</small>
        </section>
        <div v-if="['text', 'timer', 'clock', 'shape'].includes(selected.kind)" class="inspector-fields typography-tools tool-tile"><h4>{{ selected.kind === 'shape' ? 'Shape style' : selected.kind === 'text' && selected.runs.length ? 'Base text style' : 'Text style' }}</h4>
          <template v-if="['text', 'timer', 'clock'].includes(selected.kind)">
          <div class="toolbar" title="Copy/paste base font and appearance only; styled parts, content and timer source stay unchanged."><button aria-label="Copy base text style" @click="copyTypography">Copy style</button><button aria-label="Paste base text style" :disabled="!copiedTypography" @click="pasteTypography">Paste style</button></div>
            <label class="local-font">Optional local font <input :value="selected.typography.font.source === 'local' ? selected.typography.font.family : ''" placeholder="Exact installed family" @change="update(module => { module.typography.font = { source: 'local', family: value($event), version: '' }; })"></label>
            <label>Weight <input type="number" min="1" max="1000" :value="selected.typography.weight" @change="update(module => { module.typography.weight = number($event); })"></label>
            <label v-for="field in textNumbers" :key="field">{{ textNumberLabels[field] }} <input type="number" step="any" :value="selected.typography[field]" @change="update(module => { module.typography[field] = number($event); })"></label>
            <label>Vertical position <select :value="selected.typography.verticalAlign" @change="update(module => { module.typography.verticalAlign = value($event) as CardTypography['verticalAlign']; })"><option>top</option><option>center</option><option>bottom</option></select></label>
            <label>Stroke <input type="color" :value="selected.typography.strokeColor" @input="update(module => { module.typography.strokeColor = value($event); })"></label>
            <label>Shadow <input type="color" :value="selected.typography.shadowColor.slice(0, 7)" @input="update(module => { module.typography.shadowColor = value($event); })"></label>
          </template>
          <template v-if="selected.kind === 'shape'"><label>Corner radius <input type="number" min="0" :value="selected.radius" @change="update(module => { module.radius = number($event); })"></label><label>Border width <input type="number" min="0" :value="selected.borderWidth" @change="update(module => { module.borderWidth = number($event); })"></label><label>Border color <input type="color" :value="selected.borderColor" @input="update(module => { module.borderColor = value($event); })"></label></template>
        </div></section></details>
      </fieldset>
    </section>
      <section v-else class="inspector-empty" aria-label="Selected part">
        <h4>Edit a part</h4>
        <p>Select a part on the canvas or in Parts to edit its content and appearance.</p>
      </section>
      <details class="card-library folding-panel" open><summary class="workspace-panel-header">Cards <span>{{ presets.length + catalog.length }}</span></summary>
        <div class="preset-tiles" @wheel.prevent="scrollCardPreviews"><template v-if="!presets.length"><span class="preset-group-label">My cards</span><span class="preset-empty">No saved cards yet</span></template><template v-for="entry in orderedCards" :key="entry.key"><span v-if="cardGroupLabel(entry)" class="preset-group-label">{{ cardGroupLabel(entry) }}</span><button class="preset-tile" :class="{ 'is-editing': currentPresetKey === entry.key, 'is-live': outputSelected && appliedPresetOrigin?.cardId === active?.id && appliedPresetOrigin?.key === entry.key }" :aria-pressed="currentPresetKey === entry.key" :disabled="busy || (!entry.template && !connected) || !!entry.error" :draggable="!busy && !entry.error" :title="entry.error || `${entry.name} — ${entry.template ? 'start an editable copy' : 'open to edit'}; drag to rearrange`" @click="entry.template ? newCard(entry.key) : recall(entry.key)" @dragstart="draggedPreset = entry.key" @dragover.prevent @drop.prevent="movePreset(draggedPreset, entry.key); draggedPreset = ''" @dragend="draggedPreset = ''" @keydown.alt.left.prevent="stepPreset(entry.key, -1)" @keydown.alt.up.prevent="stepPreset(entry.key, -1)" @keydown.alt.right.prevent="stepPreset(entry.key, 1)" @keydown.alt.down.prevent="stepPreset(entry.key, 1)"><CardThumbnail :card="entry.card" :preset-key="entry.template ? undefined : entry.key" :revision="libraryRevision" :font-document="fontDocument" :project-bands="projectBands" /><span class="preset-tile__name">{{ entry.name }}</span><span v-if="outputSelected && appliedPresetOrigin?.cardId === active?.id && appliedPresetOrigin?.key === entry.key" class="preset-tile__live">Live</span></button></template></div>
      </details>
    </div>
    <section class="card-output-state" aria-label="Card output">
      <div class="output-summary" role="status"><strong>{{ outputSelected ? 'Picture: custom card' : builtInSelected ? 'Picture: built-in card' : 'Picture: cue' }}</strong><span class="applied-name">{{ active ? `Applied: ${active.name}` : 'No card applied' }}</span></div>
      <button v-if="active" :disabled="busy" @click="attempt(() => active && stage(active))">Edit applied card</button>
      <button :disabled="busy || !connected || !active || outputSelected" @click="selectOutput">Show applied card</button>
      <button :disabled="!connected" @click="clearOutput">Return to cue picture</button>

    </section>
    <CardTimerControls class="applied-timers" :manual-card="active" :manual-snapshot="snapshot" :assigned="assignedTimers" :connected="connected" />

    </div>
  </section>
</template>
<script setup lang="ts">
import { cardRenderingProblems, resolveCardProjectColors } from '~/utils/cardRendering';
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { CardDocument, CardModule, CardModuleKind, CardPresetEntry, CardTypography, CardTimerDefinition } from '~/types/card';
import { createCardDocument, createCardModule } from '../../../electron/card-document.mjs';
import { CardDraft, findCardModule } from '~/utils/cardDraft';
import { cloneCardData } from '~/utils/cardClone';
import { createCardStarter, createVisualCard, type CardStarterPreset } from '~/utils/cardPresets';
import { cardCatalog } from '~/utils/cardCatalog';
import { cardPatternFromConfig } from '../../../electron/card-pattern.mjs';
import { createTestCardConfig, type TestCardConfig } from '../../../electron/test-card-config.mjs';
import TestCardControls from '../TestCardControls.vue';
import { cardFontFamilies, cardFontRevision, prepareCardFonts } from '~/utils/cardFonts';
import { prepareCardImages } from '~/utils/cardImages';
import { useCardStudio } from '~/composables/useCardStudio';
import CardScene from './CardScene.vue';
import InlineColorPicker from '../InlineColorPicker.vue';
import { buildCardPart, type CardPartId } from '~/utils/cardParts';
import CardAssignment from './CardAssignment.vue';
import CardThumbnail from './CardThumbnail.vue';
import CardTimerControls from './CardTimerControls.vue';
import type { CardAssignmentContext } from '~/composables/useCardAssignments';
import { useStandaloneCard } from '~/composables/useStandaloneCard';
const assignments = useCardAssignments();
const { request: editRequest, editing: editDestination } = useCardEditRequest();
const pendingDestination = shallowRef<CardAssignmentContext | null>(null);
const catalog = cardCatalog;
const props = defineProps<{ projectBands?: { startSeconds: number; color: string }[]; builtInSelected?: boolean; active?: boolean; fontDocument?: Document }>();
const emit = defineEmits<{ returnToCue: [] }>();
const { active, snapshot, outputSelected, connected, error: nativeError, assignedTimers } = useCardStudio();
// This client-only app retains the actual history when settings close/reopen.
// Do not proxy a class with private fields, or serialize it into a preset.
const { currentProject } = useProject();
const draftProject = useState<unknown>('video-card-editor-project', () => null);
const retainedDraft = useState<CardDraft | null>('video-card-editor-draft', () => null);
let initialized = retainedDraft.value !== null;
let draft = retainedDraft.value ?? new CardDraft();
if (!retainedDraft.value) draftProject.value = currentProject.value;
retainedDraft.value = markRaw(draft);
const document = shallowRef(draft.document);
const draftRevision = useState('video-card-editor-revision', () => 0);
const draftDirty = computed(() => { draftRevision.value; return draft.dirty; });
// A preset file and an applied runtime instance have separate identities.
// Share only this editor's origin across settings close/reopen, never in .dwcard.
const presetOrigin = useState<{ cardId: string; key: string } | null>('video-card-editor-preset-origin', () => null);
const currentPresetKey = computed(() => presetOrigin.value?.cardId === document.value.id ? presetOrigin.value.key : undefined);
const selectedId = ref(''); const error = ref(''); const message = ref('');
const inspector = ref<HTMLElement | null>(null);
const styledRunIndex = ref(0);
watch(selectedId, () => { styledRunIndex.value = 0; });
let draggedLayer = '';
const editingLayerId = ref('');
const editingLayerName = ref('');
function beginLayerRename(module: CardModule, event: Event) {
  if (draft.isLocked(module.id)) return;
  const hostDocument = (event.currentTarget as HTMLElement).ownerDocument;
  editingLayerId.value = module.id;
  editingLayerName.value = module.name;
  void nextTick(() => {
    const input = hostDocument.querySelector<HTMLInputElement>(`[data-layer-rename="${CSS.escape(module.id)}"]`);
    input?.focus(); input?.select();
  });
}
function cancelLayerRename() { editingLayerId.value = ''; editingLayerName.value = ''; }
function commitLayerRename(module: CardModule) {
  if (editingLayerId.value !== module.id) return;
  const name = editingLayerName.value.trim();
  cancelLayerRename();
  if (!name || name === module.name) return;
  edit(card => { const target = findCardModule(card.modules, module.id); if (target) target.name = name; });
}
function startLayerDrag(event: DragEvent, id: string) { draggedLayer = id; if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', id); } }
function dropLayer(id: string) { if (draggedLayer) attempt(() => { draft.moveBefore(draggedLayer, id); }); draggedLayer = ''; }
watch(selectedId, () => { if (inspector.value) inspector.value.scrollTop = 0; }, { flush: 'post' });
// Closing settings must not bypass an in-flight operation or lose its library refresh.
const busy = useState<boolean>('video-card-editor-busy', () => false);
const presets = useState<CardPresetEntry[]>('video-card-editor-presets', () => []);
const libraryRevision = useState('cards-library-preview-revision', () => Date.now());
const appliedPresetOrigin = useState<{ cardId: string; key: string } | null>('cards-applied-preset-origin', () => null);
watch(presets, () => { libraryRevision.value++; });
const { ordered: presetOrder, move: movePreset, step: stepPreset } = useCardOrder('video-card-preset-order', computed(() => [...presets.value.map(preset => preset.key), ...catalog.map(entry => entry.id)]));
const orderedCards = computed(() => {
  const byKey = new Map<string, { key: string; name: string; template: boolean; card?: CardDocument; error?: string }>();
  for (const preset of presets.value) byKey.set(preset.key, { ...preset, template: false });
  for (const entry of catalog) byKey.set(entry.id, { key: entry.id, name: entry.label, template: true, card: entry.card });
  return presetOrder.value.map(key => byKey.get(key)!);
});
let draggedPreset = '';
function cardGroupLabel(entry: { template: boolean }) {
  const index = orderedCards.value.indexOf(entry as (typeof orderedCards.value)[number]);
  if (index < 0) return '';
  if (entry.template && orderedCards.value.findIndex(item => item.template) === index) return 'Preset cards';
  if (!entry.template && orderedCards.value.findIndex(item => !item.template) === index) return 'My cards';
  return '';
}
function scrollCardPreviews(event: WheelEvent) {
  const strip = event.currentTarget as HTMLElement;
  const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? strip.clientWidth : 1;
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
  strip.scrollLeft += delta * unit;
}
const diagnostics = ref<string[]>([]); const warnings = ref<string[]>([]);
const pendingPresetKey = ref<string>();
const pending = shallowRef<CardDocument | null>(null); const canUndo = ref(draft.canUndo); const canRedo = ref(draft.canRedo);
const textNumbers = ['minSize', 'lineHeight', 'letterSpacing', 'strokeWidth', 'shadowX', 'shadowY', 'shadowBlur'] as const;
const textNumberLabels = {
  minSize: 'Min size (px)', lineHeight: 'Line height (×)',
  letterSpacing: 'Spacing (px)', strokeWidth: 'Outline (px)',
  shadowX: 'Shadow X (px)', shadowY: 'Shadow Y (px)',
  shadowBlur: 'Blur (px)',
};
const geometry = ['x', 'y', 'width', 'height'] as const;
const backgroundColorPresets = [
  { id: 'midnight', name: 'Midnight', color: '#101827' },
  { id: 'black', name: 'Black', color: '#000000' },
  { id: 'white', name: 'White', color: '#FFFFFF' },
  { id: 'slate', name: 'Slate', color: '#475569' },
  { id: 'chroma-green', name: 'Chroma green', color: '#00FF00' },
  { id: 'chroma-blue', name: 'Chroma blue', color: '#0000FF' },
] as const;
const unusedTimerSources = computed(() => document.value.timers.filter(timer => !timerDisplayCounts.value.has(timer.id)));
const transforms = ['rotation', 'scaleX', 'scaleY', 'skewX', 'skewY', 'opacity'] as const;
const geometryLabels = { x: 'X', y: 'Y', width: 'W', height: 'H', rotation: 'Rotation (°)', scaleX: 'Scale X / flip', scaleY: 'Scale Y / flip', skewX: 'Skew X (°)', skewY: 'Skew Y (°)', opacity: 'Opacity (0–1)' };
const selected = computed(() => findCardModule(document.value.modules, selectedId.value));
watch(() => selected.value?.runs.length, count => { styledRunIndex.value = Math.max(0, Math.min(styledRunIndex.value, (count ?? 1) - 1)); });
const selectedMedia = computed(() => document.value.assets.find(asset => asset.id === selected.value?.assetId));
const selectedTimer = computed(() => selected.value?.kind === 'timer' ? document.value.timers.find(timer => timer.id === selected.value!.timerId) : undefined);
const canvasWidth = ref(document.value.width); const canvasHeight = ref(document.value.height);
const canvasSizes = [
  { id: 'hd', label: 'HD · 1280 × 720', width: 1280, height: 720 },
  { id: 'full-hd', label: 'Full HD · 1920 × 1080', width: 1920, height: 1080 },
  { id: 'uhd', label: 'UHD · 3840 × 2160', width: 3840, height: 2160 },
  { id: 'portrait', label: 'Portrait · 1080 × 1920', width: 1080, height: 1920 },
  { id: 'square', label: 'Square · 1080 × 1080', width: 1080, height: 1080 },
];
watch(() => [document.value.width, document.value.height], () => { canvasWidth.value = document.value.width; canvasHeight.value = document.value.height; });
function resizeCanvas() { edit(card => { card.width = canvasWidth.value; card.height = canvasHeight.value; }); }
function setSelectedTimerMinutes(minutes: number) {
  const id = selectedTimer.value?.id;
  if (id) edit(card => { card.timers.find(timer => timer.id === id)!.durationSeconds = minutes * 60; });
}
function setSelectedTimerDurationPart(part: 'hours' | 'minutes' | 'seconds', value: number) {
  const timer = selectedTimer.value;
  if (!timer || !Number.isFinite(value)) return;
  const limit = part === 'hours' ? 9999 : 59;
  const next = Math.max(0, Math.min(limit, Math.round(value)));
  const hours = Math.floor(timer.durationSeconds / 3600);
  const minutes = Math.floor(timer.durationSeconds / 60) % 60;
  const seconds = Math.floor(timer.durationSeconds) % 60;
  const durationSeconds = (part === 'hours' ? next : hours) * 3600
    + (part === 'minutes' ? next : minutes) * 60
    + (part === 'seconds' ? next : seconds);
  edit(card => { card.timers.find(item => item.id === timer.id)!.durationSeconds = durationSeconds; });
}
function canvasPreset(id: string) { if (!id) return; const size = canvasSizes.find(size => size.id === id); if (!size) { error.value = 'Unknown canvas size'; return; } canvasWidth.value = size.width; canvasHeight.value = size.height; resizeCanvas(); }
function fitLayout() { attempt(() => { draft.fitToParent(selectedId.value); }); }
const selectionLocked = computed(() => !!selected.value && draft.isLocked(selectedId.value));
const ancestorLocked = computed(() => !!selected.value && draft.isLocked(selectedId.value, true));
const copiedTypography = shallowRef<CardTypography | null>(null);
function enableStyledText() { update(module => { module.runs = [{ text: module.text, typography: cloneCardData(module.typography) }]; }); }
async function addTextPart() {
  const id = selectedId.value; const index = selected.value?.runs.length ?? 0;
  update(module => { module.runs.push({ text: '', typography: cloneCardData(module.typography) }); });
  if (selected.value?.runs.length !== index + 1) return;
  styledRunIndex.value = index;
  await nextTick();
  if (!disposed && selectedId.value === id && styledRunIndex.value === index) {
    inspector.value?.querySelector<HTMLTextAreaElement>(`textarea[data-run-index="${index}"]`)?.focus();
  }
}
function editRuns(change: (runs: CardModule['runs']) => void) { update(module => { change(module.runs); module.text = module.runs.map(run => run.text).join(''); }); }
function copyTypography() { if (selected.value) copiedTypography.value = cloneCardData(selected.value.typography); }
function pasteTypography() { attempt(() => { if (copiedTypography.value) draft.applyStyle([selectedId.value], copiedTypography.value); }); }
function align(alignment: Parameters<CardDraft['align']>[1]) { attempt(() => { draft.align(selectedId.value, alignment); }); }
function nudge(x: number, y: number) { update(module => { module.x += x; module.y += y; }); }
function moveLayer(id: string, x: number, y: number) { attempt(() => { draft.update(id, module => { module.x = x; module.y = y; }); }); }
function resizeLayer(id: string, box: Pick<CardModule, 'x' | 'y' | 'width' | 'height'>) { attempt(() => { draft.update(id, module => { module.x = box.x; module.y = box.y; module.width = box.width; module.height = box.height; }); }); }
const layers = computed(() => { const entries: { module: CardModule; depth: number }[] = []; function visit(modules: CardModule[], depth: number) { for (const module of modules) { entries.push({ module, depth }); visit(module.children, depth + 1); } } visit(document.value.modules, 0); return entries; });
const timerDisplayCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const { module } of layers.value) if (module.kind === 'timer') counts.set(module.timerId, (counts.get(module.timerId) ?? 0) + 1);
  return counts;
});
function removeTimerSource(id: string) { attempt(() => {
  draft.removeTimerSource(id);
  message.value = 'Unused source setup removed from the draft. Undo restores it. Applied timers are unchanged; Pause or Reset a running source before Apply removes it.';
}); }
function independentTimer() { attempt(() => {
  draft.independentTimer(selectedId.value);
  message.value = 'Independent timer setup created in the draft. Apply creates it stopped; the original live source is unchanged.';
}); }
// Action menus must return to their placeholder so the same action can run twice.
function takeChoice(event: Event) { const select = event.target as HTMLSelectElement; const choice = select.value; select.value = ''; return choice; }
function addPartChoice(event: Event) {
  const choice = takeChoice(event);
  if (busy.value) return;
  if (choice === 'import') { if (connected.value) importCard(true); return; }
  if (choice.startsWith('preset:')) { if (connected.value) recall(choice.slice(7), true); return; }
  const timeTools: Record<string, { kind: 'timer' | 'clock'; options: { timerMode?: CardTimerDefinition['mode']; timerFormat?: CardModule['timerFormat']; clockFormat?: CardModule['clockFormat'] } }> = {
    timer: { kind: 'timer', options: { timerMode: 'countdown' } },
    stopwatch: { kind: 'timer', options: { timerMode: 'countup' } },
    target: { kind: 'timer', options: { timerMode: 'target' } },
    'timer-bar': { kind: 'timer', options: { timerMode: 'countdown', timerFormat: 'bar' } },
    'timer-ring': { kind: 'timer', options: { timerMode: 'countdown', timerFormat: 'ring' } },
    'clock-24': { kind: 'clock', options: { clockFormat: '24h' } },
    'clock-12': { kind: 'clock', options: { clockFormat: '12h' } },
    'clock-analog': { kind: 'clock', options: { clockFormat: 'analog' } },
  };
  const tool = timeTools[choice];
  if (tool) { add(tool.kind, tool.options); return; }
  if (['text', 'shape', 'group'].includes(choice)) add(choice as CardModuleKind);
}
const partPalette = [
  { label: 'Text', parts: [
    { id: 'text', label: 'Text', icon: 'title', title: 'A line or block of text' },
    { id: 'title-subtitle', label: 'Title + subtitle', icon: 'subtitles', title: 'A title with a smaller line under it' },
    { id: 'lower-third', label: 'Lower third', icon: 'call_to_action', title: 'Name and role on a bar along the bottom' },
    { id: 'badge', label: 'Badge', icon: 'label', title: 'A small rounded label, such as LIVE' },
  ] },
  { label: 'Time', parts: [
    { id: 'timer', label: 'Countdown', icon: 'timer', title: 'Counts down from a set time' },
    { id: 'stopwatch', label: 'Stopwatch', icon: 'timer_play', title: 'Counts up from zero' },
    { id: 'target', label: 'Count to time', icon: 'event', title: 'Counts down to a date and time' },
    { id: 'timer-bar', label: 'Progress bar', icon: 'linear_scale', title: 'A countdown shown as a bar' },
    { id: 'timer-ring', label: 'Progress ring', icon: 'progress_activity', title: 'A countdown shown as a ring' },
    { id: 'clock-24', label: 'Clock 24 h', icon: 'schedule', title: 'Time of day, 24 hour' },
    { id: 'clock-12', label: 'Clock 12 h', icon: 'nest_clock_farsight_digital', title: 'Time of day, 12 hour' },
    { id: 'clock-analog', label: 'Analog clock', icon: 'nest_clock_farsight_analog', title: 'A clock face with hands' },
  ] },
  { label: 'Shapes', parts: [
    { id: 'box', label: 'Box', icon: 'crop_square', title: 'A filled rectangle' },
    { id: 'rounded-box', label: 'Rounded box', icon: 'rounded_corner', title: 'A rectangle with rounded corners' },
    { id: 'circle', label: 'Circle', icon: 'circle', title: 'A filled circle' },
    { id: 'box-outline', label: 'Box outline', icon: 'check_box_outline_blank', title: 'A rectangle drawn as an outline' },
    { id: 'circle-outline', label: 'Circle outline', icon: 'radio_button_unchecked', title: 'A circle drawn as an outline' },
    { id: 'line-h', label: 'Line', icon: 'horizontal_rule', title: 'A horizontal line' },
    { id: 'line-v', label: 'Vertical line', icon: 'more_vert', title: 'A vertical line' },
  ] },
  { label: 'Media and layout', parts: [
    { id: 'media', label: 'Image / video', icon: 'image', title: 'Pick a picture or video file' },
    { id: 'group', label: 'Group', icon: 'folder', title: 'An empty group to hold other parts' },
  ] },
] as const;
const builtParts = new Set<string>(['box-outline', 'circle-outline', 'title-subtitle', 'lower-third', 'badge', 'box', 'rounded-box', 'circle', 'line-h', 'line-v']);
function addPalettePart(id: string) {
  if (busy.value) return;
  if (id === 'media') { if (connected.value) media(); return; }
  // The palette always adds a new part to the card itself, not into whatever
  // group happens to be selected (a new group is selected as soon as it is added).
  selectedId.value = '';
  if (!builtParts.has(id)) { addPartChoice({ target: { value: id } } as unknown as Event); return; }
  attempt(() => {
    let created = '';
    const parentId = selected.value?.kind === 'group' ? selectedId.value : '';
    draft.edit(card => {
      const part = buildCardPart(id as CardPartId, card);
      const parent = parentId ? findModule(card.modules, parentId) : undefined;
      // Inside a group, positions are relative to the group's box.
      if (parent) { part.x = Math.max(0, Math.round((parent.width - part.width) / 2)); part.y = Math.max(0, Math.round((parent.height - part.height) / 2)); }
      (parent?.children ?? card.modules).push(part);
      created = part.id;
    });
    selectedId.value = created;
  });
}
// Outline = the inside is fully see-through and only the border is drawn.
function shapeIsOutline(module: CardModule) { return /^#[0-9a-f]{6}00$/iu.test(module.fill); }
function setShapeStyle(style: 'solid' | 'outline') {
  update(module => {
    if (style === 'outline') {
      if (shapeIsOutline(module)) return;
      const colour = module.fill.slice(0, 7);
      if (module.borderWidth <= 0) { module.borderWidth = Math.max(4, Math.round(Math.min(module.width, module.height) / 40)); module.borderColor = colour; }
      module.fill = `${colour}00`;
    } else {
      if (!shapeIsOutline(module)) return;
      module.fill = module.borderWidth > 0 ? module.borderColor.slice(0, 7) : module.fill.slice(0, 7);
      module.borderWidth = 0;
    }
  });
}
function findModule(modules: CardModule[], id: string): CardModule | undefined {
  for (const module of modules) { if (module.id === id) return module; const found = findModule(module.children, id); if (found) return found; }
  return undefined;
}
let disposed = false;
onBeforeUnmount(() => { disposed = true; });
const value = (event: Event) => (event.target as HTMLInputElement).value;
const number = (event: Event) => Number(value(event)); const checked = (event: Event) => (event.target as HTMLInputElement).checked;
function localDateTime(epochMs: number) { const date = new Date(epochMs); return new Date(epochMs - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19); }
function refresh() { document.value = draft.document; draftRevision.value++; canUndo.value = draft.canUndo; canRedo.value = draft.canRedo; }
// Once the operator has worked on this draft, a late initial status must not
// replace it—even if their edits return it to the original empty signature.
function attempt(action: () => void) { error.value = ''; try { action(); initialized = true; refresh(); } catch (cause) { error.value = String(cause); } }
async function native(action: () => Promise<void>) { if (busy.value) return; busy.value = true; error.value = ''; try { await action(); } catch (cause) { error.value = String(cause); } finally { busy.value = false; } }
function edit(action: (card: CardDocument) => void) { attempt(() => { draft.edit(action); }); }
function update(action: (module: CardModule) => void, unlock = false) { attempt(() => { draft.update(selectedId.value, action, unlock); }); }
function add(kind: CardModuleKind, options: { timerMode?: CardTimerDefinition['mode']; timerFormat?: CardModule['timerFormat']; clockFormat?: CardModule['clockFormat'] } = {}) { attempt(() => { selectedId.value = draft.add(kind, selected.value?.kind === 'group' ? selectedId.value : undefined, options); }); }
function history(action: 'undo' | 'redo') { attempt(() => draft[action]()); }
function duplicate() { attempt(() => { selectedId.value = draft.duplicate(selectedId.value); }); }
function reorder(direction: -1 | 1) { attempt(() => { draft.reorder(selectedId.value, direction); }); }
function remove() { attempt(() => { draft.remove(selectedId.value); selectedId.value = ''; }); }
function replace(card: CardDocument, presetKey?: string, destination: CardAssignmentContext | null = null) {
  if (destination && !assignments.isCurrent(destination)) throw new Error('The destination changed. Reopen its assigned card before editing.');
  const replacement = new CardDraft(card);
  initialized = true; draft = replacement; retainedDraft.value = markRaw(draft);
  draftProject.value = currentProject.value;
  presetOrigin.value = presetKey ? { cardId: card.id, key: presetKey } : null;
  editDestination.value = destination;
  pending.value = null; pendingPresetKey.value = undefined; pendingDestination.value = null;
  selectedId.value = (card.modules.find(module => module.kind === 'timer' && module.visible && !module.locked) ?? card.modules.find(module => module.visible && !module.locked))?.id ?? '';
  message.value = ''; refresh();
}
let draftIntent = 0;
function destinationChanged() {
  draftIntent++;
  pending.value = null; pendingPresetKey.value = undefined; pendingDestination.value = null;
}
function stage(card: CardDocument, presetKey?: string, destination: CardAssignmentContext | null = editDestination.value) {
  draftIntent++;
  if (draft.dirty) { pending.value = card; pendingPresetKey.value = presetKey; pendingDestination.value = destination; }
  else replace(card, presetKey, destination);
}
function loadNew() { attempt(() => stage(createCardDocument())); }
function newCard(name: string) {
  if (name === 'blank') loadNew();
  else if (name.startsWith('pattern:')) attempt(() => stage(createVisualCard(name.slice(8))));
  else if (name) starter(name);
}
const selectedPatternConfig = computed(() => selected.value?.kind === 'pattern' ? createTestCardConfig(selected.value.pattern) : null);
function changePattern(config: TestCardConfig) {
  update(module => { module.pattern = cardPatternFromConfig(config); });
}
// Design = the card designer; Built-in cards = choose, preview and set up the built-in cards.
const screenMode = ref<'design' | 'builtin'>('design');
function editBuiltInAndDesign(config: TestCardConfig) { editBuiltIn(config); screenMode.value = 'design'; }
function editBuiltIn(config: TestCardConfig) {
  attempt(() => stage(createVisualCard(config)));
}
function starter(name: string) { if (name) attempt(() => stage(createCardStarter(name as CardStarterPreset))); }
function insertComposition(card: CardDocument) {
  let groupId = '';
  draft.edit(current => { const inserted = insertCardComposition(current, card); Object.assign(current, inserted.document); groupId = inserted.groupId; });
  selectedId.value = groupId; refresh();
  message.value = 'Inserted as a group at its original canvas size. Timer sources are independent; Apply adds them stopped. Existing output is unchanged.';
}
function saveSelection(exportOnly: boolean) { void native(async () => {
  const card = cardSelectionPreset(document.value, selectedId.value);
  if (exportOnly) { if (await window.cardStudio!.exportCard(card)) message.value = 'Selected layers exported with their referenced media and timer definitions.'; }
  else { await window.cardStudio!.savePreset(card); presets.value = await window.cardStudio!.listPresets(); message.value = 'Selection saved as a reusable preset. The full draft is still unchanged.'; }
}); }
function importCard(insert = false) { void native(async () => {
  const intent = ++draftIntent; const destination = editDestination.value;
  const card = await window.cardStudio!.importCard();
  if (disposed || !card || intent !== draftIntent || editDestination.value !== destination) return;
  if (insert) attempt(() => insertComposition(card)); else stage(card, undefined, destination);
}); }
function recall(key: string, insert = false) { if (key) void native(async () => {
  const intent = ++draftIntent; const destination = editDestination.value;
  const card = await window.cardStudio!.recallPreset(key);
  if (disposed || intent !== draftIntent || editDestination.value !== destination) return;
  if (insert) attempt(() => insertComposition(card)); else stage(card, key, destination);
}); }
function save(copy = false) { void native(async () => {
  const saved = document.value; const savingDraft = draft;
  const existingKey = copy ? undefined : currentPresetKey.value;
  // An unassociated draft may still share an applied card's runtime ID.
  // New library entries need a fresh file identity without resetting that runtime.
  const key = await window.cardStudio!.savePreset(existingKey === undefined ? { ...saved, id: crypto.randomUUID() } : saved, existingKey);
  // The retained draft may be edited from a reopened settings window while
  // this component awaits I/O. Never mark those unwritten edits as saved.
  savingDraft.markSaved(saved);
  draftRevision.value++;
  if (retainedDraft.value === savingDraft) presetOrigin.value = { cardId: saved.id, key };
  presets.value = await window.cardStudio!.listPresets();
  if (disposed) return;
  message.value = copy ? `Preset copy “${saved.name}” saved. The previous preset was kept. Live output was not changed.` : `Preset “${saved.name}” saved. Live output was not changed.`;
  if (draft === savingDraft && draft.dirty) message.value += ' Newer edits are still unsaved.';
}); }
function exportCard() { void native(async () => { if (await window.cardStudio!.exportCard(document.value)) message.value = 'Portable card exported.'; }); }
function apply() { void native(async () => {
  const design = document.value;
  const presetKey = currentPresetKey.value;
  const appliedDesign = resolveCardProjectColors(design, props.projectBands);
  const problems = cardRenderingProblems(design);
  if (problems.length) throw new Error(problems.join('\n'));
  const [report, imageErrors] = await Promise.all([prepareCardFonts(design, props.fontDocument), prepareCardImages(design, props.fontDocument)]);
  if (disposed) return;
  if (document.value !== design) throw new Error('Design changed while preparing the card. Apply again when ready.');
  warnings.value = report.warnings;
  // Preview diagnostics belong to CardScene. A failed action must remain
  // retryable without changing the draft or bypassing the next preflight.
  const failures = [...report.errors, ...imageErrors];
  if (failures.length) throw new Error(failures.join('\n'));
  await window.cardStudio!.apply(appliedDesign);
  appliedPresetOrigin.value = presetKey ? { cardId: design.id, key: presetKey } : null;
  message.value = outputSelected.value ? 'Applied design updated on the selected video output.' : 'Design applied. Choose Show applied card when ready.';
}); }
function selectOutput() { void native(async () => { await window.cardStudio!.selectOutput(true); }); }
async function clearOutput() {
  // Keep Return usable even while an earlier selection is awaiting shutdown.
  try { emit('returnToCue'); await useStandaloneCard().returnToCuePicture(); } catch (cause) { error.value = String(cause); }
}
function replaceSelectedMedia() { void native(async () => {
  const destination = draft; const id = selectedId.value; const previousAssetId = selected.value?.assetId;
  if (!selected.value || !['image', 'video'].includes(selected.value.kind)) throw new Error('Choose an image or video layer');
  const asset = await window.cardStudio!.importMedia();
  if (disposed || !asset) return;
  if (destination !== draft || selectedId.value !== id || findCardModule(document.value.modules, id)?.assetId !== previousAssetId) throw new Error('The target layer changed while selecting media. Select the layer and try again.');
  draft.replaceMedia(id, asset); refresh();
  message.value = 'Layer media replaced in the draft. Layout and other layers are unchanged; Apply when ready.';
}); }
function media() { void native(async () => { const destination = draft; const asset = await window.cardStudio!.importMedia(); if (disposed || !asset) return; if (destination !== draft) throw new Error('Draft changed while selecting media. Import into the new draft when ready.'); const module = createCardModule(asset.mime.startsWith('image/') ? 'image' : 'video'); module.assetId = asset.id; module.name = asset.name; edit(card => { card.assets.push(asset); card.modules.push(module); }); selectedId.value = module.id; }); }
watch(editRequest, request => {
  if (!request) return;
  // A card sent here for editing always shows in the designer.
  screenMode.value = 'design';
  try { initialized = true; stage(request.document, undefined, request.context); }
  catch (cause) { error.value = String(cause); }
  finally { if (editRequest.value?.token === request.token) editRequest.value = null; }
}, { immediate: true });
watch(active, card => { if (!initialized && card && !draft.dirty) { initialized = true; replace(card); } });
onMounted(() => { if (window.cardStudio) void native(async () => { presets.value = await window.cardStudio!.listPresets(); }); });
</script>
<style scoped>
.card-editor { display: flex; flex-direction: column; gap: var(--spacing-xs); width: 100%; min-width: 0; padding: var(--spacing-sm) var(--workspace-gutter); color: var(--color-text-primary); font-family: var(--font-sans); font-size: var(--type-metadata-size); container: cards-editor / size; overflow: hidden; }
.card-editor h3, .card-editor p { margin: var(--spacing-xs) 0; }
.design-workspace { flex: 1; display: flex; flex-direction: column; gap: var(--spacing-xs); min-width: 0; min-height: 0; position: relative; }
.design-workspace > :not(.workspace) { flex: none; }
.design-toolbar { grid-area: 1 / 1; }
.workspace { flex: 1; min-height: 0; overflow: hidden; container: cards-layout / size; }
.card-library, .builtin-settings { min-width: 0; padding: var(--spacing-xs); }
.folding-panel > summary, .advanced-tools > summary { display: flex; align-items: center; justify-content: flex-start; gap: 5px; cursor: pointer; list-style: none; }
.folding-panel > summary::-webkit-details-marker, .advanced-tools > summary::-webkit-details-marker { display: none; }
.folding-panel > summary::before, .advanced-tools > summary::before { content: 'chevron_right'; font-family: 'Material Symbols Rounded'; font-size: 16px; color: var(--color-text-secondary); transition: transform .12s ease; }
.folding-panel[open] > summary::before, .advanced-tools[open] > summary::before { transform: rotate(90deg); }
.folding-panel > summary span { margin-inline-start: auto; }
.builtin-settings > summary span { margin-inline-start: 0; }
.folding-panel:not([open]) { flex: none; height: auto; min-height: 0; overflow: hidden; }
.advanced-tools { grid-column: 1 / -1; padding: 4px var(--spacing-xs); border-top: 1px solid var(--color-border); }
.advanced-tools > summary { min-height: 28px; font-size: 12px; font-weight: 600; color: var(--color-text-secondary); }
.card-library { display: flex; flex-direction: column; flex: 0 1 28%; min-height: 100px; overflow: hidden; }
.card-library > summary, .parts-list > h4, .parts-list > .part-tools { flex: none; }
.builtin-settings { flex: 0 1 24%; min-height: 80px; overflow: auto; border-top: 1px solid var(--color-border); }
.parts-list { display: flex; flex-direction: column; min-height: 150px; overflow: hidden; flex: 1; padding: var(--spacing-xs); }
.parts-list > :not(.layer-items) { flex: none; }
.layer-items { flex: 1; min-height: 0; overflow: auto; }
.new-card { max-width: 130px; }
.card-output-state { grid-area: 3 / 1; }
.applied-timers { grid-area: 4 / 1; }
.notice, .design-workspace > [role=alert], .design-workspace > details { position: absolute; z-index: 5; inset: 100px 15% auto; max-height: 45%; overflow: auto; box-shadow: var(--panel-shadow); }
.effect-settings { display: contents; }
.tool-tile { min-width: 0; display: grid; align-content: start; gap: 4px; padding: 0 var(--spacing-xs); border-inline-end: 1px solid var(--color-border); }
.tool-tile:last-child { border-inline-end: 0; }
.inspector .tool-tile > h4 { margin: 0 0 3px; grid-column: 1 / -1; font-size: 12px; font-weight: 600; }
.inspector .typography-tools { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.typography-tools > label:has(select), .typography-tools > label:has(input[placeholder]), .typography-tools > section { grid-column: 1 / -1; }
.typography-tools input[type=color] { width: 100%; }
.inspector .tool-tile .toolbar { gap: 4px; }
.inspector .tool-tile .toolbar button { min-height: 26px; padding: 3px; font-size: 12px; }
.inspector .tool-tile .toolbar .fit-part { width: 100%; }
.position-settings .toolbar:first-child { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.position-settings .fit-part { grid-column: 1 / -1; }
.position-settings button[title] { text-transform: capitalize; }
.position-settings .toolbar + .toolbar { display: grid; grid-template-columns: auto repeat(4, minmax(0, 1fr)); align-items: center; margin-top: 4px; }
.position-settings .toolbar + .toolbar > span { font-size: 11px; white-space: nowrap; color: var(--color-text-secondary); }
.timer-sharing { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px; align-items: end; }
.inspector .timer-sharing label { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; column-gap: 4px; }
.timer-sharing button { font-size: 11px; padding-inline: 5px; }
.unused-sources { flex: 0 1 auto; min-height: 0; max-height: 100px; overflow: auto; padding: var(--spacing-xs); }
.unused-sources > div { display: flex; align-items: center; justify-content: space-between; gap: 4px; }
.unused-sources button { padding: 3px; min-height: 26px; }
.toolbar, .inspector-fields { display: flex; flex-wrap: wrap; gap: var(--spacing-sm); align-items: center; }
.applied-name, .workspace-help, small, .draft-state { color: var(--color-text-secondary); }
.design-toolbar { padding: var(--spacing-xs); gap: var(--spacing-xs); border-bottom: 1px solid var(--color-border); background: var(--color-surface); }
.card-name { flex: 1 1 140px; max-width: 220px; min-width: 110px; color: var(--color-text-secondary); font-size: 12px; font-weight: 500; }
.card-name input { font-size: 14px; font-weight: 550; color: var(--color-text-primary); }
.draft-state { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; white-space: nowrap; }
.draft-state::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--color-text-tertiary); }
.draft-state.is-dirty::before { background: var(--color-warning); }
.history-controls { display: flex; gap: var(--spacing-xs); padding-inline-start: var(--spacing-sm); border-inline-start: 1px solid var(--color-border); }
.card-name input { flex: 1; width: 100%; min-width: 80px; }
.design-toolbar .apply-design { margin-inline-start: auto; padding-inline: var(--spacing-sm); background: var(--color-accent); border-color: var(--color-accent); color: var(--color-text-on-accent); font-weight: 600; }
.design-toolbar .apply-design:hover:not(:disabled) { background: var(--color-accent-hover); border-color: var(--color-accent-hover); }
.card-library { border-bottom: 1px solid var(--color-border); }
summary { cursor: pointer; padding: 10px var(--spacing-md); font-weight: 550; color: var(--color-text-primary); }
summary::marker { color: var(--color-text-tertiary); }
summary:hover { background: var(--color-surface-hover); border-radius: var(--control-radius); }
details[open] > summary { margin-bottom: var(--spacing-xs); }
summary span { margin-inline-start: var(--spacing-sm); font-weight: 400; color: var(--color-text-secondary); }
.preset-tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: max-content; align-content: start; gap: 5px; flex: 1; min-height: 0; overflow: auto; padding: 4px; }
.preset-tiles .preset-tile { position: relative; display: flex; flex-direction: column; align-items: stretch; justify-content: start; min-width: 0; text-align: start; padding: 3px; font-size: 11px; gap: 4px; }
.preset-group-label { align-self: stretch; display: grid; place-items: center; padding: 0 4px; color: var(--color-text-secondary); font-size: 10px; font-weight: 600; letter-spacing: .04em; writing-mode: vertical-rl; transform: rotate(180deg); }
.preset-empty { align-self: center; max-width: 120px; padding: 8px; color: var(--color-text-tertiary); font-size: 11px; }
.preset-tiles .preset-tile > * { flex: none; }
.preset-tile__name { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; padding: 0 2px 2px; }
.preset-tile.is-editing { outline: 2px solid var(--color-focus-ring); outline-offset: -2px; }
.preset-tile.is-live { border-color: var(--color-danger); }
.preset-tile__live { position: absolute; top: 4px; right: 4px; background: var(--color-danger); color: #fff; border-radius: 3px; padding: 1px 4px; font-size: 10px; }
.preset-tiles .material-symbols-rounded { font-size: 17px; }
.workspace-help { font-size: 12px; line-height: 1.4; }
.preset-tiles button > span:last-child { overflow-wrap: anywhere; }
.layer-button { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px; min-height: 30px; }
.layer-kind { font-size: 10px; }
.part-tools select { min-width: 0; width: 100%; font-size: 12px; }
.inspector .styled-parts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: center; gap: 4px; }
.inspector .styled-parts > button:only-of-type { grid-column: 1 / -1; }
.inspector .styled-parts > button { padding-inline: 3px; font-size: 11px; }
.inspector .text-run-choice { flex-direction: row; align-items: center; gap: 6px; white-space: nowrap; }
.inspector .text-run-choice > select { flex: 1; width: 0; }
.inspector textarea[data-run-index] { min-height: 42px; height: 42px; }
.inspector .styled-parts > .inspector-fields { display: grid; grid-column: 1 / -1; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.inspector .styled-parts .plain-text { white-space: normal; }
.inspector .styled-parts .inspector-fields label { min-width: 0; }
.inspector .styled-parts .inspector-fields label:has(select) { grid-column: 1 / -1; }
.workspace { display: grid; grid-template-columns: 190px minmax(0, 1fr); grid-template-rows: minmax(255px, 1fr) minmax(0, min(308px, calc(100% - 260px))) auto auto; grid-template-areas: 'parts canvas' 'parts inspector' 'library library' 'builtin builtin'; gap: var(--spacing-xs); align-items: stretch; min-width: 0; }
.workspace > .card-library { grid-area: library; min-height: 0; max-height: 230px; border: 1px solid var(--color-border); border-radius: var(--control-radius); background: var(--color-surface); }
.workspace > .card-library .preset-tiles { grid-auto-flow: column; grid-auto-columns: 148px; grid-template-columns: none; grid-template-rows: 1fr; overflow-x: auto; overflow-y: hidden; overscroll-behavior-x: contain; scrollbar-width: thin; }
.workspace > .builtin-settings { grid-area: builtin; min-height: 0; max-height: 320px; border: 1px solid var(--color-border); border-radius: var(--control-radius); background: var(--color-surface); }
.background-fill { display: grid; grid-template-columns: minmax(76px, 1fr) auto; align-items: end; gap: 6px; }
.background-fill > label { display: grid; grid-template-columns: minmax(0, 1fr) 36px; align-items: center; gap: 4px; }
.background-fill > label input { width: 36px; }
.background-presets { display: flex; align-items: center; gap: 4px; }
.background-swatch { width: 22px; min-width: 22px; height: 26px; min-height: 26px; padding: 0; border: 1px solid var(--color-border-strong); }
.background-swatch.chosen { outline: 2px solid var(--color-focus-ring); outline-offset: 1px; }
.layers { grid-area: parts; min-width: 0; min-height: 0; overflow: hidden; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--control-radius); }
.layers h4 { display: flex; align-items: center; justify-content: space-between; margin: 0 0 4px; font-size: 12px; font-weight: 600; }
.layers h4 span { margin-inline-start: auto; color: var(--color-text-secondary); }
.part-tools, .layer-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--spacing-xs); padding-block: var(--spacing-xs); }
.part-tools button { text-transform: capitalize; background: var(--color-surface-raised); font-size: 12px; }
.part-tools button, .layer-actions button { min-width: 0; padding-inline: var(--spacing-xs); }
.layer-actions .layer-file-action { grid-column: span 2; font-size: 11px; }
.layer-button { display: flex; flex-direction: column; align-items: stretch; gap: 2px; width: 100%; text-align: start; margin-top: var(--spacing-xs); padding: 9px var(--spacing-sm); white-space: normal; background: transparent; border-color: transparent; box-shadow: none; }
.layer-name { overflow-wrap: anywhere; font-weight: 550; }
.layer-rename { display: flex; align-items: center; min-height: 42px; margin-top: var(--spacing-xs); padding-block: 5px; }
.layer-rename input { width: 100%; min-width: 0; padding: 4px 6px; }
.layer-kind { color: var(--color-text-secondary); font-size: var(--type-status-size); }
.layer-button.chosen, .layer-button.chosen:hover:not(:disabled) { border-color: color-mix(in srgb, var(--color-accent) 60%, var(--color-border)); background: var(--color-accent-bg); box-shadow: inset 3px 0 var(--color-accent); }
.layer-actions { margin-top: var(--spacing-sm); border-top: 1px solid var(--color-border); }
.preview { grid-area: canvas; display: flex; flex-direction: column; width: 100%; min-width: 0; min-height: 0; border: 1px solid var(--color-border); border-radius: var(--control-radius); overflow: hidden; background: var(--color-surface); }
.canvas-heading { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 5px; padding: 4px 6px; border-bottom: 1px solid var(--color-border); font-size: 12px; }
.canvas-heading label { gap: 4px; }
.canvas-heading :is(input, select, button) { padding: 3px 5px; min-height: 26px; font-size: 12px; }
.canvas-heading input { width: 66px; }
.canvas-heading > select { max-width: 160px; }
.timer-setup-row { display: flex; flex-wrap: wrap; align-items: end; gap: 6px; flex: none; border: 0; border-bottom: 1px solid var(--color-border); padding: 4px 6px; margin: 0; }
.timer-setup-row label { flex: 1; min-width: 90px; display: flex; flex-direction: column; align-items: stretch; gap: 3px; font-size: 11px; color: var(--color-text-secondary); }
.timer-setup-row :is(input, select) { width: 100%; min-width: 0; padding: 3px 5px; min-height: 26px; font-size: 12px; }
.timer-setup-row small { max-width: 95px; font-size: 11px; }
.timer-setup-inspector { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: end; gap: 4px var(--spacing-xs); }
.timer-setup-inspector small { max-width: none; align-self: center; }
.timer-setup-inspector > small { display: none; }
.timer-setup-inspector > label { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 4px; }
.timer-setup-inspector > label:has(> input[type=number]) { grid-template-columns: auto 64px; }
.timer-setup-inspector > label:first-child { grid-column: 1 / -1; }
.duration-editor { display: grid; gap: 4px; min-width: 0; color: var(--color-text-secondary); font-size: 11px; }
.duration-fields { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; }
.duration-fields label { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 4px; }
.duration-fields input { width: 100%; max-width: 100%; }
.duration-presets { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 3px; }
.duration-presets button { min-width: 0; min-height: 24px; padding: 2px; font-size: 11px; }
.duration-presets button.chosen { border-color: var(--color-accent); background: var(--color-accent-bg); color: var(--color-text-primary); }
.canvas-heading span { margin-inline-start: auto; color: var(--color-text-secondary); font-size: var(--type-status-size); white-space: nowrap; }
.preview > :deep(.card-scene) { flex: 1; height: auto; min-height: 100px; background-color: var(--color-background); background-image: radial-gradient(var(--color-border-strong) .6px, transparent .6px); background-size: 12px 12px; }
.preview :deep(.card-scene-design) { box-shadow: 0 4px 24px rgba(0, 0, 0, .22); }
.workspace > .inspector, .inspector-empty { grid-area: inspector; min-width: 0; margin: 0; padding: var(--spacing-xs); border: 1px solid var(--color-border); border-radius: var(--control-radius); background: var(--color-surface); }
.workspace > .inspector { display: flex; flex-direction: column; align-items: stretch; gap: var(--spacing-xs); min-height: 0; overflow: auto; }
.workspace:not(.has-selection) { grid-template-rows: minmax(140px, 1fr) auto auto auto; }
.workspace > .inspector > * { flex-shrink: 0; }
.workspace > .inspector > .property-grid { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, .8fr) minmax(0, .8fr) minmax(0, .65fr) minmax(0, 1.8fr); min-height: 0; align-items: start; align-content: start; gap: var(--spacing-xs); }
.inspector .content-tools > label { min-width: 0; }
.inspector .effect-settings .typography-tools { display: grid; grid-template-columns: repeat(auto-fit, minmax(72px, 1fr)); }
.inspector .effect-settings .typography-tools > h4 { grid-column: 1 / -1; align-self: center; margin: 0; }
.inspector .effect-settings .typography-tools > .toolbar { grid-column: 1 / -1; }
.inspector .effect-settings .typography-tools > label:has(select) { grid-column: auto; }
.inspector .effect-settings .typography-tools > .local-font { grid-column: 1 / -1; }
.inspector .effect-settings .typography-tools > label:has(input[type=color]) { grid-column: span 2; }
.inspector .position-settings .inspector-fields { gap: 4px; }
.inspector .tool-tile label { font-size: 11px; }
.inspector .tool-tile :is(input:not([type=checkbox]), select, button) { min-height: 26px; padding-block: 3px; }
.inspector .tool-tile :is(input, select, textarea) { font-size: 12px; }
.inspector .typography-tools .toolbar { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.inspector .typography-tools .toolbar button { width: 100%; }
.workspace > .inspector > .inspector-fields > * { min-width: 0; }
.inspector .position-settings .inspector-fields, .inspector .transform-tools .inspector-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; }
.inspector .inspector-fields :is(.text-field, .text-appearance, .selected-timer-setup, .toolbar, small, p) { grid-column: 1 / -1; }
.inspector .effect-settings section > label { margin-bottom: var(--spacing-xs); }
.inspector .motion-tools { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--spacing-xs); }
.inspector .effect-settings section > :is(h4, p, button), .inspector .effect-settings section > label:has(select) { grid-column: 1 / -1; }
.layers, .workspace > .inspector { scroll-padding-block: calc(var(--panel-header-height) + var(--spacing-sm)) var(--spacing-sm); }
.inspector-heading { display: flex; align-items: center; justify-content: space-between; gap: var(--spacing-sm); flex: none; padding: 0 var(--spacing-xs) var(--spacing-xs); background: var(--color-surface); border-bottom: 1px solid var(--color-border); }
.inspector .inspector-heading h4 { margin: 0; text-transform: capitalize; font-size: var(--type-panel-title-size); font-weight: 600; }
.inspector-heading > span { color: var(--color-text-tertiary); font-size: 11px; }
.inspector legend { font-size: var(--type-panel-title-size); font-weight: 600; padding: 0 var(--spacing-xs); text-transform: capitalize; }
.inspector .inspector-fields { display: flex; flex-direction: column; align-items: stretch; min-width: 0; margin: 0; border: 0; padding: 0; }
.inspector label { display: flex; flex-direction: column; align-items: stretch; gap: 4px; color: var(--color-text-secondary); font-size: 12px; }
.inspector label :is(input, select, textarea) { color: var(--color-text-primary); font-size: 13px; }
.inspector label:has(input[type=checkbox]) { flex-direction: row; align-items: center; }
.part-switches, .font-toggles { display: flex; gap: var(--spacing-md); }
.text-appearance { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: end; gap: var(--spacing-xs); }
.text-appearance .font-family { grid-column: 1 / -1; }
.text-appearance > label:has(> input[type=color]) { display: grid; grid-template-columns: minmax(0, 1fr) 40px; align-items: center; }
.text-appearance > label:has(> input[type=color]) input { width: 40px; }
.text-appearance .run-weight { grid-column: 1; }
.text-appearance .run-italic { grid-column: span 2; }
.text-appearance .run-italic { align-self: center; }
.text-appearance label:has(select):not(.font-family) { grid-column: auto; }
.text-appearance label:has(select):not(.font-family):nth-last-of-type(1) { grid-column: span 2; }
.text-appearance .font-toggles { grid-column: 1 / -1; align-items: center; justify-content: flex-start; gap: var(--spacing-md); }
.text-appearance .font-toggles label { white-space: nowrap; }
.text-appearance input[type=color] { width: 100%; }
.timer-color-settings { display: grid; gap: var(--spacing-sm); }
.timer-band-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--spacing-xs); }
.inspector .timer-band-grid label { display: grid; grid-template-columns: minmax(0, 1fr) 32px; gap: var(--spacing-xs); }
.timer-band-grid label > span { grid-column: 1 / -1; }
.timer-band-grid input[type=color] { width: 32px; }
.layers > .part-tools { grid-template-columns: minmax(0, 1fr); }
.inspector input:not([type=checkbox]):not([type=color]), .inspector select, .inspector textarea { width: 100%; min-width: 0; max-width: 100%; }
.inspector input[type=number] { padding-inline: 4px; }
.inspector .tool-tile label { min-width: 0; }
.inspector details { border-top: 1px solid var(--color-border); }
.inspector details > summary { padding: 4px; font-size: 12px; }
.inspector .part-identity.inspector-heading { padding-block: 3px; }
.inspector .part-identity input:not([type=checkbox]) { height: 26px; padding-block: 2px; }
.inspector textarea { resize: vertical; min-height: 54px; }
.inspector small, .inspector p { font-size: var(--type-status-size); line-height: 1.5; }
.inspector h4 { margin: var(--spacing-sm) 0; font-size: var(--type-panel-title-size); }
.inspector-empty h4 { margin: var(--spacing-sm) 0; font-size: var(--type-metadata-size); }
.inspector-empty p { color: var(--color-text-secondary); line-height: 1.5; }
label { display: flex; gap: var(--spacing-sm); align-items: center; }
input[type=number] { width: 90px; font-variant-numeric: tabular-nums; }
button, input, select, textarea { font: inherit; padding: 6px var(--spacing-sm); color: var(--color-text-primary); border: 1px solid var(--color-border); border-radius: var(--control-radius); background: var(--color-control); }
button { display: inline-flex; align-items: center; justify-content: center; gap: var(--spacing-xs); min-height: var(--panel-control-height); cursor: pointer; font-weight: 500; box-shadow: var(--control-shadow); }
button:hover:not(:disabled) { background: var(--color-surface-hover); border-color: var(--color-border-strong); }
button:disabled { cursor: default; opacity: .45; }
button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, summary:focus-visible { outline: 2px solid var(--color-focus-ring); outline-offset: 1px; }
input[type=checkbox] { accent-color: var(--color-accent); }
input[type=color] { min-height: 32px; padding: 2px; }
fieldset { border: 1px solid var(--color-border); padding: var(--spacing-sm); min-width: 0; }
.text-field { width: 100%; }
.notice { padding: var(--spacing-sm); border: 1px solid var(--color-warning); background: var(--color-surface); border-radius: var(--control-radius); }
[role=alert] { color: var(--color-text-primary); overflow-wrap: anywhere; padding: var(--spacing-sm) var(--spacing-md); border-inline-start: 3px solid var(--color-danger); background: color-mix(in srgb, var(--color-danger) 8%, var(--color-surface)); border-radius: var(--control-radius); }
.card-output-state { display: flex; align-items: center; flex-wrap: wrap; gap: var(--spacing-sm); padding: var(--spacing-xs) var(--spacing-sm); background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--control-radius); }
.output-summary { display: flex; flex-direction: row; align-items: center; gap: var(--spacing-md); flex: 1; min-width: 160px; overflow-wrap: anywhere; }
.card-output-state small { flex-basis: 100%; }
.inspector .effect-settings small, .styled-parts > p { font-size: 11px; line-height: 1.3; }
.layer-name { text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
.layer-button { padding-block: 5px; }
.layers { display: flex; flex-direction: column; }
.layer-button { flex: none; }
.layers .layer-actions { margin-top: auto; }
.layer-actions button { font-size: 12px; }
.inspector input[type=number] { width: 64px; min-width: 0; max-width: 64px; text-align: right; font-variant-numeric: tabular-nums; }
.inspector label:has(> input[type=number]) { display: grid; grid-template-columns: minmax(0, 1fr) 64px; align-items: center; gap: 4px; }
.workspace > .inspector > .property-grid > .timer-color-settings { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(140px, .35fr) minmax(0, 1fr); align-items: center; gap: var(--spacing-xs); padding: 4px var(--spacing-xs); border-top: 1px solid var(--color-border); }
.inspector .timer-band-grid label:has(> input[type=number]) { grid-template-columns: minmax(0, 1fr) 28px; gap: 3px; }
.inspector .timer-band-grid label > span { display: none; }
.inspector .timer-band-grid input[type=number] { width: 100%; max-width: 100%; }
.inspector .timer-band-grid input[type=color] { width: 28px; min-height: 26px; }
.inspector textarea { resize: none; }

.redo-symbol { transform: scaleX(-1); }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
@container cards-editor (max-width: 1180px) {
  .workspace { grid-template-columns: 165px minmax(0, 1fr); }
  .workspace > .inspector > .property-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .typography-tools { grid-column: span 2; }
  .tool-tile { border-inline-end: 0; }
  .canvas-heading > span { display: none; }
}
@container cards-editor (max-width: 780px) {
  .workspace { grid-template-columns: 140px minmax(0, 1fr); }
  .workspace > .inspector > .property-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .typography-tools { grid-column: span 2; }
}
@container cards-editor (max-width: 560px) {
  .workspace { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'canvas' 'inspector' 'parts' 'library' 'builtin'; grid-template-rows: minmax(160px, 1fr) auto auto auto auto; overflow: auto; }
  .layers { max-height: 320px; overflow: auto; }
  .workspace > .inspector { max-height: 300px; }
  .card-library { flex: none; height: 160px; }
  .parts-list { flex: none; overflow: visible; }
  .layer-items { flex: none; max-height: 180px; }
  .builtin-settings { flex: none; max-height: 220px; }
}
@container cards-editor (min-width: 1000px) {
  .workspace, .workspace:not(.has-selection) { grid-template-columns: 210px minmax(300px, 1fr) minmax(420px, 1.15fr); grid-template-rows: minmax(0, 1fr) 150px auto; grid-template-areas: 'parts canvas inspector' 'parts canvas library' 'builtin builtin builtin'; }
  .canvas-heading { flex-wrap: nowrap; gap: 4px; }
  .canvas-heading > select { max-width: 110px; }
  .canvas-heading input { width: 84px; font-size: 13px; font-weight: 600; appearance: textfield; }
  .canvas-heading input::-webkit-inner-spin-button, .canvas-heading input::-webkit-outer-spin-button { display: none; margin: 0; }
  .canvas-heading > label:last-of-type { font-size: 0; }
  .canvas-heading > label:last-of-type select { font-size: 12px; }
  .workspace > .inspector > .property-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .inspector .effect-settings { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--spacing-xs); }
}
@container cards-layout (max-height: 420px) {
  .card-library { flex: 0 1 22%; min-height: 65px; }
  .parts-list { min-height: 150px; }
  .builtin-settings { flex: 0 1 18%; min-height: 40px; }
  .layer-actions { padding-block: 3px; gap: 3px; }
  .layer-actions button { min-height: 26px; padding-block: 3px; }
}
@container cards-layout (max-height: 280px) {
  .layers { overflow: auto; }
  .parts-list { flex: none; height: 200px; }
}
.workspace { --panel-header-height: 34px; }
.inspector .part-identity { display: flex; align-items: center; gap: var(--spacing-sm); }
.inspector .part-identity > label { flex: 1; min-width: 0; }
.inspector .part-switches { gap: var(--spacing-sm); flex: none; }
.inspector label { gap: 4px; }
.layers .layer-button { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px; min-height: 30px; padding-block: 5px; }
.layers .layer-kind { font-size: 10px; }
.layers .layer-actions { grid-template-columns: repeat(4, minmax(0, 1fr)); flex: none; }
.layer-actions .material-symbols-rounded { font-size: 18px; line-height: 1; }
.inspector .effect-settings .inspector-fields > span { grid-column: 1 / -1; }
.inspector .position-settings .toolbar { gap: 4px; }
@container cards-editor (min-width: 760px) {
  .timer-color-settings > label { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; column-gap: var(--spacing-sm); }
}
@container cards-editor (max-height: 760px) {
  .workspace > .inspector { gap: 6px; }
  .workspace > .inspector > .inspector-fields { gap: 4px; }
  .inspector .text-appearance, .inspector .timer-color-settings { gap: 6px; }
  .inspector label { gap: 2px; }
  .inspector .timer-band-grid label { row-gap: 2px; }
}
/* ---- Cards page layout (2.8.16) -------------------------------------------
   Parts palette and parts list on the left, the canvas as large as possible
   in the middle, the selected part's settings in a full-height column on the
   right, and the card library across the bottom. Closed panels give their
   space back. */
.canvas-heading, .canvas-heading:is(*) { flex-wrap: wrap; row-gap: 4px; }
.canvas-heading > label:last-of-type { font-size: 12px; }
.canvas-heading > span { display: none; }
.layers { overflow-x: hidden; overflow-y: auto; }
.parts-list { min-height: 0; overflow: visible; flex: 1 0 auto; }
.layer-items { flex: none; min-height: 60px; overflow: visible; }
.cards-mode-switch { display: flex; gap: 2px; padding: 2px; align-self: flex-start; border: 1px solid var(--color-border); border-radius: var(--control-radius); background: var(--color-surface); }
.cards-mode-switch button { min-height: 28px; padding: 3px 14px; font-size: 12.5px; border: 0; box-shadow: none; background: transparent; }
.cards-mode-switch button.chosen { background: var(--color-accent-bg); color: var(--color-text-primary); font-weight: 600; }
.builtin-workspace { flex: 1; min-height: 0; display: flex; }
.shape-style-toggle { display: flex; gap: 3px; grid-column: 1 / -1; margin-bottom: 6px; }
.shape-style-toggle button { flex: 1; min-height: 28px; font-size: 12px; }
.shape-style-toggle button.chosen { border-color: var(--color-accent); background: var(--color-accent-bg); }
.part-palette { display: grid; gap: 6px; padding-block: 4px 6px; border-bottom: 1px solid var(--color-border); }
.part-palette__group h5 { margin: 2px 0 3px; font-size: 10px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--color-text-secondary); }
.part-palette__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3px; }
.part-palette__button { justify-content: flex-start; gap: 5px; min-height: 28px; padding: 3px 6px; font-size: 11.5px; text-align: start; background: var(--color-surface-raised, var(--color-control)); }
.part-palette__button > span:last-child { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.part-palette__button .material-symbols-rounded { flex: none; font-size: 16px; color: var(--color-text-secondary); }
.workspace > .card-library[open] { height: 168px; max-height: none; }
.workspace > .inspector { overflow-x: hidden; }
.workspace > .builtin-settings[open] { height: 300px; max-height: 300px; overflow-y: auto; }
.workspace > .card-library:not([open]), .workspace > .builtin-settings:not([open]) { height: auto; min-height: 0; max-height: none; }
/* Narrower windows: canvas on top, the part's settings under it, and the
   whole area scrolls instead of squeezing panels to nothing. */
.workspace, .workspace:not(.has-selection) { grid-template-rows: minmax(260px, 58cqh) auto auto auto; grid-template-areas: 'parts canvas' 'parts inspector' 'library library' 'builtin builtin'; overflow-y: auto; }
.workspace > .inspector { max-height: none; overflow: visible; }
@container cards-editor (max-width: 999px) { .part-palette__grid { grid-template-columns: minmax(0, 1fr); } .workspace { grid-template-columns: 170px minmax(0, 1fr); } }
@container cards-editor (min-width: 1000px) {
  .workspace, .workspace:not(.has-selection) { grid-template-columns: 250px minmax(0, 1fr) minmax(340px, 420px); grid-template-rows: minmax(0, 1fr) auto auto; grid-template-areas: 'parts canvas inspector' 'library library library' 'builtin builtin builtin'; }
  .workspace, .workspace:not(.has-selection) { overflow-y: hidden; }
  .workspace > .inspector { max-height: none; overflow-y: auto; }
  .canvas-heading { flex-wrap: wrap; gap: 4px 6px; }
  .canvas-heading > label:last-of-type { font-size: 12px; }
  .workspace > .inspector > .property-grid { grid-template-columns: minmax(0, 1fr); }
  .inspector .effect-settings { display: grid; grid-template-columns: minmax(0, 1fr); }
  .tool-tile { border-inline-end: 0; padding-block: 4px; border-bottom: 1px solid var(--color-border); }
  .timer-setup-inspector { grid-template-columns: minmax(0, 1fr); }
  .duration-fields label { grid-template-columns: auto minmax(44px, 1fr); }
}
@container cards-editor (max-width: 560px) {
  .workspace, .workspace:not(.has-selection) { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'canvas' 'inspector' 'parts' 'library' 'builtin'; grid-template-rows: minmax(160px, 1fr) auto auto auto auto; overflow: auto; }
}
</style>
