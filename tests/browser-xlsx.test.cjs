const test = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {read} = require('../dist/xlsx.js');
const {importRows, importText, markDuplicates} = require('../dist/features-core.js');

// Each test process owns its fixtures. Large XML and JSON travel through
// regular files, so a full pipe cannot block concurrent runs of the suite.
const scratch = fs.mkdtempSync(join(tmpdir(), 'moonledger-xlsx-'));
test.after(() => fs.rmSync(scratch, {recursive: true, force: true}));

// Reuse the original server tests' synthetic ZIPs. Node has no DOMParser, so
// ElementTree supplies only the browser XML node operations used by the reader.
// The ZIP parsing, decompression, limits and cell conversions run in JavaScript.
function python(code, input) {
  const source = join(scratch, 'input'), result = join(scratch, 'output');
  fs.writeFileSync(source, input);
  const stdin = fs.openSync(source, 'r'), stdout = fs.openSync(result, 'w');
  try {
    execFileSync('python3', ['-B', '-c', code], {
      cwd: __dirname, stdio: [stdin, stdout, 'pipe'], timeout: 10000
    });
  } finally {
    fs.closeSync(stdin);
    fs.closeSync(stdout);
  }
  return fs.readFileSync(result);
}
function workbook(options = {}) {
  return python(`
import sys, json, io, zipfile
sys.path.insert(0, "..")
from test_import_xlsx import workbook
options = json.load(sys.stdin.buffer)
date1904 = options.pop('date1904', False)
custom_strings = options.pop('customStrings', False)
empty_last = options.pop('emptyLast', False)
data = workbook(**options)
if date1904 or custom_strings or empty_last:
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as source, zipfile.ZipFile(out, 'w') as target:
        for name in source.namelist():
            content = source.read(name)
            if date1904:
                content = content.replace(b'<sheets>', b'<workbookPr date1904="1"/><sheets>')
            if custom_strings:
                if name == 'xl/sharedStrings.xml':
                    name = 'xl/strings.xml'
                if name.endswith('workbook.xml.rels'):
                    content = content.replace(b'</Relationships>', b'<Relationship Id="str" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="strings.xml"/></Relationships>')
            if empty_last and name.endswith('sheet2.xml'):
                columns = ''.join(f'<col min="{i}" max="{i}" width="12" customWidth="1"/>' for i in range(1,6001))
                content = f'<worksheet><cols>{columns}</cols><sheetData/></worksheet>'.encode()
            target.writestr(name, content)
    data = out.getvalue()
sys.stdout.buffer.write(data)`, JSON.stringify(options));
}
function element([localName, attrs, textContent, nodes]) {
  const attributes = Object.entries(attrs).map(([key, value]) => {
    const [namespaceURI, name] = key.startsWith('{') ? key.slice(1).split('}') : [null, key];
    return {localName: name, namespaceURI, value};
  });
  return {localName, attributes, textContent, children: nodes.map(element), getAttribute: key => attrs[key] ?? null};
}
const metadata = new Map();
globalThis.DOMParser ??= class {
  parseFromString(xml, contentType) {
    assert.equal(contentType, 'application/xml');
    const model = metadata.get(xml) ?? JSON.parse(python(`
from xml.etree import ElementTree as ET
import sys, json
def tree(el):
    return [el.tag.split("}")[-1], el.attrib, "".join(el.itertext()), [tree(c) for c in el]]
try:
    print(json.dumps(tree(ET.fromstring(sys.stdin.buffer.read()))))
except ET.ParseError:
    print("null")`, xml));
    if (xml.length < 4096) metadata.set(xml, model);
    return {documentElement: model && element(model), querySelector: name => name === 'parsererror' && !model};
  }
};

test('browser reader keeps IDs and amounts as text, sparse coordinates, rich strings and dates', async () => {
  const file = workbook({
    sheet_xml: '<row r="2"><c r="A2" s="1"><v>45351.5</v></c><c r="B2" t="s"><v>0</v></c>' +
      '<c r="C2"><v>123456789012345678901234</v></c><c r="E2"><v>12.30</v></c>' +
      '<c r="F2" t="inlineStr"><is><t>00000123</t></is></c></row>',
    styles: '<numFmts><numFmt numFmtId="166" formatCode="yyyy-mm-dd hh:mm:ss"/></numFmts>' +
      '<cellXfs><xf numFmtId="0"/><xf numFmtId="166"/></cellXfs>',
    shared: '<si><r><t>餐饮</t></r><r><t>美食</t></r><rPh><t>pinyin</t></rPh></si>'
  });
  const [sheet] = await read(new Blob([file]));
  assert.deepEqual(sheet, {name:'Sheet1', date1904:false, rows:[[], ['2024-02-29 12:00:00','餐饮美食','123456789012345678901234','','12.30','00000123']]});
});

test('all sheets are visible for ambiguity checks, more than ten are rejected', async () => {
  const two = await read(workbook({sheet_count: 2}));
  assert.deepEqual(two.map(x => x.name), ['Sheet1','Sheet2']);
  assert.equal(two[1].rows[0][0], '交易时间');
  await assert.rejects(read(workbook({sheet_count: 11})), /超过 10/);
});

test('a minute-only CSV refund requires review alongside an exact XLSX timestamp', async () => {
  const header = ['交易时间','金额（元）','收/支','当前状态','交易单号'];
  const values = ['8.03','收入','退款成功','P01'];
  const cell = value => '<c t="str"><v>' + value + '</v></c>';
  const [sheet] = await read(workbook({
    styles:'<cellXfs><xf numFmtId="0"/><xf numFmtId="22"/></cellXfs>',
    sheet_xml:'<row>' + header.map(cell).join('') + '</row>' +
      '<row><c s="1"><v>45688.5</v></c>' + values.map(cell).join('') + '</row>'
  }));
  const existing = importRows(sheet.rows).rows[0].entry;
  assert.equal(existing.sourceEvent,'refund:2025-01-31:12:00:00:803');
  const csv = header.join(',') + '\n2025-01-31 12:00,' + values.join(',');
  const candidate = markDuplicates(importText(csv), {entries:[existing]}).rows[0];
  assert.ok(candidate.suspectedDuplicate && !candidate.duplicate && !candidate.selected);
});

test('numeric payment cells can round-trip to cents without changing IDs, text or fractional cents', async () => {
  const header = ['交易时间','金额（元）','收/支','当前状态','交易单号'];
  const text = value => '<c t="str"><v>' + value + '</v></c>';
  const num = value => '<c t="n"><v>' + value + '</v></c>';
  const id = '123456789012345678901234';
  const row = amount => '<row>' + text('2025-01-31 12:00:00') + amount + text('支出') +
    text('支付成功') + text(id) + '</row>';
  const [sheet] = await read(workbook({
    sheet_xml: '<row>' + text('金额') + text('笔数') + '</row><row>' + header.map(text).join('') + '</row>' +
      row(num('8.029999999999999')) + row(num('8.031')) + row(num('8.02999999999999')) +
      row(text('8.029999999999999')) + row(num('1000000000.000'))
  }));
  const result = importRows(sheet.rows);
  assert.deepEqual(result.rows.map(r => [r.entry.amount, r.entry.sourceId]), [[803, id]]);
  assert.deepEqual(result.errors.map(e => e.rowNumber), [4,5,6,7]);
  assert.equal(sheet.rows[6][1], '1000000000.000');
});

test('only numeric amounts under the transaction header accept cent-exact exponents', async () => {
  const texts = items => items.map(v => '<c t="str"><v>' + v + '</v></c>').join('');
  const charge = cell => '<row>' + texts(['2025-01-31','支出','早餐']) + cell + '</row>';
  const [sheet] = await read(workbook({
    sheet_xml: '<row>' + texts(['统计日期','类型','金额']) + '</row>' +
      '<row>' + texts(['交易时间','收/支','商品','金额(元)']) + '</row>' +
      charge('<c><v>1.25E2</v></c>') + charge('<c><v>8.030</v></c>') +
      charge('<c><v>1.234E-1</v></c>') + charge(texts(['1.25E2'])) + charge('<c><v>1E30</v></c>')
  }));
  const result = importRows(sheet.rows);
  assert.deepEqual(result.rows.map(row => row.entry.amount), [12500,803]);
  assert.deepEqual(result.errors.map(row => row.rowNumber), [5,6,7]);
});

test('elapsed time formats cannot become calendar dates', async () => {
  for(const format of ['[h]:mm','[mm]','[ss]']){
    const [sheet] = await read(workbook({
      styles:'<numFmts><numFmt numFmtId="171" formatCode="' + format +
        '"/></numFmts><cellXfs><xf numFmtId="171"/></cellXfs>',
      sheet_xml:'<row><c><v>45000</v></c></row>'
    }));
    assert.throws(()=>importRows([['交易时间','金额','收/支'],[...sheet.rows[0],'10','支出']]), /仅时间|仅显示时间/);
  }
});

test('numeric IDs with potentially lost precision need review, but other time columns are harmless', async()=>{
  const text=value=>'<c t="str"><v>'+value+'</v></c>';
  const id='12345678901234500000';
  const header=['交易时间','金额','收/支','交易单号','支付状态','商品','结算时刻'];
  const row=order=>'<row>'+['2025-06-01','20','支出'].map(text).join('')+order+
    text('支付成功')+text('午餐')+'<c s="1"><v>0.5</v></c></row>';
  const [sheet]=await read(workbook({
    styles:'<cellXfs><xf numFmtId="0"/><xf numFmtId="20"/></cellXfs>',
    sheet_xml:'<row>'+header.map(text).join('')+'</row>'+row('<c><v>'+id+'</v></c>')+row(text(id))
  }));
  assert.equal(sheet.rows[1][3],id);
  const [numeric,literal]=importRows(sheet.rows).rows;
  assert.equal(numeric.selected,false);
  assert.match(numeric.warning,/精度/);
  assert.equal(numeric.entry.sourceId,'');
  assert.equal(literal.entry.sourceId,id);
  assert.equal(literal.selected,true);
});

test('date serials honor each epoch, fractional last days and time-only formats', async () => {
  const date = (serial, date1904 = false, format = 14) => read(workbook({
    date1904, styles:'<cellXfs><xf numFmtId="' + format + '"/></cellXfs>',
    sheet_xml:'<row><c><v>' + serial + '</v></c></row>'
  }));
  assert.equal((await date(2958465.5))[0].rows[0][0], '9999-12-31 12:00:00');
  assert.equal((await date(2957003.5, true))[0].rows[0][0], '9999-12-31 12:00:00');
  assert.equal((await date(45688))[0].rows[0][0], '2025-01-31');
  assert.equal((await date(45688, false, 22))[0].rows[0][0], '2025-01-31 00:00:00');
  assert.equal((await date(45688.999999999))[0].rows[0][0], '2025-01-31 23:59:59');
  assert.equal((await date(45688.49999999))[0].rows[0][0], '2025-01-31 12:00:00');
  await assert.rejects(date(2957004, true), /日期无效/);
  await assert.rejects(date(60), /日期无效/);
  assert.equal((await date(45688.50000115741))[0].rows[0][0], '2025-01-31 12:00:00.1');
  for (const id of [18,55,56]) assert.equal((await date(0.5, true, id))[0].rows[0][0], '仅时间');
});

test('only the unstyled date column uses the workbook epoch, with Excel text escapes decoded once', async () => {
  const [sheet] = await read(workbook({
    date1904:true, shared:'<si><r><t>交易_x000D_</t></r><r><t>时间</t></r></si>',
    sheet_xml:'<row><c t="s"><v>0</v></c><c t="str"><v>金额</v></c><c t="str"><v>收/支</v></c>' +
      '<c t="str"><v>当前状态</v></c><c t="str"><v>备注</v></c></row>' +
      '<row><c><v>43830</v></c><c><v>43830</v></c><c t="str"><v>支出</v></c><c t="str"><v>支付成功</v></c>' +
      '<c t="inlineStr"><is><t>原样_x005F_x000D_</t></is></c></row>'
  }));
  assert.equal(sheet.date1904, true);
  assert.equal(sheet.rows[0][0], '交易\r时间');
  assert.equal(sheet.rows[1][4], '原样_x000D_');
  const {entry} = importRows(sheet.rows, {date1904:sheet.date1904}).rows[0];
  assert.equal(entry.date, '2024-01-01');
  assert.equal(entry.amount, 4383000);
});

test('internal string relationships and large empty worksheets are supported', async () => {
  const sheets=await read(workbook({customStrings:true,emptyLast:true,sheet_count:2,
    sheet_xml:'<row><c t="s"><v>0</v></c></row>',shared:'<si><t>交易时间</t></si>'}));
  assert.deepEqual(sheets.map(s=>s.rows),[[['交易时间']],[]]);
});

test('large worksheet rows and shared strings stay aligned across XML chunks', async () => {
  const data = Array.from({length: 90}, (_, i) => i + '-'+ 'X'.repeat(3000));
  const [sheet] = await read(workbook({
    sheet_xml: data.map((s,i) => '<row r="' + (i+1) + '"><c t="s"><v>' + i + '</v></c><c t="str"><v>' + s + '</v></c></row>').join(''),
    shared: data.map(s => '<si><t>' + s + '</t></si>').join('')
  }));
  assert.deepEqual(sheet.rows, data.map(s => [s,s]));
});

test('formula cache, invalid shared text, invalid XML and unsafe declarations are rejected', async () => {
  await assert.rejects(read(workbook({sheet_xml:'<row><c t="s"><f>SUM(1,2)</f><v>0</v></c></row>', shared:'<si><t>3</t></si>'})), /公式/);
  await assert.rejects(read(workbook({sheet_xml:'<row><c t="s"><v>99</v></c></row>'})), /索引/);
  await assert.rejects(read(workbook({sheet_xml:'<row><c t="unknown"><v>20</v></c></row>'})), /损坏/);
  await assert.rejects(read(workbook({sheet_xml:'<row>'})), /损坏/);
  await assert.rejects(read(workbook({sheet_xml:'<!DOCTYPE foo>'})), /外部定义/);
});

test('oversized and malformed worksheet records cannot overwrite or silently omit values', async () => {
  await assert.rejects(read(workbook({sheet_xml:'<row><c><v>1</v><v>100</v></c></row>'})), /损坏/);
  await assert.rejects(read(workbook({sheet_xml:'<row/></sheetData><sheetData><row/>'})), /损坏/);
  await assert.rejects(read(workbook({sheet_xml:'<row r="50051"/>'})), /50,000/);
  await assert.rejects(read(workbook({sheet_xml:'<row><c r="CC1"/></row>'})), /80 列/);
  await assert.rejects(read(workbook({sheet_xml:'<row><c r="A1"/><c r="A1"/></row>'})), /损坏/);
  await assert.rejects(read(workbook({sheet_xml:'<row><c><v>' + '1'.repeat(4001) + '</v></c></row>'})), /文本过长/);
});

test('ZIP length, checksum, encryption and decompressed size are checked before XML parsing', async () => {
  await assert.rejects(read(Buffer.alloc(10*1024*1024+1)), /10 MB/);
  await assert.rejects(read(Buffer.from('not a zip')), /无法读取/);
  const file = workbook();
  const directory = file.readUInt32LE(file.length - 6);
  const patch = (offset, value, localOffset) => {
    const bytes = Buffer.from(file);
    bytes.writeUInt32LE(value, directory + offset);
    if (localOffset) bytes.writeUInt32LE(value, localOffset);
    return bytes;
  };
  const encrypted = Buffer.from(file);
  encrypted[directory + 8] |= 1;
  await assert.rejects(read(encrypted), /解锁/);
  await assert.rejects(read(patch(16, 0)), /损坏/);
  await assert.rejects(read(patch(16, 0, 14)), /损坏/);
  await assert.rejects(read(patch(24, 51*1024*1024)), /过大/);
  await assert.rejects(read(patch(24, 1)), /损坏/);
  await assert.rejects(read(patch(24, 1, 22)), /过大/);
  await assert.rejects(read(patch(42, 0xffffffff)), /损坏/);
});
