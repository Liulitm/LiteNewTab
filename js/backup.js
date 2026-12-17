// 配置备份：把设置、网站、Dock、引擎连同壁纸图片一起打成一个 zip。
// 一个 zip 就是完整的一份配置，换机器时导入这一个文件即可，不用分两次操作。
//
// 不引入任何第三方库：zip 用「store」模式（不压缩）自己拼，图片本来就是压缩过的，
// 再压一遍也省不了多少。结构是最简 zip：本地文件头 + 数据 + 中央目录 + EOCD，
// 只用到 STORE(0)、UTF-8 文件名(bit 11) 和 CRC32。

import { store, flushNow, replaceAll } from './store.js';
import { idbGetAll, idbPut, idbClear } from './db.js';
import { exportNotes, importNotes } from './notes.js';

// ---------- CRC32 ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------- 写入 zip ----------
function dosTime(d) {
  return ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff;
}
function dosDate(d) {
  return (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;
}

function makeZip(files) {
  // files: [{ name, data(Uint8Array) }]
  const enc = new TextEncoder();
  const now = new Date();
  const time = dosTime(now);
  const date = dosDate(now);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const f of files) {
    const name = enc.encode(f.name);
    const data = f.data;
    const crc = crc32(data);
    const size = data.length;

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); // 本地文件头签名
    lv.setUint16(4, 20, true);         // 解压所需版本
    lv.setUint16(6, 0x0800, true);     // 标志：UTF-8 文件名
    lv.setUint16(8, 0, true);          // 压缩方法：STORE
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);         // 额外字段长度
    local.set(name, 30);
    localParts.push(local, data);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); // 中央目录签名
    cv.setUint16(4, 20, true);         // 制作版本
    cv.setUint16(6, 20, true);         // 解压所需版本
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);    // 本地头偏移
    central.set(name, 46);
    centralParts.push(central);

    offset += local.length + size;
  }

  const centralSize = centralParts.reduce((n, p) => n + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
  let p = 0;
  for (const part of localParts) { out.set(part, p); p += part.length; }
  for (const part of centralParts) { out.set(part, p); p += part.length; }
  out.set(eocd, p);
  return out;
}

// ---------- 读取 zip ----------
function findEOCD(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const min = Math.max(0, bytes.length - 22 - 0xffff);
  for (let i = bytes.length - 22; i >= min; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) return i;
  }
  return -1;
}

function readZip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEOCD(bytes);
  if (eocd < 0) throw new Error('不是合法的 zip 文件');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true); // 中央目录起点
  const dec = new TextDecoder();
  const files = [];

  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('zip 目录损坏');
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));

    if (dv.getUint32(localOff, true) !== 0x04034b50) throw new Error('zip 文件头损坏');
    const lNameLen = dv.getUint16(localOff + 26, true);
    const lExtraLen = dv.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;

    if (method === 0) {
      files.push({ name, data: bytes.subarray(dataStart, dataStart + compSize) });
    } else if (method === 8) {
      // 备份自己生成的是 STORE，但用户若用压缩工具重新打包可能变成 DEFLATE。
      // 用浏览器自带的 DecompressionStream 解开。
      files.push({ name, data: null, deflate: bytes.subarray(dataStart, dataStart + compSize) });
    } else {
      throw new Error('不支持的 zip 压缩方式：' + method);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }

  return files;
}

async function inflateIfNeeded(files) {
  const out = [];
  for (const f of files) {
    if (!f.deflate) {
      out.push({ name: f.name, data: f.data });
      continue;
    }
    if (typeof DecompressionStream === 'undefined') throw new Error('浏览器不支持解压，请用本扩展导出的原始备份');
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([f.deflate]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    out.push({ name: f.name, data: new Uint8Array(buf) });
  }
  return out;
}

// ---------- 导出 ----------
export async function exportBackup() {
  await flushNow();
  const st = store.state;
  const payload = {
    app: 'lite-newtab',
    version: 4,
    exportedAt: new Date().toISOString(),
    settings: st.settings,
    engines: st.engines,
    sites: st.sites,
    dock: st.dock,
  };
  const enc = new TextEncoder();
  const files = [{ name: 'config.json', data: enc.encode(JSON.stringify(payload, null, 2)) }];

  // 便签单独存一个文件：旧版本的备份里没有它，导入时保留现有便签
  const notes = exportNotes();
  files.push({ name: 'notes.json', data: enc.encode(JSON.stringify(notes, null, 2)) });

  // 壁纸：渐变存值，图片存原始字节，文件名用壁纸 id
  const walls = (await idbGetAll('wallpapers')) || [];
  const manifest = [];
  for (const w of walls) {
    if (w.type === 'image') {
      const blob = w.blob;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const name = 'wallpapers/' + w.id + '.img';
      files.push({ name, data: bytes });
      manifest.push({ id: w.id, type: 'image', name: w.name, addedAt: w.addedAt, file: name, mime: blob.type || 'image/png' });
    } else {
      manifest.push({ id: w.id, type: 'gradient', name: w.name, addedAt: w.addedAt, value: w.value });
    }
  }
  files.push({ name: 'wallpapers.json', data: enc.encode(JSON.stringify(manifest, null, 2)) });

  const zip = makeZip(files);
  const blob = new Blob([zip], { type: 'application/zip' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `lite-newtab-备份-${new Date().toISOString().slice(0, 10)}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- 导入 ----------
export async function importBackup(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const rawFiles = readZip(bytes);
  const files = await inflateIfNeeded(rawFiles);
  const byName = new Map(files.map((f) => [f.name, f]));

  const configFile = byName.get('config.json');
  if (!configFile) throw new Error('备份里缺 config.json');
  const dec = new TextDecoder();
  const parsed = JSON.parse(dec.decode(configFile.data));
  if (parsed.app !== 'lite-newtab') throw new Error('不是 lite-newtab 的备份文件');

  // 便签也先解析出来，格式坏了就在动任何数据之前报错
  const notesFile = byName.get('notes.json');
  const notes = notesFile ? JSON.parse(dec.decode(notesFile.data)) : null;
  if (notes !== null && !Array.isArray(notes)) throw new Error('备份里的便签格式不对');

  // 先恢复壁纸到 IndexedDB，再恢复配置
  const wallFile = byName.get('wallpapers.json');
  if (wallFile) {
    const manifest = JSON.parse(dec.decode(wallFile.data));
    await idbClear('wallpapers');
    for (const w of manifest) {
      if (w.type === 'image' && w.file && byName.has(w.file)) {
        const blob = new Blob([byName.get(w.file).data], { type: w.mime || 'image/png' });
        await idbPut('wallpapers', { id: w.id, type: 'image', name: w.name, addedAt: w.addedAt, blob });
      } else if (w.type === 'gradient') {
        await idbPut('wallpapers', { id: w.id, type: 'gradient', name: w.name, addedAt: w.addedAt, value: w.value });
      }
    }
  }

  await replaceAll(parsed);
  // 旧备份没有 notes.json，就不动当前便签
  if (notes) await importNotes(notes);
  return parsed;
}
