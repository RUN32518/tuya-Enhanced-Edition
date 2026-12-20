'use strict';

window.tuyaBatch = (() => {
  const importBatchSize = 256;

  function createTaskService({ store, mobx, Queue, uuid, status, logResults }) {
    const ipc = window.promiseIpc;
    return class TaskService {
      constructor() {
        this.queue = new Queue({ concurrency: 1 });
        this.rowsByPath = new Map();
        this.activeRows = new Set();
        this.reportedRows = new WeakSet();
        this.latestRuns = new WeakMap();
        this.jobs = new Map();
        this.updates = new Map();
        this.updateTimer = null;
        this.imports = 0;
        this.listVersion = 0;
        this.badgeCount = 0;
        this.folderImporting = mobx.observable.box(false);

        ipc.send('getCompressionConcurrency').then(count => {
          this.queue.concurrency = count;
        }).catch(error => console.error(error));
        ipc.on('addTasks', data => this.addTasks(data));
      }

      async addFolder() {
        if (this.folderImporting.get()) return;
        const version = this.listVersion;
        mobx.runInAction(() => this.folderImporting.set(true));
        try {
          const files = await ipc.send('chooseImageFolder');
          if (files && version === this.listVersion) {
            await this.addTasks(files);
          }
        } catch (error) {
          console.error(error);
        } finally {
          mobx.runInAction(() => this.folderImporting.set(false));
        }
      }

      async addTasks(data) {
        const files = Array.from(new Map(data.map(file => [file.input, file])).values());
        const version = this.listVersion;
        this.imports++;
        try {
          for (let offset = 0; offset < files.length && version === this.listVersion; offset += importBatchSize) {
            const batch = files.slice(offset, offset + importBatchSize);
            const sizes = await ipc.send('getFileSizes', batch.map(file => file.input));
            if (version !== this.listVersion) break;

            const ready = [];
            mobx.runInAction(() => {
              const newRows = [];
              batch.forEach((file, index) => {
                const size = sizes[index];
                let row = this.rowsByPath.get(file.input);
                if (!row) {
                  row = mobx.observable.object({
                    uuid: file.uuid || uuid(),
                    originalFilePath: file.input,
                    originalFileSize: 0,
                    compressedFilePath: null,
                    compressedFileSize: null,
                    status: status.Created,
                  });
                  this.rowsByPath.set(file.input, row);
                  newRows.push(row);
                }
                row.compressedFilePath = null;
                row.compressedFileSize = null;
                row.originalFileSize = size === null ? 0 : size;
                row.status = size === null ? status.Error : status.Created;
                row.outputSubdirectory = file.outputSubdirectory || '';
                const run = { row, outputSubdirectory: row.outputSubdirectory, batchSize: files.length };
                this.latestRuns.set(row, run);
                if (size === null) {
                  this.activeRows.delete(row);
                  return;
                }
                this.activeRows.add(row);
                ready.push(run);
              });
              store.tasks.data.push(...newRows);
            });
            this.reportProgress();
            for (const run of ready) this.schedule(run);
          }
        } finally {
          this.imports--;
          this.reportProgress();
        }
      }

      schedule(run) {
        const input = run.row.originalFilePath;
        const existing = this.jobs.get(input);
        if (existing) {
          existing.next = run;
          return;
        }
        const job = { next: run };
        this.jobs.set(input, job);
        this.enqueue(input, job);
      }

      enqueue(input, job) {
        this.queue.add(async () => {
          const run = job.next;
          job.next = null;
          try {
            await this.compress(input, run);
          } finally {
            if (job.next) this.enqueue(input, job);
            else this.jobs.delete(input);
          }
        }).catch(error => console.error(error));
      }

      async compress(input, run) {
        this.update(run, { status: status.Processing });
        const settings = store.settings;
        try {
          const result = await ipc.send('compress_task', {
            uuid: run.row.uuid,
            input,
            outputSubdirectory: run.outputSubdirectory,
            batchSize: Math.max(run.batchSize, this.queue.size + this.queue.pending),
            settings: {
              width: settings.width || undefined,
              height: settings.height || undefined,
              keepRatio: settings.keepRatio,
              ratioType: settings.ratioType,
              level: settings.compressKind === 'compressLevel' ? settings.expectLevel : undefined,
              maxFileSize: settings.compressKind === 'fileSize' ? settings.expectFileSize : undefined,
              outputDir: settings.outputDirKind === 'custom' ? settings.outputDir : undefined,
              outputFileType: settings.outputType,
              overwriteOriginal: settings.outputDirKind === 'override',
              outputSuffix: settings.outputDirKind === 'override' ? '' : settings.outputSuffix,
            },
          });
          if (result.error) {
            this.update(run, { status: result.error.message === 'output_file_larger' ? status.LargerOutput : status.Error });
          } else {
            this.update(run, {
              status: status.Done,
              compressedFilePath: result.outputFilePath,
              compressedFileSize: result.outputFileSize,
            });
          }
        } catch (error) {
          this.update(run, { status: status.Error });
          console.error(error);
        }
      }

      update(run, changes) {
        const { row } = run;
        if (this.rowsByPath.get(row.originalFilePath) !== row || this.latestRuns.get(row) !== run) return;
        this.updates.set(row, { run, changes });
        if (this.updateTimer === null) {
          this.updateTimer = setTimeout(() => this.flushUpdates(), 32);
        }
      }

      flushUpdates() {
        this.updateTimer = null;
        mobx.runInAction(() => {
          for (const [row, { run, changes }] of this.updates) {
            if (this.latestRuns.get(row) !== run) continue;
            Object.assign(row, changes);
            if (changes.status !== status.Processing) this.activeRows.delete(row);
          }
          this.updates.clear();
        });
        this.reportProgress();
      }

      reportProgress() {
        const count = this.activeRows.size;
        if (count !== this.badgeCount) {
          this.badgeCount = count;
          ipc.send('setDockTitle', count, count === 0 && this.imports === 0 && store.tasks.data.length > 0)
            .catch(error => console.error(error));
        }

        const rows = store.tasks.data;
        if (count || this.imports || !rows.some(row => !this.reportedRows.has(row))) return;
        logResults(rows.map(row => {
          this.reportedRows.add(row);
          return {
            uuid: row.uuid,
            status: row.status,
            originalFileSize: row.originalFileSize,
            compressedFileSize: row.compressedFileSize,
          };
        }));
      }

      clearTasks() {
        this.listVersion++;
        this.rowsByPath.clear();
        this.activeRows.clear();
        this.updates.clear();
        mobx.runInAction(() => { store.tasks.data = []; });
        this.reportProgress();
      }

      redoTask() {
        return this.addTasks(store.tasks.data.map(row => ({
          uuid: row.uuid,
          input: row.originalFilePath,
          outputSubdirectory: row.outputSubdirectory,
        })));
      }
    };
  }

  function createFolderButton({ React, observer, Button, FolderIcon }) {
    return observer(({ service }) => {
      const importing = service.folderImporting.get();
      return React.createElement(Button, {
        styling: { type: 'text' },
        style: { color: '#1363DB' },
        disabled: importing,
        onClick: () => service.addFolder(),
        customize: { Root: { extendChildrenBefore: React.createElement(FolderIcon, {
          className: 'mr-2', width: 18, height: 18,
        }) } },
      }, importing ? '正在导入…' : '添加文件夹');
    });
  }

  function createFileList({ React, observer, store }) {
    const { createElement: el, useLayoutEffect, useRef, useState } = React;
    const rowHeight = 44;
    const overscan = 7;

    const Row = observer(({ row, index, columns }) => el('tr', {
      className: 'UUI-Table-Row TuyaBatchRow',
      'aria-rowindex': index + 2,
      'data-stripe': index % 2 === 0,
    }, columns.map(column => el('td', {
      className: `UUI-Table-DataCell COLUMN_${column.key}`,
      key: column.key,
    }, column.onRowRender(row)))));

    function spacer(key, height, columns) {
      return height > 0 && el('tr', { key, 'aria-hidden': true }, el('td', {
        colSpan: columns.length,
        className: 'TuyaBatchSpacer',
        style: { height },
      }));
    }

    return observer(({ columns }) => {
      const scrollBox = useRef(null);
      const [viewport, setViewport] = useState({ top: 0, height: 600 });
      const rows = store.tasks.data;

      useLayoutEffect(() => {
        const box = scrollBox.current;
        const resize = new ResizeObserver(() => {
          const height = box.clientHeight;
          if (height) setViewport({ top: box.scrollTop, height });
        });
        resize.observe(box);
        return () => resize.disconnect();
      }, []);

      const maxTop = Math.max(0, rows.length * rowHeight - viewport.height + rowHeight);
      const top = Math.min(viewport.top, maxTop);
      const start = Math.max(0, Math.floor(top / rowHeight) - overscan);
      const end = Math.min(rows.length, Math.ceil((top + viewport.height) / rowHeight) + overscan);
      const visible = [];
      for (let index = start; index < end; index++) {
        const row = rows[index];
        visible.push(el(Row, { key: row.uuid, row, index, columns }));
      }

      return el('div', {
        className: 'FileList UUI-Table-Root TuyaBatchList',
        ref: scrollBox,
        tabIndex: 0,
        'aria-label': '图片压缩列表',
        onScroll: ({ currentTarget }) => setViewport({ top: currentTarget.scrollTop, height: currentTarget.clientHeight }),
      }, el('table', { className: 'UUI-Table-Table', 'aria-rowcount': rows.length + 1 },
        el('thead', null, el('tr', { className: 'UUI-Table-Row' }, columns.map(column => el('th', {
          className: `UUI-Table-HeadCell COLUMN_${column.key}`,
          key: column.key,
          scope: 'col',
        }, column.title)))),
        el('tbody', null, spacer('top', start * rowHeight, columns), visible,
          spacer('bottom', (rows.length - end) * rowHeight, columns))));
    });
  }

  return { createTaskService, createFolderButton, createFileList };
})();
