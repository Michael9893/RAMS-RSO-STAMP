import { CategorizedDocumentInfo } from '../types/documentMetadata';
import { ParsedEmailInfo } from './emailParser';
import { extractSeriesYear, GovernmentDocType, toSentenceCase } from './filenameGenerator';
import { StampConfig } from './pdfStamper';

export const EXCEL_TRACKER_HEADERS = [
  'Date of RSO',
  'DRN',
  'Control No',
  'Subject',
  'Description',
  'Concerned Staff',
  'RECEIVED BY\n(RAMS Staff)',
  'Date Received',
  'Time',
  'Concerned Office',
  'Originating Office',
  'Remarks',
  'No. of pages',
] as const;

export interface ExcelLogEntry {
  dateOfRso: string;
  drn: string;
  controlNo: string;
  subject: string;
  description: string;
  concernedStaff: string;
  receivedBy: string;
  dateReceived: string;
  time: string;
  concernedOffice: string;
  originatingOffice: string;
  remarks: string;
  noOfPages: string;
}

const RAMS_STAFF_STORAGE_KEY = 'docstamp_rams_staff_name_v1';

export function loadRamsStaffName(): string {
  try {
    return localStorage.getItem(RAMS_STAFF_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveRamsStaffName(name: string): void {
  try {
    localStorage.setItem(RAMS_STAFF_STORAGE_KEY, name);
  } catch {
    // ignore
  }
}

export function getTodayReadableDate(): string {
  return new Date().toLocaleDateString('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
  });
}

export function getCurrentReadableTime(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Strips tabs and newlines inside an Excel cell value so pasting into Excel stays on a single row.
 */
export function cleanExcelCell(value: string): string {
  return (value || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeTsvCell(value: string, allowMultilineHeader = false): string {
  if (allowMultilineHeader && value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return cleanExcelCell(value);
}

export function buildExcelEntryFromContext(params: {
  metadata?: CategorizedDocumentInfo;
  stamp: StampConfig;
  docType?: GovernmentDocType;
  totalPages?: number;
  emailInfo?: ParsedEmailInfo | null;
  receivedBy?: string;
  remarks?: string;
}): ExcelLogEntry {
  const { metadata, stamp, docType, totalPages, emailInfo, receivedBy, remarks } = params;
  const year = extractSeriesYear(
    emailInfo?.seriesYear || metadata?.series,
    metadata?.dates?.documentDate
  );

  const prefixLabel = docType || (stamp.documentType && stamp.documentType !== 'NONE' && stamp.documentType !== 'CUSTOM' ? stamp.documentType : 'RSO');
  const controlNumberOnly = stamp.number || emailInfo?.controlNo || metadata?.documentNumber || '';
  const controlNo = controlNumberOnly
    ? `${prefixLabel} ${controlNumberOnly} s. ${year}`
    : '';

  const staffFromMetadata =
    metadata?.personnel
      ?.map((p) => p.name)
      .filter((n) => n && n !== 'Document Subject Personnel')
      .join(', ') || '';

  const concernedOfficeFromMeta =
    metadata?.personnel
      ?.map((p) => p.division)
      .filter((d) => d && d !== 'Department Office')
      .filter((v, idx, arr) => arr.indexOf(v) === idx)
      .join(', ') || '';

  const rawDateOfRso =
    emailInfo?.dateOfRso ||
    metadata?.dates?.documentDate ||
    getTodayReadableDate();

  const rawSubject =
    metadata?.subject ||
    emailInfo?.subject ||
    '';

  const rawDesc =
    emailInfo?.description ||
    metadata?.event?.purpose ||
    metadata?.bodyParagraph ||
    '';

  return {
    dateOfRso: cleanExcelCell(rawDateOfRso),
    drn: cleanExcelCell(
      emailInfo?.drn ||
        (metadata?.annexRef && metadata.annexRef !== 'REF-DOC' ? metadata.annexRef : '')
    ),
    controlNo: cleanExcelCell(controlNo),
    subject: cleanExcelCell(rawSubject ? toSentenceCase(rawSubject) : ''),
    description: cleanExcelCell(
      rawDesc.length > 220 ? `${rawDesc.slice(0, 217).trim()}...` : rawDesc
    ),
    concernedStaff: cleanExcelCell(emailInfo?.concernedStaffText || staffFromMetadata),
    receivedBy: cleanExcelCell(receivedBy ?? loadRamsStaffName()),
    dateReceived: cleanExcelCell(emailInfo?.emailDate || getTodayReadableDate()),
    time: cleanExcelCell(emailInfo?.emailTime || getCurrentReadableTime()),
    concernedOffice: cleanExcelCell(emailInfo?.concernedOffice || concernedOfficeFromMeta),
    originatingOffice: cleanExcelCell(
      emailInfo?.originatingOffice ||
        (metadata?.approval?.issuingOffice &&
        metadata.approval.issuingOffice !== 'Regional Field Office'
          ? metadata.approval.issuingOffice
          : '')
    ),
    remarks: cleanExcelCell(remarks || emailInfo?.remarks || 'Stamped & Done Processing'),
    noOfPages: cleanExcelCell(
      emailInfo?.pageCount ||
        (totalPages && totalPages > 0 ? String(totalPages) : String(metadata?.technical?.totalPages || 1))
    ),
  };
}

export function entryToOrderedCells(entry: ExcelLogEntry): string[] {
  return [
    entry.dateOfRso,
    entry.drn,
    entry.controlNo,
    entry.subject,
    entry.description,
    entry.concernedStaff,
    entry.receivedBy,
    entry.dateReceived,
    entry.time,
    entry.concernedOffice,
    entry.originatingOffice,
    entry.remarks,
    entry.noOfPages,
  ];
}

export function formatExcelTsv(entry: ExcelLogEntry, includeHeaders = false): string {
  const rowLine = entryToOrderedCells(entry)
    .map((cell) => escapeTsvCell(cell, false))
    .join('\t');

  if (!includeHeaders) {
    return rowLine;
  }

  const headerLine = EXCEL_TRACKER_HEADERS.map((h) => escapeTsvCell(h, true)).join('\t');
  return `${headerLine}\n${rowLine}`;
}

export function formatExcelCsv(entry: ExcelLogEntry): string {
  const escapeCsv = (val: string) => `"${(val || '').replace(/"/g, '""')}"`;
  const headers = EXCEL_TRACKER_HEADERS.map((h) => escapeCsv(h)).join(',');
  const row = entryToOrderedCells(entry).map((c) => escapeCsv(cleanExcelCell(c))).join(',');
  return `${headers}\n${row}`;
}
