export const GOOGLE_SHEET_CONFIG = {
  // 구글 스프레드시트 공유 URL 또는 시트 ID
  spreadsheetUrl:
    import.meta.env?.VITE_GOOGLE_SHEET_URL ||
    'https://docs.google.com/spreadsheets/d/1qGjGea8cKHfza8-TKSY7KCivIjKYZiRngCgSWeMZ2OA/export?format=csv&gid=0',
  sheetName: '시트1',
  targetCell: 'D8',
  fallbackCsvUrl: '/assets/aistudio/___________-_____06ca9fb0',
};

/**
 * RFC-4180 호환 CSV 파서 (셀 내부 줄바꿈 및 따옴표 이스케이프 지원)
 */
export function parseCsv(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const normalized = csvText.replace(/^\uFEFF/, '');

  for (let i = 0; i < normalized.length; i++) {
    const char = normalized[i];
    const nextChar = normalized[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        currentField += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentField += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        currentRow.push(currentField);
        currentField = '';
      } else if (char === '\r' && nextChar === '\n') {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
        i++;
      } else if (char === '\n' || char === '\r') {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
      } else {
        currentField += char;
      }
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

function parseCellReference(cellRef: string): { rowIndex: number; colIndex: number } {
  const match = cellRef.trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
  if (!match) {
    throw new Error(`Invalid cell reference: ${cellRef}`);
  }
  const [, colLetters, rowDigits] = match;
  let colIndex = 0;
  for (let i = 0; i < colLetters.length; i++) {
    colIndex = colIndex * 26 + (colLetters.charCodeAt(i) - 64);
  }
  return {
    rowIndex: parseInt(rowDigits, 10) - 1,
    colIndex: colIndex - 1,
  };
}

function buildGoogleSheetCsvUrl(spreadsheetUrlOrId: string, sheetName: string, cellRef: string): string | null {
  const trimmed = spreadsheetUrlOrId.trim();
  if (!trimmed) return null;

  const idMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  const spreadsheetId = idMatch ? idMatch[1] : /^[a-zA-Z0-9-_]{20,}$/.test(trimmed) ? trimmed : null;

  if (!spreadsheetId) return null;

  const params = new URLSearchParams({
    tqx: 'out:csv',
    sheet: sheetName,
    range: cellRef,
    headers: '0',
    _ts: String(Date.now()),
  });

  return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?${params.toString()}`;
}

function buildExportCsvUrl(spreadsheetUrlOrId: string): string | null {
  const trimmed = spreadsheetUrlOrId.trim();
  if (!trimmed) return null;

  if (trimmed.includes('/export') && trimmed.includes('format=csv')) {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProtocol);
    url.searchParams.set('_ts', String(Date.now()));
    return url.toString();
  }

  return null;
}

export async function fetchScheduleCellFromSheet(signal?: AbortSignal): Promise<string | null> {
  const { rowIndex, colIndex } = parseCellReference(GOOGLE_SHEET_CONFIG.targetCell);

  const gvizUrl = buildGoogleSheetCsvUrl(
    GOOGLE_SHEET_CONFIG.spreadsheetUrl,
    GOOGLE_SHEET_CONFIG.sheetName,
    GOOGLE_SHEET_CONFIG.targetCell
  );

  if (gvizUrl) {
    try {
      const res = await fetch(gvizUrl, { cache: 'no-store', signal });
      if (res.ok) {
        const text = await res.text();
        const rows = parseCsv(text);
        const value = rows[0]?.[0]?.trim();
        if (value) return value;
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return null;
    }
  }

  const exportUrl = buildExportCsvUrl(GOOGLE_SHEET_CONFIG.spreadsheetUrl);
  if (exportUrl) {
    try {
      const res = await fetch(exportUrl, { cache: 'no-store', signal });
      if (res.ok) {
        const text = await res.text();
        const rows = parseCsv(text);
        const value = rows[rowIndex]?.[colIndex]?.trim();
        if (value) return value;
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return null;
    }
  }

  try {
    const res = await fetch(`${GOOGLE_SHEET_CONFIG.fallbackCsvUrl}?_ts=${Date.now()}`, {
      cache: 'no-store',
      signal,
    });
    if (!res.ok) return null;
    const text = await res.text();
    const rows = parseCsv(text);
    const value = rows[rowIndex]?.[colIndex]?.trim();
    return value || null;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') return null;
    return null;
  }
}
