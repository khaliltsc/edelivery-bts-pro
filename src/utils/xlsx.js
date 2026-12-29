'use strict';
const zlib = require('node:zlib');
const { neutralizeFormula } = require('./csv');

// Pure Node.js CRC-32 table for ZIP archive creation
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(str) {
  return String(str)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&');
}

function colLetters(idx) {
  let s = '';
  let n = idx + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function colIndexFromRef(ref) {
  const letters = String(ref || '').match(/^[A-Z]+/i);
  if (!letters) return -1;
  let idx = 0;
  const up = letters[0].toUpperCase();
  for (let i = 0; i < up.length; i++) {
    idx = idx * 26 + (up.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function sanitizeSheetName(name, fallback) {
  const clean = String(name || fallback || 'Sheet')
    .replace(/[\\/?*[\]:]/g, '_')
    .trim()
    .slice(0, 31);
  return clean || 'Sheet';
}

function createZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
    const crc = crc32(dataBuf);
    const compressed = zlib.deflateRawSync(dataBuf);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8); // DEFLATE
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    localParts.push(local, nameBuf, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);

    centralParts.push(central, nameBuf);
    offset += local.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function readZip(buf, maxDecompressedBytes = 25 * 1024 * 1024) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('Invalid ZIP/XLSX archive.');
  }
  let eocdOffset = -1;
  const minOff = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOff; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) throw new Error('ZIP End-Of-Central-Directory record not found.');

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  if (totalEntries > 200) throw new Error('XLSX archive contains too many entries.');
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  const files = new Map();
  let ptr = cdOffset;
  let totalOut = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (ptr + 46 > buf.length || buf.readUInt32LE(ptr) !== 0x02014b50) {
      throw new Error('Corrupt ZIP central directory.');
    }
    const method = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const uncompSize = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localOffset = buf.readUInt32LE(ptr + 42);
    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    ptr += 46 + nameLen + extraLen + commentLen;

    // Zip-bomb guard
    if (uncompSize > maxDecompressedBytes || totalOut + uncompSize > maxDecompressedBytes) {
      throw new Error('XLSX expanded size exceeds safety limit.');
    }
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error('Corrupt ZIP local header.');
    }
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const rawSlice = buf.subarray(dataStart, dataStart + compSize);

    let content;
    if (method === 0) {
      content = Buffer.from(rawSlice);
    } else if (method === 8) {
      content = zlib.inflateRawSync(rawSlice, { maxOutputLength: maxDecompressedBytes - totalOut });
    } else {
      throw new Error(`Unsupported ZIP compression method: ${method}`);
    }
    totalOut += content.length;
    files.set(name, content);
  }
  return files;
}

function buildWorksheetXml(headers, rows) {
  const allRows = [headers, ...rows];
  let xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  xml += '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';

  for (let rIdx = 0; rIdx < allRows.length; rIdx++) {
    const rNum = rIdx + 1;
    const row = allRows[rIdx];
    xml += `<row r="${rNum}">`;
    for (let cIdx = 0; cIdx < row.length; cIdx++) {
      const ref = `${colLetters(cIdx)}${rNum}`;
      const val = row[cIdx];
      if (typeof val === 'number' && Number.isFinite(val)) {
        xml += `<c r="${ref}"><v>${val}</v></c>`;
      } else {
        const safe = escapeXml(neutralizeFormula(val));
        xml += `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${safe}</t></is></c>`;
      }
    }
    xml += '</row>';
  }

  xml += '</sheetData></worksheet>';
  return xml;
}

function buildXlsx(sheets) {
  if (!Array.isArray(sheets) || sheets.length === 0) {
    throw new Error('At least one worksheet is required.');
  }
  const normalized = sheets.map((s, idx) => ({
    name: sanitizeSheetName(s.name, `Sheet${idx + 1}`),
    headers: Array.isArray(s.headers) ? s.headers : [],
    rows: Array.isArray(s.rows) ? s.rows : []
  }));

  const entries = [];
  const overrides = normalized.map((_, idx) =>
    `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
  ).join('');

  entries.push({
    name: '[Content_Types].xml',
    data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      overrides +
      '</Types>'
  });

  entries.push({
    name: '_rels/.rels',
    data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>'
  });

  const sheetTags = normalized.map((s, idx) =>
    `<sheet name="${escapeXml(s.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
  ).join('');
  entries.push({
    name: 'xl/workbook.xml',
    data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `<sheets>${sheetTags}</sheets></workbook>`
  });

  const wbRels = normalized.map((_, idx) =>
    `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
  ).join('') +
    `<Relationship Id="rId${normalized.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`;
  entries.push({
    name: 'xl/_rels/workbook.xml.rels',
    data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRels}</Relationships>`
  });

  entries.push({
    name: 'xl/styles.xml',
    data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="1"><fill><patternFill patternType="none"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>' +
      '</styleSheet>'
  });

  normalized.forEach((s, idx) => {
    entries.push({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      data: buildWorksheetXml(s.headers, s.rows)
    });
  });

  return createZip(entries);
}

function parseSharedStrings(xmlText) {
  const strings = [];
  const siMatches = xmlText.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gi);
  for (const m of siMatches) {
    const tMatches = m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi);
    let combined = '';
    for (const tm of tMatches) combined += unescapeXml(tm[1]);
    strings.push(combined);
  }
  return strings;
}

function parseSheetXml(xmlText, sharedStrings) {
  const rows = [];
  const rowMatches = xmlText.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi);
  for (const rm of rowMatches) {
    const rowArr = [];
    const cellMatches = rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gi);
    let nextCol = 0;
    for (const cm of cellMatches) {
      const attrs = cm[1] || '';
      const body = cm[2] || '';
      const refMatch = attrs.match(/\br="([A-Z]+\d+)"/i);
      const colIdx = refMatch ? colIndexFromRef(refMatch[1]) : nextCol;
      nextCol = colIdx + 1;
      const typeMatch = attrs.match(/\bt="([^"]+)"/i);
      const type = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (type === 'inlineStr') {
        const tm = body.match(/<t\b[^>]*>([\s\S]*?)<\/t>/i);
        value = tm ? unescapeXml(tm[1]) : '';
      } else if (type === 's') {
        const vm = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
        const sIdx = vm ? Number.parseInt(vm[1], 10) : -1;
        value = sIdx >= 0 && sIdx < sharedStrings.length ? sharedStrings[sIdx] : '';
      } else if (type === 'str') {
        const vm = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
        value = vm ? unescapeXml(vm[1]) : '';
      } else {
        const vm = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
        value = vm ? unescapeXml(vm[1]) : '';
      }
      rowArr[colIdx] = value;
    }
    for (let k = 0; k < rowArr.length; k++) {
      if (rowArr[k] === undefined) rowArr[k] = '';
    }
    rows.push(rowArr);
  }
  return rows;
}

function readXlsx(buf) {
  const files = readZip(buf);
  const sharedBuf = files.get('xl/sharedStrings.xml');
  const sharedStrings = sharedBuf ? parseSharedStrings(sharedBuf.toString('utf8')) : [];

  const wbBuf = files.get('xl/workbook.xml');
  const relsBuf = files.get('xl/_rels/workbook.xml.rels');

  const sheetMeta = [];
  if (wbBuf && relsBuf) {
    const relMap = new Map();
    const relMatches = relsBuf.toString('utf8').matchAll(/<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"[^>]*\/?>/gi);
    for (const m of relMatches) {
      let target = m[2].replace(/^\/+/, '');
      if (!target.startsWith('xl/')) target = 'xl/' + target;
      relMap.set(m[1], target);
    }
    const sMatches = wbBuf.toString('utf8').matchAll(/<sheet\b[^>]*\bname="([^"]+)"[^>]*\br:id="([^"]+)"[^>]*\/?>/gi);
    for (const m of sMatches) {
      const target = relMap.get(m[2]);
      if (target && files.has(target)) {
        sheetMeta.push({ name: unescapeXml(m[1]), path: target });
      }
    }
  }

  if (sheetMeta.length === 0) {
    for (const key of files.keys()) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(key)) {
        sheetMeta.push({ name: key.split('/').pop().replace('.xml', ''), path: key });
      }
    }
  }

  return sheetMeta.map((meta) => ({
    name: meta.name,
    rows: parseSheetXml(files.get(meta.path).toString('utf8'), sharedStrings)
  }));
}

module.exports = { buildXlsx, readXlsx };
