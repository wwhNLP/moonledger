// Read only the XLSX parts needed for a statement. No network calls or workbook code.
(function (root) {
  'use strict';
  const features = root.MoonFeatures || require('./features-core.js');
  const MB = 1024 * 1024;
  const damaged = '表格内容损坏或结构不完整，请重新导出 XLSX。';
  const tooLarge = '表格解压后过大，请缩小导出时间范围。';
  const encrypted = '请先解压并解锁文件，再导入未加密的 XLSX。';
  const utf8 = new TextDecoder('utf-8', {fatal: true});

  function decode(bytes) {
    try { return utf8.decode(bytes); }
    catch { throw Error(damaged); }
  }

  // ZIP uses a CRC-32 checksum. DecompressionStream('deflate-raw') does not check it.
  const crcTable = Uint32Array.from({length: 256}, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
    return n;
  });

  async function inflate(bytes, size) {
    let decoder;
    try { decoder = new DecompressionStream('deflate-raw'); }
    catch { throw Error('当前浏览器无法解压 XLSX。请升级浏览器或使用 CSV。'); }
    const reader = new Blob([bytes]).stream().pipeThrough(decoder).getReader();
    const output = new Uint8Array(size);
    let offset = 0;
    for (;;) {
      let chunk;
      try { chunk = await reader.read(); }
      catch { throw Error(damaged); }
      if (chunk.done) break;
      offset += chunk.value.length;
      if (offset > size) {
        await reader.cancel().catch(() => {});
        throw Error(tooLarge);
      }
      output.set(chunk.value, offset - chunk.value.length);
    }
    if (offset !== size) throw Error(damaged);
    return output;
  }

  // Only ordinary, single-disk ZIPs with stored or deflated records are supported.
  // Validate all ranges before reading and cap actual as well as declared output.
  function openZip(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = p => view.getUint16(p, true);
    const u32 = p => view.getUint32(p, true);
    if (bytes.length >= 4 && u32(0) === 0xe011cfd0) throw Error(encrypted);
    let end = bytes.length - 22;
    const min = Math.max(0, end - 65535);
    while (end >= min && !(u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length)) end--;
    if (end < min) throw Error('无法读取 XLSX。请确认已解压，并使用原始对账文件。');
    const count = u16(end + 10), directory = u32(end + 16);
    if (u32(end + 4) || u16(end + 8) !== count || directory + u32(end + 12) !== end) throw Error(damaged);
    if (count > 2000) throw Error(tooLarge);
    const files = new Map();
    let cursor = directory, total = 0;
    for (let i = 0; i < count; i++) {
      if (cursor + 46 > end || u32(cursor) !== 0x02014b50) throw Error(damaged);
      const flags = u16(cursor + 8), method = u16(cursor + 10), crc = u32(cursor + 16);
      const packed = u32(cursor + 20), size = u32(cursor + 24), nameLength = u16(cursor + 28);
      const local = u32(cursor + 42);
      total += size;
      if (total > 50 * MB) throw Error(tooLarge);
      if (flags & 1) throw Error(encrypted);
      if (local + 30 > directory || u32(local) !== 0x04034b50 || u16(local + 6) !== flags ||
          u16(local + 8) !== method || u16(local + 26) !== nameLength) throw Error(damaged);
      // Bit 3 allows sizes and checksum to follow the data instead of preceding it.
      if (!(flags & 8) && (u32(local + 14) !== crc || u32(local + 18) !== packed ||
          u32(local + 22) !== size)) throw Error(damaged);
      const start = local + 30 + nameLength + u16(local + 28);
      const next = cursor + 46 + nameLength + u16(cursor + 30) + u16(cursor + 32);
      if (start + packed > directory || next > end) throw Error(damaged);
      const name = decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
      if (name !== decode(bytes.subarray(local + 30, local + 30 + nameLength)) || files.has(name)) throw Error(damaged);
      files.set(name, {start, packed, size, method, crc});
      cursor = next;
    }
    if (cursor !== end) throw Error(damaged);
    return async function readPart(name, optional = false) {
      const item = files.get(name);
      if (!item && optional) return null;
      if (!item) throw Error(damaged);
      files.delete(name); // Never expand the same part twice through duplicate references.
      const {start, packed, size, method, crc} = item;
      if (method !== 0 && method !== 8) throw Error('不支持此 XLSX 压缩格式，请另存为 CSV。');
      const data = bytes.subarray(start, start + packed);
      const plain = method === 8 ? await inflate(data, size) : data;
      if (plain.length !== size) throw Error(damaged);
      let check = -1;
      for (const byte of plain) check = (check >>> 8) ^ crcTable[(check ^ byte) & 255];
      if ((~check >>> 0) !== crc) throw Error(damaged);
      return decode(plain);
    };
  }

  function parseXml(text, tag) {
    if (text === null) return null;
    if (text.length > 2 * MB) throw Error(tooLarge);
    if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text)) throw Error('不支持包含外部定义的表格。');
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror') || doc.documentElement?.localName !== tag) throw Error(damaged);
    return doc.documentElement;
  }

  function* children(el, name) {
    if (el) for (const node of el.children) if (node.localName === name) yield node;
  }
  const first = (el, name) => children(el, name).next().value;
  function singleton(el, name) {
    const matches = children(el, name);
    const item = matches.next().value;
    if (!matches.next().done) throw Error(damaged);
    return item;
  }

  // Only materialize a bounded set of rows (or shared strings) at a time.
  // Preserve root and sheetData namespace declarations on every fragment.
  async function visitXml(text, tag, visit) {
    if (text === null) return;
    const chunkSize = 256 * 1024;
    if (text.length <= chunkSize) {
      visit(parseXml(text, tag));
      return;
    }
    const worksheet = tag === 'worksheet';
    // Comments and CDATA may contain apparent row boundaries. Do not split them.
    if (/<!|<\?(?!xml\s)/i.test(text)) throw Error('大型表格包含不支持的 XML 标记，请另存为 CSV。');
    const root = /^\s*(?:<\?xml\s[^<>]*>\s*)?<((?:[\w.-]+:)?(?:worksheet|sst))(?:\s[^<>]*)?>/.exec(text);
    const section = worksheet ? /<((?:[\w.-]+:)?sheetData)(?:\s[^<>]*)?\/?>/.exec(text) : root;
    if (!root || !section) throw Error(damaged);
    if (section[0].endsWith('/>')) {
      visit(parseXml(text, tag));
      return;
    }
    if (worksheet && /<(?:[\w.-]+:)?sheetData(?=[\s/>])/.test(text.slice(section.index + section[0].length))) throw Error(damaged);
    let from = section.index + section[0].length;
    const end = text.lastIndexOf('</' + section[1]);
    if (end < from || from + text.length - end > 2 * MB) throw Error(damaged);
    const metadata = parseXml(text.slice(0, from) + text.slice(end), tag);
    if (worksheet && !first(metadata, 'sheetData')) throw Error(damaged);
    const head = root[0] + (worksheet ? section[0] : '');
    if (head.length > 32768) throw Error(tooLarge);
    const tail = (worksheet ? '</' + section[1] + '>' : '') + '</' + root[1] + '>';
    const boundary = worksheet
      ? /<\/(?:[\w.-]+:)?row\s*>|<(?:[\w.-]+:)?row(?:\s[^<>]*?)?\/>/g
      : /<\/(?:[\w.-]+:)?si\s*>|<(?:[\w.-]+:)?si(?:\s[^<>]*?)?\/>/g;
    boundary.lastIndex = from;
    while (boundary.exec(text) && boundary.lastIndex <= end) {
      const to = boundary.lastIndex;
      if (to - from < chunkSize && to < end) continue;
      visit(parseXml(head + text.slice(from, to) + tail, tag));
      from = to;
      if (from < end) await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (from < end) visit(parseXml(head + text.slice(from, end) + tail, tag));
  }

  function dateStyles(styles) {
    const formats = new Map();
    for (const fmt of children(first(styles, 'numFmts'), 'numFmt')) {
      const code = fmt.getAttribute('formatCode') || '';
      const visible = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, token =>
        /^\[(?:h{1,2}|m{1,2}|s{1,2})\]$/i.test(token) ? 'h' : '');
      formats.set(Number(fmt.getAttribute('numFmtId')), visible);
    }
    const dates = new Map();
    let index = 0;
    for (const style of children(first(styles, 'cellXfs'), 'xf')) {
      const id = Number(style.getAttribute('numFmtId'));
      const code = formats.get(id) || '';
      if (id === 22 || (/[yd]/i.test(code) && /[hs]/i.test(code))) dates.set(index, 'datetime');
      else if ((id >= 18 && id <= 21) || id === 32 || id === 33 || id === 55 || id === 56 ||
               (id >= 45 && id <= 47) || /[hs]/i.test(code)) dates.set(index, 'time');
      else if ((id >= 14 && id <= 17) || (id >= 27 && id <= 31) ||
          (id >= 34 && id <= 36) || (id >= 50 && id <= 58) || /[yd]/i.test(code)) dates.set(index, 'date');
      index++;
    }
    return dates;
  }

  function excelDate(text, date1904) {
    const n = Number(text), day = Math.floor(n);
    // Excel reserves serial 60 in the 1900 system for the nonexistent 1900-02-29.
    if (!/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text) ||
        day > (date1904 ? 2957003 : 2958465) || (!date1904 && day === 60)) {
      throw Error('表格日期无效，请核对日期格式。');
    }
    const start = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, day < 60 ? 31 : 30);
    const ms = Math.round((n - day) * 86400000);
    const whole = Math.round(ms / 1000) * 1000;
    // Remove floating point noise around a second but keep subsecond refunds distinct.
    const time = Math.abs(ms - whole) <= 1 ? Math.min(86399000, whole) : ms;
    return new Date(start + day * 86400000 + time).toISOString().replace('T', ' ').replace(/0*Z$/, '').replace(/\.$/, '');
  }

  // Decode SpreadsheetML escapes once, so _x005F_x000D_ remains literal _x000D_.
  const decodeText = value => value.replace(/_x([\da-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

  // Read the text runs, excluding phonetic annotations and formatting.
  function stringValue(element) {
    const text = first(element, 't');
    if (text) return decodeText(text.textContent);
    return Array.from(children(element, 'r'), run => decodeText(first(run, 't')?.textContent || '')).join('');
  }

  function cellValue(cell, context, isAmount) {
    if (first(cell, 'f')) throw Error('表格包含公式，请将公式粘贴为值，或直接使用支付平台导出的账单。');
    const type = cell.getAttribute('t') ?? 'n';
    const raw = singleton(cell, 'v')?.textContent || '';
    if (type === 'inlineStr') return stringValue(singleton(cell, 'is'));
    if (type === 's') {
      if (!/^\d+$/.test(raw) || Number(raw) >= context.shared.length) throw Error('表格共享文本索引无效。');
      return context.shared[Number(raw)];
    }
    if (type === 'e' || type === 'b') throw Error('表格包含错误值或布尔值，请使用原始对账文件。');
    if (!['n', 'str', 'd'].includes(type)) throw Error(damaged);
    if (type === 'n' && raw) {
      const format = context.dates.get(Number(cell.getAttribute('s')));
      if (format === 'time') return '仅时间';
      if (format) {
        const timestamp = excelDate(raw, context.date1904);
        return format === 'date' && Number.isInteger(Number(raw)) ? timestamp.slice(0, 10) : timestamp;
      }
      // Some writers serialize 8.03 as 8.029999999999999. Only shorten
      // numeric amounts when the two-decimal spelling is the exact same double.
      if (isAmount && /^(?:0|[1-9]\d*)(?:\.\d{3,}|(?:\.\d+)?[Ee][+-]?\d+)$/.test(raw)) {
        const amount = Number(raw);
        const fixed = amount.toFixed(2);
        if (amount > 0 && amount <= 999999999.99 && Number(fixed) === amount) return fixed;
      }
    }
    return raw; // Keep amounts and long transaction IDs as strings.
  }

  function readRows(sheet, context, rows) {
    const data = singleton(sheet, 'sheetData');
    if (!data) throw Error(damaged);
    for (const row of children(data, 'row')) {
      const line = Number(row.getAttribute('r') || rows.length + 1);
      if (!Number.isSafeInteger(line) || line <= rows.length) throw Error(damaged);
      context.rowCount += line - rows.length;
      if (context.rowCount > 50050) throw Error('一次最多读取 50,000 笔账单，请缩小导出时间范围。');
      while (rows.length < line - 1) rows.push([]);
      const values = [];
      for (const cell of children(row, 'c')) {
        let column = values.length + 1;
        const ref = cell.getAttribute('r');
        if (ref) {
          const match = /^([A-Z]{1,3})(\d+)$/.exec(ref);
          if (!match || Number(match[2]) !== line) throw Error(damaged);
          column = 0;
          for (const letter of match[1]) column = column * 26 + letter.charCodeAt(0) - 64;
        }
        if (column <= values.length) throw Error(damaged);
        if (column > 80) throw Error('工作表超过 80 列，请使用原始对账文件。');
        const value = cellValue(cell, context, context.amountColumn === column);
        // Keep the exact digits for display and tell the importer which IDs may
        // have been rounded by a spreadsheet before it wrote the XML.
        if ((cell.getAttribute('t') ?? 'n') === 'n' && /^\d{16,}$/.test(value)) {
          if (!values.numericIdColumns) Object.defineProperty(values,'numericIdColumns',{value:new Set()});
          values.numericIdColumns.add(column - 1);
        }
        if (value.length > 4000) throw Error('单元格文本过长，请使用原始对账文件。');
        context.characters += value.length;
        if (context.characters > 50 * MB) throw Error(tooLarge);
        while (values.length < column - 1) values.push('');
        values.push(value);
      }
      // Ignore introductory lines and summary tables that also mention 金额.
      if (!context.amountColumn && values.some(v => v.includes('额'))) {
        context.amountColumn = features.amountColumn(values);
      }
      rows.push(values);
    }
  }

  async function read(file) {
    if ((file.size ?? file.byteLength) > 10 * MB) throw Error('文件过大，请使用 10 MB 以内的 XLSX。');
    const bytes = file instanceof Uint8Array ? file : new Uint8Array(file.arrayBuffer ? await file.arrayBuffer() : file);
    const part = openZip(bytes);
    const workbook = parseXml(await part('xl/workbook.xml'), 'workbook');
    const sheets = Array.from(children(first(workbook, 'sheets'), 'sheet'));
    if (sheets.length > 10) throw Error('工作表超过 10 个，请另存交易工作表后分次导入。');
    const links = parseXml(await part('xl/_rels/workbook.xml.rels'), 'Relationships');
    const targets = new Map();
    let stringTable;
    for (const rel of children(links, 'Relationship')) {
      if (rel.getAttribute('TargetMode') === 'External') continue;
      const id = rel.getAttribute('Id');
      if (!id || targets.has(id)) throw Error(damaged);
      const target = rel.getAttribute('Target');
      targets.set(id, target);
      if (rel.getAttribute('Type')?.endsWith('/sharedStrings')) {
        if (stringTable || !/^(?:\/xl\/|\.\/)?(?:[\w-]+\/)*[\w.-]+\.xml$/.test(target)) throw Error(damaged);
        stringTable = 'xl/' + target.replace(/^(?:\/xl\/|\.\/)/, '');
      }
    }
    const shared = [];
    await visitXml(await part(stringTable || 'xl/sharedStrings.xml', !stringTable), 'sst', root => {
      for (const item of children(root, 'si')) {
        const str = stringValue(item);
        if (shared.length >= 1000000 || str.length > 4000) throw Error(tooLarge);
        shared.push(str);
      }
    });
    const context = {
      shared,
      date1904: ['1', 'true'].includes(first(workbook, 'workbookPr')?.getAttribute('date1904')),
      dates: dateStyles(parseXml(await part('xl/styles.xml', true), 'styleSheet')),
      rowCount: 0, characters: 0
    };
    const result = [];
    for (const sheet of sheets) {
      const id = Array.from(sheet.attributes).find(attr => attr.localName === 'id' && attr.namespaceURI?.endsWith('/relationships'));
      const target = targets.get(id?.value);
      if (!target || !/^(?:\/xl\/|\.\/)?worksheets\/[^/]+\.xml$/.test(target)) throw Error(damaged);
      const path = 'xl/' + target.replace(/^(?:\/xl\/|\.\/)/, '');
      const rows = [];
      context.amountColumn = 0;
      await visitXml(await part(path), 'worksheet', xml => readRows(xml, context, rows));
      // The importer can distinguish unstyled date serials from amounts by column.
      result.push({name: sheet.getAttribute('name') || '工作表', rows, date1904: context.date1904});
    }
    if (!result.length) throw Error('表格中没有可读取的工作表。');
    return result;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = {read};
  else root.MoonXlsx = {read};
})(globalThis);
