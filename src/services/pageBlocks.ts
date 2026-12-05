/**
 * Line-level operations on scene Markdown, used when blocks are managed from the rendered page.
 * Ranges are inclusive line indexes.
 */
export interface BlockRange {
  start: number;
  end: number;
}

/** Top-level blocks, split the same way HomebreweryRenderer parses them. */
export function blockRanges(lines: readonly string[]): BlockRange[] {
  const ranges: BlockRange[] = [];
  let i = 0;
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    const start = i;
    if (!trimmed) {
      i++;
      continue;
    }
    if (trimmed.startsWith(':::read-aloud') || trimmed.startsWith(':::dm-note')) {
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(':::')) i++;
      i = Math.min(i + 1, lines.length);
    } else if (trimmed.startsWith('|') || trimmed.startsWith('- ')) {
      const mark = trimmed.startsWith('|') ? '|' : '- ';
      while (i < lines.length && lines[i].trim().startsWith(mark)) i++;
    } else {
      i++;
    }
    ranges.push({ start, end: i - 1 });
  }
  return ranges;
}

/** Swap the block starting at `start` with its neighbour; null when there is none. */
export function moveBlock(lines: readonly string[], start: number, direction: -1 | 1): string[] | null {
  const ranges = blockRanges(lines);
  const index = ranges.findIndex((r) => r.start === start);
  const other = index + direction;
  if (index < 0 || other < 0 || other >= ranges.length) return null;
  const first = ranges[Math.min(index, other)];
  const second = ranges[Math.max(index, other)];
  const gap = lines.slice(first.end + 1, second.start);
  return [
    ...lines.slice(0, first.start),
    ...lines.slice(second.start, second.end + 1),
    // Without a blank line two tables or lists would merge.
    ...(gap.length ? gap : ['']),
    ...lines.slice(first.start, first.end + 1),
    ...lines.slice(second.end + 1),
  ];
}

/** Insert `block` after line `after` (-1: at the top), separated by blank lines. */
export function placeBlock(lines: readonly string[], after: number, block: readonly string[]): string[] {
  const head = lines.slice(0, after + 1);
  const tail = lines.slice(after + 1);
  const lead = head.length && head[head.length - 1].trim() ? [''] : [];
  const trail = tail.length && tail[0].trim() ? [''] : [];
  return [...head, ...lead, ...block, ...trail, ...tail];
}

export const tableCells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

export const tableRow = (cells: readonly string[]): string => `| ${cells.join(' | ')} |`;

/** Rows are indexes within the table: 0 is the header, 1 the separator. */
export function insertTableRow(table: readonly string[], afterRow: number): string[] {
  const width = tableCells(table[0]).length;
  const next = [...table];
  next.splice(Math.max(afterRow, 1) + 1, 0, tableRow(Array<string>(width).fill('')));
  return next;
}

export function deleteTableRow(table: readonly string[], row: number): string[] {
  return row < 2 ? [...table] : table.filter((_, i) => i !== row);
}

const mapColumns = (table: readonly string[], change: (cells: string[], row: number) => void) => {
  const width = tableCells(table[0]).length;
  return table.map((line, row) => {
    const cells = tableCells(line);
    while (cells.length < width) cells.push(row === 1 ? '---' : '');
    change(cells, row);
    return tableRow(cells);
  });
};

export const insertTableColumn = (table: readonly string[], at: number): string[] =>
  mapColumns(table, (cells, row) => cells.splice(at, 0, row === 1 ? '---' : ''));

export const deleteTableColumn = (table: readonly string[], at: number): string[] =>
  mapColumns(table, (cells) => cells.splice(at, 1));
