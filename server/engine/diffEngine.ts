import { diffLines, diffWordsWithSpace } from 'diff';
import type {
  DiffHunk,
  DiffLine,
  FileChangeType,
  FileDiff,
  InlineSegment,
} from '../../shared/types.js';

const CONTEXT_LINES = 3;

function normalizeLines(content: string): string[] {
  if (content === '') return [];
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

function isProbablyBinary(content: string | null): boolean {
  if (!content) return false;
  return content.includes('\u0000');
}

function computeInlineSegments(
  oldLine: string,
  newLine: string,
): { oldSegments: InlineSegment[]; newSegments: InlineSegment[] } {
  const parts = diffWordsWithSpace(oldLine, newLine);
  const oldSegments: InlineSegment[] = [];
  const newSegments: InlineSegment[] = [];

  for (const part of parts) {
    if (part.added) {
      newSegments.push({ text: part.value, highlight: true });
    } else if (part.removed) {
      oldSegments.push({ text: part.value, highlight: true });
    } else {
      oldSegments.push({ text: part.value, highlight: false });
      newSegments.push({ text: part.value, highlight: false });
    }
  }

  return { oldSegments, newSegments };
}

function enrichIntraLineDiffs(lines: DiffLine[]): DiffLine[] {
  const result = lines.map((l) => ({ ...l }));
  let i = 0;

  while (i < result.length) {
    if (result[i].type === 'remove') {
      const removeStart = i;
      while (i < result.length && result[i].type === 'remove') i++;
      const addStart = i;
      while (i < result.length && result[i].type === 'add') i++;
      const removeCount = addStart - removeStart;
      const addCount = i - addStart;
      const pairCount = Math.min(removeCount, addCount);

      for (let p = 0; p < pairCount; p++) {
        const rem = result[removeStart + p];
        const add = result[addStart + p];
        if (rem.content.length < 400 && add.content.length < 400) {
          const { oldSegments, newSegments } = computeInlineSegments(
            rem.content,
            add.content,
          );
          rem.segments = oldSegments;
          add.segments = newSegments;
        }
      }
    } else {
      i++;
    }
  }

  return result;
}

export function computeFileDiff(
  filePath: string,
  beforeContent: string | null,
  afterContent: string | null,
): FileDiff {
  let changeType: FileChangeType = 'modified';
  if (beforeContent === null && afterContent !== null) {
    changeType = 'added';
  } else if (beforeContent !== null && afterContent === null) {
    changeType = 'deleted';
  } else if (beforeContent === afterContent) {
    changeType = 'unchanged';
  }

  if (isProbablyBinary(beforeContent) || isProbablyBinary(afterContent)) {
    return {
      path: filePath,
      changeType,
      additions: 0,
      deletions: 0,
      hunks: [],
      isBinary: true,
      beforeContent: null,
      afterContent: null,
    };
  }

  const oldText = beforeContent ?? '';
  const newText = afterContent ?? '';

  if (changeType === 'unchanged') {
    return {
      path: filePath,
      changeType,
      additions: 0,
      deletions: 0,
      hunks: [],
      beforeContent,
      afterContent,
    };
  }

  const parts = diffLines(oldText, newText);
  const allLines: DiffLine[] = [];
  let oldLine = 1;
  let newLine = 1;
  let additions = 0;
  let deletions = 0;

  for (const part of parts) {
    const split = normalizeLines(part.value);
    for (const lineContent of split) {
      if (part.added) {
        additions++;
        allLines.push({
          type: 'add',
          oldLineNumber: null,
          newLineNumber: newLine++,
          content: lineContent,
        });
      } else if (part.removed) {
        deletions++;
        allLines.push({
          type: 'remove',
          oldLineNumber: oldLine++,
          newLineNumber: null,
          content: lineContent,
        });
      } else {
        allLines.push({
          type: 'context',
          oldLineNumber: oldLine++,
          newLineNumber: newLine++,
          content: lineContent,
        });
      }
    }
  }

  const enriched = enrichIntraLineDiffs(allLines);
  const hunks = groupIntoHunks(enriched, CONTEXT_LINES);

  return {
    path: filePath,
    changeType,
    additions,
    deletions,
    hunks,
    beforeContent,
    afterContent,
  };
}

function groupIntoHunks(lines: DiffLine[], context: number): DiffHunk[] {
  const changeIndices: number[] = [];
  lines.forEach((line, idx) => {
    if (line.type !== 'context') {
      changeIndices.push(idx);
    }
  });

  if (changeIndices.length === 0) {
    return [];
  }

  const ranges: Array<{ start: number; end: number }> = [];
  for (const idx of changeIndices) {
    const start = Math.max(0, idx - context);
    const end = Math.min(lines.length - 1, idx + context);
    const prev = ranges[ranges.length - 1];
    if (prev && start <= prev.end + 1) {
      prev.end = Math.max(prev.end, end);
    } else {
      ranges.push({ start, end });
    }
  }

  return ranges.map(({ start, end }) => {
    const slice = lines.slice(start, end + 1);
    const firstOld = slice.find((l) => l.oldLineNumber !== null)?.oldLineNumber ?? 0;
    const firstNew = slice.find((l) => l.newLineNumber !== null)?.newLineNumber ?? 0;
    const oldLines = slice.filter((l) => l.type !== 'add').length;
    const newLines = slice.filter((l) => l.type !== 'remove').length;
    const header = `@@ -${firstOld},${oldLines} +${firstNew},${newLines} @@`;

    return {
      oldStart: firstOld,
      oldLines,
      newStart: firstNew,
      newLines,
      header,
      lines: slice,
    };
  });
}

export function summarizeDiffs(diffs: FileDiff[]): {
  filesChanged: number;
  additions: number;
  deletions: number;
} {
  let additions = 0;
  let deletions = 0;
  let filesChanged = 0;

  for (const d of diffs) {
    if (d.changeType !== 'unchanged') {
      filesChanged++;
      additions += d.additions;
      deletions += d.deletions;
    }
  }

  return { filesChanged, additions, deletions };
}
