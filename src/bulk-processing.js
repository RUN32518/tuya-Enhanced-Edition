'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');

const MiB = 1024 * 1024;
const logicalCpus = Math.max(1, os.cpus().length);
const workerLimit = Math.max(1, Math.min(logicalCpus - 2, Math.floor(os.totalmem() / (768 * MiB)), 24));
const statConcurrency = Math.min(32, Math.max(4, logicalCpus));
const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.gif', '.svg']);

async function getFileSizes(paths) {
  const sizes = new Array(paths.length);
  let next = 0;

  async function statFiles() {
    while (next < paths.length) {
      const index = next++;
      try {
        const stat = await fs.promises.stat(paths[index]);
        sizes[index] = stat.isFile() ? stat.size : null;
      } catch (error) {
        sizes[index] = null;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(statConcurrency, paths.length) }, statFiles));
  return sizes;
}

const pathKey = process.platform === 'win32' ? value => value.toLowerCase() : value => value;

async function scanImageFolders(selectedPaths) {
  // Scan ancestors first so a folder selected along with its parent is walked once.
  const roots = Array.from(new Map(selectedPaths.map(folder => {
    const root = path.resolve(folder);
    return [pathKey(root), root];
  })).values()).sort((left, right) => left.length - right.length);
  const visited = new Set();
  const unreadable = new Set();
  const outputNames = new Set();
  const files = [];

  for (const root of roots) {
    if (visited.has(pathKey(root))) continue;
    let outputSubdirectory = '';
    if (roots.length > 1) {
      const name = path.basename(root) || '图片';
      outputSubdirectory = name;
      for (let suffix = 2; outputNames.has(pathKey(outputSubdirectory)); suffix++) {
        outputSubdirectory = name + ' (' + suffix + ')';
      }
      outputNames.add(pathKey(outputSubdirectory));
    }

    const directories = [{ directory: root, outputSubdirectory }];
    while (directories.length) {
      const current = directories.pop();
      const key = pathKey(current.directory);
      if (visited.has(key)) continue;
      let entries;
      try {
        entries = await fs.promises.readdir(current.directory, { withFileTypes: true });
      } catch {
        unreadable.add(key);
        continue;
      }
      visited.add(key);
      unreadable.delete(key);

      for (const entry of entries) {
        const input = path.join(current.directory, entry.name);
        if (entry.isDirectory()) {
          directories.push({ directory: input, outputSubdirectory: path.join(current.outputSubdirectory, entry.name) });
        } else if (entry.isFile() && imageExtensions.has(path.extname(entry.name).toLowerCase())) {
          files.push({ input, outputSubdirectory: current.outputSubdirectory });
        }
      }
    }
  }

  return { files, skippedDirectories: unreadable.size };
}

class CompressionPool {
  constructor() {
    this.slots = new Set();
    this.queue = [];
    this.running = 0;
  }

  submit(job) {
    const settings = { ...job.settings };
    const relativeOutput = job.outputSubdirectory || (job.folderRoot && path.relative(job.folderRoot, path.dirname(job.input)));
    const subdirectory = relativeOutput ? path.normalize(relativeOutput) : '';
    if (settings.outputDir && subdirectory && subdirectory !== '.' && subdirectory !== '..' &&
      !subdirectory.startsWith('..' + path.sep) && !path.isAbsolute(subdirectory)) {
      settings.outputDir = path.join(settings.outputDir, subdirectory);
      settings.createOutputDir = true;
    }
    settings.outputDir = settings.outputDir || path.dirname(job.input);
    // A PNG encoder gets extra threads for a small batch. For large batches,
    // parallelize across files and avoid starting a full CPU pool per image.
    const batchSize = Math.max(job.batchSize || 1, this.running + 1);
    settings.codecThreads = Math.max(1, Math.floor(workerLimit / batchSize));

    return new Promise(resolve => {
      this.queue.push({ job: { uuid: job.uuid, input: job.input, settings }, resolve });
      this.drain();
    });
  }

  drain() {
    if (!this.queue.length) return;
    const freeSlots = Math.floor((os.freemem() - 1024 * MiB) / (384 * MiB));
    const limit = Math.max(1, Math.min(workerLimit, this.running + freeSlots));
    while (this.queue.length && this.running < limit) {
      const entry = this.queue.shift();
      let slot = Array.from(this.slots).find(candidate => !candidate.entry);
      try {
        slot = slot || this.createSlot();
        clearTimeout(slot.idleTimer);
        slot.entry = entry;
        this.running++;
        slot.worker.ref();
        slot.worker.postMessage(entry.job);
      } catch (error) {
        if (slot && slot.entry) {
          this.remove(slot, error);
          return;
        }
        entry.resolve({ uuid: entry.job.uuid, error: { message: error.message } });
      }
    }
  }

  createSlot() {
    const worker = new Worker(path.join(__dirname, 'worker.js'), {
      // Keep OpenMP encoders within the parallelism budget of the worker pool.
      env: { ...process.env, OMP_NUM_THREADS: '1' },
    });
    const slot = { worker, entry: null, idleTimer: null };
    this.slots.add(slot);

    worker.on('message', result => {
      if (!slot.entry) return;
      const { resolve } = slot.entry;
      slot.entry = null;
      this.running--;
      slot.worker.unref();
      slot.idleTimer = setTimeout(() => this.remove(slot), 30_000).unref();
      resolve(result);
      this.drain();
    });
    worker.once('error', error => this.remove(slot, error));
    worker.once('exit', code => this.remove(slot, new Error(`Compression worker exited (${code})`)));
    return slot;
  }

  remove(slot, error) {
    if (!this.slots.delete(slot)) return;
    clearTimeout(slot.idleTimer);
    if (slot.entry) {
      const { job, resolve } = slot.entry;
      slot.entry = null;
      this.running--;
      resolve({ uuid: job.uuid, error: { message: error.message } });
    }
    slot.worker.terminate().catch(() => {});
    this.drain();
  }
}

function registerBatchHandlers(ipc, { app, BrowserWindow, dialog }) {
  const pool = new CompressionPool();
  ipc.on('getFileSizes', getFileSizes);
  ipc.on('getCompressionConcurrency', () => workerLimit);
  ipc.on('chooseImageFolder', async event => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    const parent = owner ? [owner] : [];
    const selection = await dialog.showOpenDialog(...parent, {
      title: '选择要导入的文件夹（可多选）',
      buttonLabel: '导入图片',
      properties: ['openDirectory', 'multiSelections'],
    });
    if (selection.canceled || !selection.filePaths.length) return null;

    const result = await scanImageFolders(selection.filePaths);
    const skipped = result.skippedDirectories;
    if (!result.files.length) {
      await dialog.showMessageBox(...parent, {
        type: skipped ? 'warning' : 'info',
        message: '没有找到可导入的图片',
        detail: '支持 JPG、PNG、GIF 和 SVG。' + (skipped ? `有 ${skipped} 个文件夹无法读取。` : ''),
      });
      return null;
    }
    if (skipped) {
      dialog.showMessageBox(...parent, {
        type: 'warning',
        message: `已跳过 ${skipped} 个无法读取的文件夹`,
        detail: `其余 ${result.files.length} 张图片将正常导入。`,
      }).catch(error => console.error(error));
    }
    return result.files;
  });
  ipc.on('compress_task', job => pool.submit(job));
  ipc.on('setDockTitle', (count, bounce) => {
    app.setBadgeCount(count);
    if (bounce && app.dock) app.dock.bounce();
  });
}

module.exports = registerBatchHandlers;
