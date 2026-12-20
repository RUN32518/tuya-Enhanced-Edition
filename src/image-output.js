'use strict';

const fs = require('fs');
const path = require('path');
const { randomBytes } = require('crypto');

// Called only for PNG buffers, after format detection and optional resizing.
async function compressPng(buffer, level, settings, encode) {
  const run = (strength, deflate = false) => encode(buffer, strength, settings.codecThreads, deflate);
  // JPG and WebP have their own encoders. Don't quantize the palette first.
  if (settings.outputFileType === 'jpg' || settings.outputFileType === 'webp') return buffer;
  if (level <= 2 || settings.maxFileSize) return run(level);

  // IHDR color type 3 already has a palette. At the default level, preserve
  // the indices and colors and spend the effort on the IDAT stream instead.
  const indexed = buffer.length >= 33 && buffer[25] === 3;
  if (indexed && level === 3) return run(1, true);

  const result = await run(level);
  return result.length < buffer.length ? result : run(1, true);
}

function save(input, settings, basename, format, data) {
  const inPlace = settings.overwriteOriginal && settings.outputFileType === 'original';
  const output = inPlace ? input : path.join(settings.outputDir, basename + settings.outputSuffix + '.' + format);
  if (settings.createOutputDir) fs.mkdirSync(settings.outputDir, { recursive: true });

  // Write alongside the destination so a failed write cannot truncate the source.
  const temp = path.join(path.dirname(output), '.tuya-' + randomBytes(12).toString('hex') + '.tmp');
  const fd = fs.openSync(temp, 'wx');
  try {
    try {
      fs.writeFileSync(fd, data);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, output);
  } catch (error) {
    try { fs.unlinkSync(temp); } catch {}
    throw error;
  }
  return output;
}

module.exports = { compressPng, save };
