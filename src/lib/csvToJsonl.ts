/**
 * Convert CSV to JSONL for training.
 * Supports common column patterns: prompt/completion, instruction/response, question/answer, input/output, text.
 */

export function csvToJsonl(csvBuffer: Buffer): Buffer {
  const text = csvBuffer.toString('utf8');
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return Buffer.from('', 'utf8');

  const header = parseCSVLine(lines[0]);
  const headers = header.map((h) => h.toLowerCase().trim());
  const jsonlLines: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const values = parseCSVLine(lines[i]);
    const row: Record<string, string> = {};
    headers.forEach((h, j) => {
      row[h] = values[j] ?? '';
    });
    const obj = mapToTrainingFormat(row, headers);
    jsonlLines.push(JSON.stringify(obj));
  }

  return Buffer.from(jsonlLines.join('\n'), 'utf8');
}

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      inQuotes = !inQuotes;
    } else if ((c === ',' && !inQuotes) || c === '\t') {
      result.push(current.trim());
      current = '';
    } else {
      current += c;
    }
  }
  result.push(current.trim());
  return result;
}

function mapToTrainingFormat(
  row: Record<string, string>,
  headers: string[]
): Record<string, unknown> {
  const keys = headers;
  const vals = Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k.toLowerCase(), v])
  );

  if (keys.includes('prompt') && keys.includes('completion')) {
    return {
      prompt: vals.prompt || '',
      completion: vals.completion || '',
    };
  }
  if (keys.includes('instruction') && keys.includes('response')) {
    return {
      messages: [
        { role: 'user', content: vals.instruction || '' },
        { role: 'assistant', content: vals.response || '' },
      ],
    };
  }
  if (keys.includes('question') && keys.includes('answer')) {
    return {
      messages: [
        { role: 'user', content: vals.question || '' },
        { role: 'assistant', content: vals.answer || '' },
      ],
    };
  }
  if (keys.includes('input') && keys.includes('output')) {
    return {
      messages: [
        { role: 'user', content: vals.input || '' },
        { role: 'assistant', content: vals.output || '' },
      ],
    };
  }
  if (keys.includes('context') && keys.includes('response')) {
    return {
      messages: [
        { role: 'user', content: vals.context || '' },
        { role: 'assistant', content: vals.response || '' },
      ],
    };
  }
  if (headers.length >= 2) {
    const first = headers[0];
    const second = headers[1];
    return {
      messages: [
        { role: 'user', content: String(vals[first] ?? '') },
        { role: 'assistant', content: String(vals[second] ?? '') },
      ],
    };
  }
  return row as Record<string, unknown>;
}
