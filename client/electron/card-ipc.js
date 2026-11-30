// Native file dialogs and main-owned timers for modular Video Cards. Import and
// recall return drafts only: neither changes output nor starts a timer.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { CardRuntime } = require('./card-runtime.mjs');
const { AssignedCardPlayback } = require('./assigned-card-playback.mjs');
const { parseCardDocument, serializeCardDocument, MAX_CARD_FILE_BYTES } = require('./card-document.mjs');

async function readBounded(file, maximum) {
  const handle = await fs.open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > maximum) throw new Error('Card or media file is too large');
    // Bound the actual read too, in case the file grows after stat().
    const parts = []; let total = 0;
    for await (const part of handle.createReadStream({ autoClose: false })) {
      total += part.length;
      if (total > maximum) throw new Error('Card or media file is too large');
      parts.push(part);
    }
    return Buffer.concat(parts, total);
  } finally { await handle.close(); }
}
async function writeAtomic(file, text) {
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, text, { flag: 'wx', mode: 0o600 });
    await fs.rename(temporary, file);
  } finally { await fs.rm(temporary, { force: true }); }
}
function mediaType(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(bytes.subarray(0, 6).toString())) return 'image/gif';
  if (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (bytes.subarray(0, 4).equals(Buffer.from([26,69,223,163]))) return 'video/webm';
  if (bytes.subarray(4, 8).toString() === 'ftyp') return 'video/mp4';
  throw new Error('Choose PNG, JPEG, WebP, GIF, MP4 or WebM media');
}

function registerCardIpc({ ipcMain, dialog, app, getControlWindow, getWindows, requireTrustedIpc, beforeSelectOutput = async () => {} }) {
  const runtime = new CardRuntime();
  const assignedPlayback = new AssignedCardPlayback();
  const handlers = [];
  let interval = null;
  let outputSelected = false; let outputRevision = 0; let disposed = false;
  const status = () => ({ document: runtime.getDocument(), snapshot: runtime.snapshot(), outputSelected });
  function clearOutput() {
    outputRevision++; outputSelected = false;
    broadcast('cards:changed', status());
  }
  async function stopPlayback() {
    outputRevision++;
    outputSelected = false;
    runtime.clear();
    synchronize();
    await beforeSelectOutput(false);
    broadcast('cards:changed', status());
    return status();
  }
  const presetDirectory = () => path.join(app.getPath('userData'), 'video-card-presets');
  const presetPath = key => {
    if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid preset key');
    return path.join(presetDirectory(), `${key}.dwcard`);
  };
  const broadcast = (channel, value) => {
    for (const window of getWindows()) {
      if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send(channel, value);
    }
  };
  const synchronize = () => {
    const snapshot = runtime.snapshot();
    broadcast('cards:timers', snapshot);
    broadcast('cards:assigned-timers', assignedPlayback.status());
    const assignedRunning = [...assignedPlayback.runtimes.values()].some(value => value.runtime.running);
    if ((runtime.running || assignedRunning) && !interval) {
      interval = setInterval(synchronize, 100);
      interval.unref();
    } else if (!runtime.running && !assignedRunning && interval) {
      clearInterval(interval); interval = null;
    }
    return snapshot;
  };
  function handle(name, callback, readOnly = false) {
    const channel = `cards:${name}`;
    ipcMain.handle(channel, async (event, ...args) => {
      requireTrustedIpc(event);
      const control = getControlWindow();
      if (!readOnly && (!control || control.isDestroyed() || event.sender !== control.webContents)) {
        throw new Error('Edit Video Cards from the control window');
      }
      return callback(...args);
    });
    handlers.push(channel);
  }
  handle('status', status, true);
  handle('assigned-status', () => assignedPlayback.status(), true);
  handle('assigned-timer', (expected, id, action, seconds) => {
    assignedPlayback.operate(expected, id, action, seconds);
    synchronize();
    return assignedPlayback.status();
  });
  handle('assigned-sync', (session, scopes, enabled) => {
    if ((session !== null && typeof session !== 'string') || !Array.isArray(scopes) || typeof enabled !== 'boolean') throw new Error('Invalid assigned-card state');
    const incoming = new Map();
    for (const scope of scopes) {
      if (!scope || typeof scope.key !== 'string' || (scope.key !== 'playlist' && !scope.key.startsWith('group:')) || typeof scope.playing !== 'boolean') throw new Error('Invalid assigned-card scope');
      incoming.set(scope.key, { card: scope.card, playing: scope.playing });
    }
    assignedPlayback.sync(session, incoming, enabled);
    synchronize();
  });
  handle('stop-playback', stopPlayback);
  async function selectOutput(selected) {
    if (typeof selected !== 'boolean') throw new Error('Output selection must be true or false');
    if (!selected) {
      // Cancel pending custom selection before waiting for built-in AV Sync shutdown.
      // Return must clear either card type without trusting renderer status.
      clearOutput();
      await beforeSelectOutput(false);
      return status();
    }
    if (!runtime.getDocument()) throw new Error('Apply a card before selecting it for output');
    const revision = ++outputRevision;
    await beforeSelectOutput(true);
    // A later hide/legacy-card selection wins over a slow diagnostic shutdown.
    if (!disposed && revision === outputRevision) { outputSelected = true; broadcast('cards:changed', status()); }
    else if (!disposed) await beforeSelectOutput(false);
    return status();
  }
  handle('select-output', selectOutput);
  handle('play-cue', async (document, origin, startTimers = true) => {
    runtime.apply(document, origin);
    broadcast('cards:changed', { document: runtime.getDocument(), snapshot: synchronize(), outputSelected });
    try {
      await selectOutput(true);
      if (startTimers) {
        const revision = outputRevision;
        for (const timer of runtime.snapshot().timers) {
          if (disposed || revision !== outputRevision || !outputSelected) break;
          // A new cue replays an ended countdown/target but does not reset a
          // running or paused timer when the same cue event is duplicated.
          if (!timer.running && timer.mode !== 'countup' && timer.valueMs <= 0) runtime.operate(timer.id, 'reset');
          runtime.operate(timer.id, 'start');
        }
      }
      synchronize();
      return status();
    } catch (error) {
      await stopPlayback();
      throw error;
    }
  });
  handle('apply', (document, origin) => {
    runtime.apply(document, origin);
    // Design is sent only on Apply, never on the 10 Hz timer channel.
    const result = { document: runtime.getDocument(), snapshot: synchronize(), outputSelected };
    broadcast('cards:changed', result);
    return result;
  });
  handle('timer', (id, action, seconds, expectedCardId, expectedTimerRunId) => {
    const snapshot = runtime.snapshot();
    const timer = snapshot.timers.find(source => source.id === id);
    if (typeof expectedCardId !== 'string' || expectedCardId !== snapshot.cardId ||
        typeof expectedTimerRunId !== 'string' || expectedTimerRunId !== timer?.runId) {
      throw new Error('Applied timer changed. Timer command was not sent.');
    }
    runtime.operate(id, action, seconds);
    return synchronize();
  });
  handle('import', async purpose => {
    if (purpose !== undefined && purpose !== 'draft' && purpose !== 'playlist') throw new Error('Invalid card import destination');
    const result = await dialog.showOpenDialog(getControlWindow(), {
      title: purpose === 'playlist' ? 'Add Card to Playlist' : 'Import Video Card into draft', properties: ['openFile'], filters: [{ name: 'Video Card', extensions: ['dwcard'] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const document = parseCardDocument((await readBounded(result.filePaths[0], MAX_CARD_FILE_BYTES)).toString('utf8'));
    // A recalled/imported composition is a new stopped instance on Apply, even
    // when it originated from the currently active card.
    document.id = crypto.randomUUID();
    return document;
  });
  handle('export', async document => {
    const text = serializeCardDocument(document);
    const result = await dialog.showSaveDialog(getControlWindow(), {
      title: 'Export portable Video Card', defaultPath: 'Video Card.dwcard', filters: [{ name: 'Video Card', extensions: ['dwcard'] }],
    });
    if (result.canceled || !result.filePath) return false;
    await writeAtomic(result.filePath, text);
    return true;
  });
  handle('save-preset', async (document, existingKey) => {
    const text = serializeCardDocument(document);
    const key = existingKey === undefined ? crypto.createHash('sha256').update(document.id).digest('hex') : existingKey;
    const file = presetPath(key);
    // Updating is explicit and targets an existing, readable preset. Keep its
    // library key independent from the fresh runtime identity used on recall.
    if (existingKey !== undefined) parseCardDocument((await readBounded(file, MAX_CARD_FILE_BYTES)).toString('utf8'));
    await fs.mkdir(presetDirectory(), { recursive: true });
    await writeAtomic(file, text);
    return key;
  });
  handle('list-presets', async () => {
    let entries;
    try { entries = await fs.readdir(presetDirectory(), { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    const presets = [];
    for (const entry of entries) {
      if (!entry.isFile() || !/^[a-f0-9]{64}\.dwcard$/.test(entry.name)) continue;
      const key = entry.name.slice(0, -7);
      try {
        const document = parseCardDocument((await readBounded(presetPath(key), MAX_CARD_FILE_BYTES)).toString('utf8'));
        presets.push({ key, name: document.name, error: null });
      } catch (error) { presets.push({ key, name: entry.name, error: error.message }); }
    }
    return presets.sort((a, b) => a.name.localeCompare(b.name));
  });
  handle('recall-preset', async key => {
    const document = parseCardDocument((await readBounded(presetPath(key), MAX_CARD_FILE_BYTES)).toString('utf8'));
    document.id = crypto.randomUUID();
    return document;
  });
  handle('import-media', async () => {
    const result = await dialog.showOpenDialog(getControlWindow(), { title: 'Add card media', properties: ['openFile'],
      filters: [{ name: 'Images and silent backgrounds', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    const file = result.filePaths[0];
    const bytes = await readBounded(file, 50 * 1024 * 1024);
    return { id: crypto.randomUUID(), name: path.basename(file).slice(0, 200), mime: mediaType(bytes), data: bytes.toString('base64') };
  });
  function dispose() {
    disposed = true; outputRevision++;
    assignedPlayback.clear();
    if (interval) clearInterval(interval);
    interval = null;
    for (const channel of handlers) ipcMain.removeHandler(channel);
    app.removeListener('will-quit', dispose);
  }
  app.once('will-quit', dispose);
  return { dispose, clearOutput };
}
module.exports = { registerCardIpc };
