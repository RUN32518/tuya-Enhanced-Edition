'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { compressPng, save } = require('../src/image-output');

function fixture(colorType) {
  const input = Buffer.alloc(100);
  input[25] = colorType;
  const calls = [];
  const settings = { outputFileType: 'original', codecThreads: 2 };
  const encode = (data, strength, threads, deflate) => {
    assert.strictEqual(data, input);
    calls.push([strength, threads, deflate]);
    return deflate ? Buffer.alloc(80) : data;
  };
  return { calls, settings, run: level => compressPng(input, level, settings, encode) };
}

test('default indexed PNG bypasses re-quantization', async () => {
  const f = fixture(3);
  assert.equal((await f.run(3)).length, 80);
  assert.deepEqual(f.calls, [[1, 2, true]]);
});

test('retry unchanged quantized output losslessly, preserve explicit strength', async () => {
  for (const [type, level] of [[2, 3], [3, 6]]) {
    const f = fixture(type);
    await f.run(level);
    assert.deepEqual(f.calls, [[level, 2, false], [1, 2, true]]);
  }
});

test('keep size search and lower levels separate from quantization fallback', async () => {
  const f = fixture(3);
  await f.run(2);
  f.settings.maxFileSize = 100;
  await f.run(3);
  assert.deepEqual(f.calls, [[2, 2, false], [3, 2, false]]);
});

test('skip PNG encoding before JPEG and WebP conversion', async () => {
  const f = fixture(3);
  for (const type of ['jpg', 'webp']) {
    f.settings.outputFileType = type;
    assert.equal((await f.run(3)).length, 100);
  }
  assert.deepEqual(f.calls, []);
});

test('original format overwrites only the selected path, separate output uses detected extension', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuya-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = path.join(dir, '1.jpg');
  const sibling = path.join(dir, '1.png');
  fs.writeFileSync(input, 'old');
  fs.writeFileSync(sibling, 'keep');
  const settings = { overwriteOriginal: true, outputFileType: 'original', outputDir: dir, outputSuffix: '' };
  assert.equal(save(input, settings, '1', 'png', Buffer.from('new')), input);
  assert.equal(fs.readFileSync(input, 'utf8'), 'new');
  assert.equal(fs.readFileSync(sibling, 'utf8'), 'keep');
  assert.throws(() => save(input, settings, '1', 'png', null));
  assert.equal(fs.readFileSync(input, 'utf8'), 'new');
  assert.equal(fs.readdirSync(dir).length, 2);
  settings.overwriteOriginal = false;
  settings.outputSuffix = '-tuya';
  assert.equal(save(input, settings, '1', 'png', Buffer.from('new')), path.join(dir, '1-tuya.png'));
});
