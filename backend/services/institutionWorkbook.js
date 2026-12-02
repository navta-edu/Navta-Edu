const ExcelJS = require('exceljs');
const { createHash } = require('node:crypto');
const JSZip = require('jszip');
const { inflateRawSync } = require('node:zlib');
const columns = {
  Institutions: ['InstitutionCode', 'Name', 'City', 'Address', 'ContactEmail', 'Phone'],
  Teachers: ['InstitutionCode', 'Name', 'Email', 'InitialPassword', 'EmployeeID', 'Subjects'],
  Students: ['InstitutionCode', 'Name', 'Email', 'InitialPassword', 'StudentID', 'ClassLevel', 'Section'],
};
const fail = message => Object.assign(new Error(message), { statusCode: 400 });
const emailOK = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

async function template() {
  const workbook = new ExcelJS.Workbook();
  const help = workbook.addWorksheet('Instructions');
  [
    'NAVTA institution registry — Main Admin only',
    'Fill Institutions, Teachers and Students in this ONE workbook. Keep the headers unchanged.',
    'InstitutionCode: unique letters, numbers, underscore or dash (max 32). Use the same code on member sheets.',
    'For an existing institution, omit its Institutions row and use its registered code on member rows.',
    'Every account needs a unique email and an InitialPassword of 12–72 characters. Share credentials privately.',
    'Members must change the initial password after signing in. Do not reuse passwords.',
    'StudentID / EmployeeID must be unique within the institution and account type.',
    'ClassLevel example: Class 11. Section example: A. Subjects: comma-separated names.',
    'No formulas, macros, linked workbooks or merged cells. Format IDs/phone numbers as text.',
    'Maximum 5 MB, 100 institutions and 2,000 members per import. Larger registries can use successive files.',
    'Preview validates the entire file. Import creates new records only; existing accounts are never reassigned.',
    'Institution registration and enrollment are private admin actions. No public joining link is generated.',
  ].forEach(text => help.addRow([text]));
  help.getColumn(1).width = 120;
  for (const [name, headers] of Object.entries(columns)) {
    const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.addRow(headers); sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF164E63' } };
    headers.forEach((header, index) => { sheet.getColumn(index + 1).width = header === 'InitialPassword' ? 28 : 24; sheet.getColumn(index + 1).numFmt = '@'; });
    sheet.autoFilter = { from: 'A1', to: { row: 1, column: headers.length } };
  }
  return workbook.xlsx.writeBuffer();
}

// Read the ZIP directory before decompression; bound both the compressed upload and expanded XML.
function checkArchive(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length > 5 * 1024 * 1024 || buffer.length < 22) throw fail('Upload an .xlsx workbook under 5 MB.');
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) if (buffer.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw fail('Invalid Excel workbook.');
  const entries = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16), expanded = 0;
  if (entries > 200 || entries === 0xffff) throw fail('Workbook archive is too complex.');
  for (let i = 0; i < entries; i++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) throw fail('Invalid workbook archive.');
    const size = buffer.readUInt32LE(offset + 24), length = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 46, offset + 46 + length).toString('utf8');
    if (size === 0xffffffff || (expanded += size) > 32 * 1024 * 1024 || /(?:vbaProject|externalLinks)\b/i.test(name)) throw fail('Remove macros/external links or reduce the workbook size.');
    const method = buffer.readUInt16LE(offset + 10), compressedSize = buffer.readUInt32LE(offset + 20), local = buffer.readUInt32LE(offset + 42);
    if (buffer.readUInt16LE(offset + 8) & 1 || local + 30 > buffer.length || buffer.readUInt32LE(local) !== 0x04034b50 || ![0,8].includes(method)) throw fail('Unsupported workbook archive.');
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    if (start + compressedSize > buffer.length) throw fail('Invalid workbook archive.');
    let content;
    try { content = method === 8 ? inflateRawSync(buffer.subarray(start,start+compressedSize), { maxOutputLength: Math.max(1,size) }) : buffer.subarray(start,start+compressedSize); } catch { throw fail('Workbook archive exceeds its declared size.'); }
    if (content.length !== size || /<!DOCTYPE|<!ENTITY/i.test(content.toString('utf8'))) throw fail('Unsupported or malformed workbook XML.');
    if (/^xl\/worksheets\/[^/]+\.xml$/i.test(name)) {
      const xml=content.toString('utf8');
      const rowTags=[...xml.matchAll(/<row\b[^>]*\br=["'](\d+)["']/g)];
      if(rowTags.length>2101 || rowTags.some(match=>Number(match[1])>2101) || [...xml.matchAll(/<c\b[^>]*\br=["']([A-Z]+)\d+["']/g)].some(match=>match[1].length>1 || match[1]>'P')) throw fail('Use the registry template without extra worksheet rows or columns.');
    }
    offset += 46 + length + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
  }
}

async function parseWorkbook(buffer) {
  checkArchive(buffer);
  // JSZip also rejects damaged archives before ExcelJS loads their XML.
  await JSZip.loadAsync(buffer, { checkCRC32: true });
  const workbook = new ExcelJS.Workbook();
  try { await workbook.xlsx.load(buffer); } catch { throw fail('The Excel file could not be read. Save it as a standard .xlsx workbook.'); }
  const errors = [], data = { institutions: [], members: [] };
  const codes = new Set(), emails = new Set(), memberIds = new Set();
  let rows = 0;
  for (const [name, headers] of Object.entries(columns)) {
    const sheet = workbook.getWorksheet(name);
    if (!sheet) { errors.push(`${name}: sheet missing.`); continue; }
    if (sheet.rowCount > 2101 || sheet.columnCount > headers.length || sheet.model.merges?.length) { errors.push(`${name}: too many rows/columns or merged cells.`); continue; }
    if (headers.some((header, index) => sheet.getRow(1).getCell(index + 1).text.trim() !== header)) { errors.push(`${name}: keep the template headers unchanged.`); continue; }
    sheet.eachRow({ includeEmpty: false }, (row, number) => {
      if (number === 1) return;
      const values = headers.map((_, index) => row.getCell(index + 1).value);
      if (values.every(value => value === null || value === '')) return;
      rows++;
      const location = `${name} row ${number}`;
      if (values.some(value => value !== null && typeof value === 'object')) { errors.push(`${location}: use plain values, not formulas, links, dates or rich text.`); return; }
      const record = Object.fromEntries(headers.map((header, index) => [header, String(values[index] ?? '').trim()]));
      if (Object.values(record).some(value => value.length > 500)) { errors.push(`${location}: cell exceeds 500 characters.`); return; }
      const code = record.InstitutionCode.toUpperCase();
      if (!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(code) || !record.Name || record.Name.length > 160) { errors.push(`${location}: enter a valid institution code and name.`); return; }
      if (name === 'Institutions') {
        if (codes.has(code)) errors.push(`${location}: duplicate institution code.`);
        if (record.ContactEmail && !emailOK(record.ContactEmail)) errors.push(`${location}: invalid contact email.`);
        codes.add(code);
        data.institutions.push({ code, name: record.Name, city: record.City, address: record.Address, contactEmail: record.ContactEmail, phone: record.Phone, row: number });
      } else {
        const email = record.Email.toLowerCase(), role = name === 'Teachers' ? 'teacher' : 'student';
        const memberId = role === 'teacher' ? record.EmployeeID : record.StudentID;
        const key = `${code}|${role}|${memberId.toLowerCase()}`;
        if (!emailOK(email) || email.length > 254) errors.push(`${location}: invalid email.`);
        if (emails.has(email)) errors.push(`${location}: duplicate email across workbook.`);
        if (record.InitialPassword.length < 12 || Buffer.byteLength(record.InitialPassword) > 72) errors.push(`${location}: InitialPassword must be at least 12 characters and at most 72 UTF-8 bytes.`);
        if (!memberId || memberId.length > 60 || memberIds.has(key)) errors.push(`${location}: missing, too long or duplicate member ID.`);
        if (role === 'student' && (!record.ClassLevel || record.ClassLevel.length > 40 || record.Section.length > 30)) errors.push(`${location}: enter a valid class and section.`);
        emails.add(email); memberIds.add(key);
        data.members.push({ code, name: record.Name, email, password: record.InitialPassword, role, memberId, classLevel: record.ClassLevel || '', section: record.Section || '', subjects: (record.Subjects || '').split(',').map(s => s.trim()).filter(Boolean), sheet: name, row: number });
      }
    });
  }
  if (!rows) errors.push('The workbook is empty. Fill the template before importing.');
  if (data.institutions.length > 100 || data.members.length > 2000) errors.push('Limit each import to 100 institutions and 2,000 members.');
  return { ...data, errors: errors.slice(0, 100), fingerprint: createHash('sha256').update(buffer).digest('hex') };
}
module.exports = { template, parseWorkbook, checkArchive };
