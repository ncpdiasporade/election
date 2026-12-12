const maxBytes = 5 * 1024 * 1024;
const maxPages = 40;
const maxRows = 1_000;

const schemas = {
  voters: {
    headers: ['first name', 'last name', 'mobile', 'email'],
    row(cells) {
      const [firstName, lastName, formattedMobile, address] = cells;
      const mobile = parseMobile(formattedMobile);
      const email = address.toLowerCase();
      if (!validText(firstName) || !validText(lastName) || !mobile || !validEmail(email)) return null;
      return { key: email, value: { firstName, lastName, mobile, email } };
    },
  },
  candidates: {
    headers: ['name', 'position', 'mobile'],
    row(cells) {
      const [name, position, formattedMobile] = cells;
      const mobile = parseMobile(formattedMobile);
      if (!validText(name) || !validText(position) || !mobile) return null;
      return {
        key: JSON.stringify([name.toLowerCase(), position.toLowerCase()]),
        value: { name, position, mobile },
      };
    },
  },
};

function rosterError(code, row) {
  const error = new Error(code);
  error.code = code;
  if (row !== undefined) error.row = row;
  return error;
}

function cleanText(text) {
  return text.replace(/\s+/gu, ' ').trim().normalize('NFC');
}

function validText(text) {
  return text.length > 0 && text.length <= 120 && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(text);
}

function parseMobile(text) {
  const normalized = text.replace(/[ .()\-]/g, '');
  return /^\+[1-9]\d{6,14}$/.test(normalized) ? normalized : null;
}

function validEmail(text) {
  return text.length <= 254 && /^[a-z0-9.!#$%*+/=?^_{}|~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(text);
}

function extractLines(items) {
  const fragments = [];
  for (const item of items) {
    if (typeof item.str !== 'string' || !Array.isArray(item.transform)) continue;
    const value = cleanText(item.str);
    const [, , , , x, y] = item.transform;
    if (value && Number.isFinite(x) && Number.isFinite(y)) fragments.push({ x, y, value });
  }
  fragments.sort((a, b) => b.y - a.y || a.x - b.x);

  const lines = [];
  for (const fragment of fragments) {
    let line = lines.at(-1);
    if (!line || Math.abs(line.y - fragment.y) > 2) {
      line = { y: fragment.y, fragments: [] };
      lines.push(line);
    }
    line.fragments.push(fragment);
  }
  return lines.map(({ fragments: columns }) => columns.sort((a, b) => a.x - b.x));
}

function matchingHeaders(line, headers) {
  const columns = [];
  let index = 0;
  for (const header of headers) {
    const first = line[index];
    if (!first) return null;
    let label = first.value.toLowerCase();
    index += 1;
    while (label !== header && header.startsWith(label + ' ') && index < line.length) {
      label += ' ' + line[index].value.toLowerCase();
      index += 1;
    }
    if (label !== header || (columns.length && first.x - columns.at(-1) < 20)) return null;
    columns.push(first.x);
  }
  return index === line.length ? columns : null;
}

function lineCells(line, columns) {
  const cells = columns.map(() => []);
  for (const item of line) {
    const column = columns.findLastIndex(x => item.x >= x - 5);
    if (column < 0) return null;
    cells[column].push(item.value);
  }
  return cells.map(fragments => cleanText(fragments.join(' ')));
}

function assertFile(file, kind) {
  if (!Object.hasOwn(schemas, kind)) throw rosterError('unsupported');
  if (!file || typeof file.arrayBuffer !== 'function' || !Number.isFinite(file.size)) {
    throw rosterError('unsupported');
  }
  if (file.size === 0) throw rosterError('empty');
  if (file.size > maxBytes) throw rosterError('too-large');
}

export async function importRoster(file, kind) {
  assertFile(file, kind);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder().decode(bytes.subarray(0, 5)).startsWith('%PDF-')) {
    throw rosterError('unsupported');
  }

  const pdfjs = await import('./vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  const loading = pdfjs.getDocument({
    data: bytes,
    isEvalSupported: false,
    disableFontFace: true,
    useWasm: false,
    useWorkerFetch: false,
    stopAtErrors: true,
  });

  try {
    const pdf = await loading.promise;
    if (pdf.numPages > maxPages) throw rosterError('too-large');
    const schema = schemas[kind];
    const records = [];
    const usedKeys = new Set();

    for (let index = 1; index <= pdf.numPages; index += 1) {
      const page = await pdf.getPage(index);
      const lines = extractLines((await page.getTextContent()).items);
      page.cleanup();
      if (lines.length === 0) throw rosterError('scanned');

      // Each page repeats the visible header so page breaks cannot change the column mapping.
      const headerIndex = lines.findIndex(line => matchingHeaders(line, schema.headers));
      if (headerIndex < 0) throw rosterError('missing-header');
      const columns = matchingHeaders(lines[headerIndex], schema.headers);
      for (const line of lines.slice(headerIndex + 1)) {
        const row = records.length + 1;
        if (row > maxRows) throw rosterError('too-large');
        const cells = lineCells(line, columns);
        const record = cells && schema.row(cells);
        if (!record) throw rosterError('invalid-row', row);
        if (usedKeys.has(record.key)) throw rosterError('duplicate', row);
        usedKeys.add(record.key);
        records.push(record.value);
      }
    }
    if (records.length === 0) throw rosterError('empty');
    return records;
  } catch (error) {
    if (error?.name === 'PasswordException') throw rosterError('encrypted');
    if (error?.code && typeof error.code === 'string') throw error;
    throw rosterError('unsupported');
  } finally {
    await loading.destroy();
  }
}
