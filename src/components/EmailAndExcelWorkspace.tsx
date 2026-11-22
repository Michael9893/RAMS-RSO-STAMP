import React, { useState, useEffect, useMemo } from 'react';
import {
  Mail,
  Sparkles,
  Copy,
  Check,
  Table2,
  Send,
  UserCheck,
  Building2,
  FileText,
  Calendar,
  Hash,
  ClipboardPaste,
  Trash2,
  Download,
  ExternalLink,
  CheckCircle2,
  Paperclip,
  ArrowRightCircle,
} from 'lucide-react';
import { CategorizedDocumentInfo } from '../types/documentMetadata';
import { StampConfig } from '../utils/pdfStamper';
import {
  GOVERNMENT_DOC_TYPES,
  GovernmentDocType,
  detectGovernmentDocType,
  extractSeriesYear,
} from '../utils/filenameGenerator';
import {
  ParsedEmailInfo,
  ReplyTemplateMode,
  generateRsoReplyEmail,
  parseEmailTextToCategorizedInfo,
} from '../utils/emailParser';
import {
  EXCEL_TRACKER_HEADERS,
  ExcelLogEntry,
  buildExcelEntryFromContext,
  formatExcelCsv,
  formatExcelTsv,
  loadRamsStaffName,
  saveRamsStaffName,
} from '../utils/excelFormatter';

interface EmailAndExcelWorkspaceProps {
  metadata?: CategorizedDocumentInfo;
  stamp: StampConfig;
  totalPages: number;
  hasActivePdf: boolean;
  lastDownloadedFilename?: string;
  initialSubTab?: 'extract' | 'excel' | 'reply';
  onApplyExtractedInfo?: (parsed: ParsedEmailInfo) => void;
  onShowToast?: (text: string, type?: 'success' | 'error') => void;
}

export const EmailAndExcelWorkspace: React.FC<EmailAndExcelWorkspaceProps> = ({
  metadata,
  stamp,
  totalPages,
  hasActivePdf,
  lastDownloadedFilename,
  initialSubTab = 'extract',
  onApplyExtractedInfo,
  onShowToast,
}) => {
  const [subTab, setSubTab] = useState<'extract' | 'excel' | 'reply'>(initialSubTab);
  const [rawEmailText, setRawEmailText] = useState<string>('');
  const [parsedEmail, setParsedEmail] = useState<ParsedEmailInfo | null>(null);

  // RAMS Staff Name persisted for Excel "RECEIVED BY (RAMS Staff)" & Email signature
  const [ramsStaffName, setRamsStaffName] = useState<string>(() => loadRamsStaffName());

  // Editable Excel 13-column record
  const activeDocType = useMemo<GovernmentDocType>(
    () => parsedEmail?.docType || detectGovernmentDocType(stamp, metadata),
    [parsedEmail, stamp, metadata]
  );

  const [excelEntry, setExcelEntry] = useState<ExcelLogEntry>(() =>
    buildExcelEntryFromContext({
      metadata,
      stamp,
      docType: detectGovernmentDocType(stamp, metadata),
      totalPages,
      emailInfo: null,
      receivedBy: loadRamsStaffName(),
    })
  );

  // Reply Email state
  const [replyMode, setReplyMode] = useState<ReplyTemplateMode>('ack_done');
  const [replyRecipient, setReplyRecipient] = useState<string>('');
  const [replyToEmail, setReplyToEmail] = useState<string>('');
  const [replyRemarks, setReplyRemarks] = useState<string>('');
  const [replySubject, setReplySubject] = useState<string>('');
  const [replyBody, setReplyBody] = useState<string>('');
  const [isManualReplyEdit, setIsManualReplyEdit] = useState<boolean>(false);

  // Copy feedback flags
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const markCopied = (key: string, label: string) => {
    setCopiedKey(key);
    onShowToast?.(label);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2200);
  };

  // Re-sync Excel row cleanly when document/stamp/parsedEmail changes (preserving RAMS Staff name)
  useEffect(() => {
    setExcelEntry(
      buildExcelEntryFromContext({
        metadata,
        stamp,
        docType: parsedEmail?.docType || detectGovernmentDocType(stamp, metadata),
        totalPages,
        emailInfo: parsedEmail,
        receivedBy: ramsStaffName,
      })
    );
  }, [metadata, stamp, totalPages, parsedEmail, ramsStaffName]);

  // Keep Reply Email auto-synced unless user manually edited the text
  useEffect(() => {
    if (isManualReplyEdit) return;
    const year = extractSeriesYear(
      parsedEmail?.seriesYear || metadata?.series,
      metadata?.dates?.documentDate
    );
    const subj =
      metadata?.subject ||
      parsedEmail?.subject ||
      excelEntry.subject ||
      'Official Issuance';
    const ctrl = stamp.number || parsedEmail?.controlNo || metadata?.documentNumber || '000001';
    const { replySubject: genSubj, replyBody: genBody } = generateRsoReplyEmail({
      mode: replyMode,
      recipientName: replyRecipient || parsedEmail?.senderName,
      originalEmailSubject: parsedEmail?.emailSubject,
      docType: activeDocType,
      controlNo: ctrl,
      seriesYear: year,
      subject: subj,
      drn: excelEntry.drn || parsedEmail?.drn,
      processedFilename: lastDownloadedFilename,
      ramsStaffName,
      customRemarks: replyRemarks,
    });
    setReplySubject(genSubj);
    setReplyBody(genBody);
  }, [
    replyMode,
    replyRecipient,
    replyRemarks,
    activeDocType,
    stamp.number,
    metadata,
    parsedEmail,
    excelEntry.drn,
    excelEntry.subject,
    lastDownloadedFilename,
    ramsStaffName,
    isManualReplyEdit,
  ]);

  const handleAnalyzeEmail = (textToParse: string) => {
    setRawEmailText(textToParse);
    if (!textToParse.trim()) {
      setParsedEmail(null);
      return;
    }
    const result = parseEmailTextToCategorizedInfo(textToParse);
    setParsedEmail(result);
    if (result.senderName) setReplyRecipient(result.senderName);
    if (result.senderEmail) setReplyToEmail(result.senderEmail);
    setIsManualReplyEdit(false);
  };

  const handlePasteFromClipboard = async () => {
    try {
      const clipText = await navigator.clipboard.readText();
      if (clipText) {
        handleAnalyzeEmail(clipText);
        onShowToast?.('Pasted email text and extracted all details');
      } else {
        onShowToast?.('Clipboard is empty', 'error');
      }
    } catch {
      onShowToast?.('Clipboard permission denied — please press Ctrl+V in the box', 'error');
    }
  };

  const handleRamsStaffChange = (val: string) => {
    setRamsStaffName(val);
    saveRamsStaffName(val);
    setExcelEntry((prev) => ({ ...prev, receivedBy: val }));
  };

  const handleCopyExcelTsv = (includeHeaders: boolean) => {
    const tsv = formatExcelTsv(excelEntry, includeHeaders);
    navigator.clipboard.writeText(tsv);
    markCopied(
      includeHeaders ? 'tsv-headers' : 'tsv-row',
      includeHeaders
        ? 'Copied Excel headers + 13-column row (ready to paste in Excel!)'
        : 'Copied 13-column Excel row (ready to paste in Excel!)'
    );
  };

  const handleDownloadCsv = () => {
    const csv = formatExcelCsv(excelEntry);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `RAMS_Log_${excelEntry.controlNo.replace(/[^A-Za-z0-9_-]/g, '_') || 'Entry'}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    onShowToast?.('Downloaded Excel CSV row');
  };

  const handleCopyAllCategorized = () => {
    if (!parsedEmail) return;
    const summary = [
      '=== CATEGORIZED EMAIL & RSO INFORMATION ===',
      `Document Type: ${parsedEmail.docType}`,
      `Date of RSO: ${parsedEmail.dateOfRso || 'N/A'}`,
      `DRN: ${parsedEmail.drn || 'N/A'}`,
      `Control No.: ${parsedEmail.controlNo || stamp.number || 'N/A'}`,
      `Subject: ${parsedEmail.subject || parsedEmail.emailSubject || 'N/A'}`,
      `Sender: ${parsedEmail.senderName}${parsedEmail.senderEmail ? ` <${parsedEmail.senderEmail}>` : ''}`,
      `Email Date & Time: ${parsedEmail.emailDate} ${parsedEmail.emailTime}`.trim(),
      `Originating Office: ${parsedEmail.originatingOffice || 'N/A'}`,
      `Concerned Office: ${parsedEmail.concernedOffice || 'N/A'}`,
      `Concerned Staff: ${parsedEmail.concernedStaffText || 'N/A'}`,
      `Effective / Travel Dates: ${parsedEmail.effectiveDates || 'N/A'}`,
      `Venue: ${parsedEmail.venue || 'N/A'}`,
      `Attachments: ${parsedEmail.attachments.join(', ') || 'None detected'}`,
      `Remarks: ${parsedEmail.remarks || 'None'}`,
      '',
      '--- DESCRIPTION / NARRATIVE ---',
      parsedEmail.description,
    ].join('\n');
    navigator.clipboard.writeText(summary);
    markCopied('all-cat', 'Copied all categorized email details');
  };

  const mailtoHref = `mailto:${encodeURIComponent(replyToEmail || '')}?subject=${encodeURIComponent(
    replySubject
  )}&body=${encodeURIComponent(replyBody)}`;

  return (
    <div className="flex-1 flex flex-col h-full bg-slate-50 overflow-hidden">
      {/* Workspace Header & Sub-Navigation */}
      <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('extract')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 ${
              subTab === 'extract'
                ? 'bg-white text-blue-700 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>1. Email Paste & Categorize</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('excel')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 ${
              subTab === 'excel'
                ? 'bg-white text-emerald-700 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" />
            <span>2. Excel Row (13 Columns)</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('reply')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 ${
              subTab === 'reply'
                ? 'bg-white text-indigo-700 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            <span>3. Reply Email (Acknowledge & Done)</span>
          </button>
        </div>

        {/* Quick Top Action: Copy Excel Row Anytime */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleCopyExcelTsv(false)}
            className="px-3 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg shadow-2xs flex items-center gap-1.5 transition-colors"
            title="Copy single tab-separated row to paste directly into Excel"
          >
            {copiedKey === 'tsv-row' ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copiedKey === 'tsv-row' ? 'Copied Excel Row!' : 'Quick Copy Excel Row'}</span>
          </button>
        </div>
      </div>

      {/* Scrollable Sub-Tab Body */}
      <div className="flex-1 overflow-y-auto p-4 md:p-5 space-y-4">
        {/* ================= SUBTAB 1: EMAIL PASTE TEXT EXTRACT & CATEGORIZE ================= */}
        {subTab === 'extract' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            {/* Left: Paste Email Area */}
            <div className="xl:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <ClipboardPaste className="w-4 h-4 text-blue-600" />
                    <span>Paste Emailed Message or Text</span>
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Paste any emailed message, forwarded email, or plain request text to automatically extract & categorize all information.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handlePasteFromClipboard}
                    className="px-2.5 py-1 text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg transition-colors flex items-center gap-1"
                  >
                    <ClipboardPaste className="w-3 h-3" />
                    <span>Paste</span>
                  </button>
                  {rawEmailText && (
                    <button
                      type="button"
                      onClick={() => handleAnalyzeEmail('')}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors"
                      title="Clear pasted text"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <textarea
                rows={15}
                value={rawEmailText}
                onChange={(e) => handleAnalyzeEmail(e.target.value)}
                placeholder={`Paste any emailed message or request text here...\n\nWorks with full emails (From/Date/Subject) OR plain messages:\n\nGood day RAMS! Requesting RSO control number for the Authority to Travel of Ms. Modesta L. Baguingan, SWO III, and Mr. Roel R. Lazo to San Juan, La Union on November 10-12, 2026 under PromSD (DRN: FO1-PROMSD-2026-11-0452).`}
                className="w-full p-3 text-xs font-mono leading-relaxed border border-slate-300 rounded-xl bg-slate-50/70 focus:bg-white focus:outline-none focus:border-blue-500 text-slate-800 resize-y"
              />

              {parsedEmail && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {hasActivePdf && onApplyExtractedInfo && (
                    <button
                      type="button"
                      onClick={() => onApplyExtractedInfo(parsedEmail)}
                      className="flex-1 py-2 px-3 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg shadow-2xs flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <ArrowRightCircle className="w-3.5 h-3.5" />
                      <span>Apply Extracted Info & Subject to PDF</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSubTab('excel')}
                    className="py-2 px-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors"
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    <span>Open Excel Row</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubTab('reply')}
                    className="py-2 px-3 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Draft Reply</span>
                  </button>
                </div>
              )}
            </div>

            {/* Right: All Categorized Extracted Information */}
            <div className="xl:col-span-7 space-y-3">
              {parsedEmail ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-blue-600" />
                      <h3 className="text-sm font-bold text-slate-900">
                        Extracted & Categorized Email Information
                      </h3>
                      <span className="font-mono text-[10px] font-bold bg-blue-100 text-blue-800 px-2 py-0.5 rounded">
                        {parsedEmail.docType}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyAllCategorized}
                      className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1 transition-colors"
                    >
                      {copiedKey === 'all-cat' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>Copy All Categorized</span>
                    </button>
                  </div>

                  {/* Category 1: Sender & Email Header */}
                  <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-blue-600" />
                      <span>Email Header & Sender</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <CategoryField label="Sender Name" value={parsedEmail.senderName} />
                      <CategoryField label="Sender Email" value={parsedEmail.senderEmail} mono />
                      <CategoryField label="Date Received" value={parsedEmail.emailDate} />
                      <CategoryField label="Time" value={parsedEmail.emailTime} />
                      <div className="sm:col-span-2">
                        <CategoryField label="Email Subject Line" value={parsedEmail.emailSubject} bold />
                      </div>
                    </div>
                  </div>

                  {/* Category 2: Issuance, DRN & Control Numbers */}
                  <div className="p-3 bg-blue-50/50 border border-blue-200/80 rounded-xl space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-blue-900 flex items-center gap-1.5">
                      <Hash className="w-3.5 h-3.5 text-blue-600" />
                      <span>RSO / Issuance Details & Reference Numbers</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      <CategoryField label="Document Type" value={parsedEmail.docType} mono />
                      <CategoryField label="Date of RSO" value={parsedEmail.dateOfRso} />
                      <CategoryField label="Series Year" value={parsedEmail.seriesYear} mono />
                      <CategoryField label="DRN" value={parsedEmail.drn} mono />
                      <CategoryField label="Control No." value={parsedEmail.controlNo || stamp.number} mono />
                      <CategoryField label="No. of Pages" value={parsedEmail.pageCount || String(totalPages)} mono />
                      <div className="sm:col-span-3">
                        <CategoryField label="Extracted Subject" value={parsedEmail.subject} bold />
                      </div>
                    </div>
                  </div>

                  {/* Category 3: Offices & Personnel */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Offices & Venue</span>
                      </div>
                      <div className="space-y-2 text-xs">
                        <CategoryField label="Originating Office" value={parsedEmail.originatingOffice} />
                        <CategoryField label="Concerned Office" value={parsedEmail.concernedOffice} />
                        <CategoryField label="Effective / Travel Dates" value={parsedEmail.effectiveDates} />
                        <CategoryField label="Venue / Station" value={parsedEmail.venue} />
                      </div>
                    </div>

                    <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-purple-600" />
                        <span>Concerned Staff ({parsedEmail.concernedStaffList.length})</span>
                      </div>
                      {parsedEmail.concernedStaffList.length > 0 ? (
                        <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                          {parsedEmail.concernedStaffList.map((person, idx) => (
                            <div
                              key={person.id}
                              className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs"
                            >
                              <div className="font-bold text-slate-900">
                                {idx + 1}. {person.name}
                              </div>
                              {person.roleOrOffice && (
                                <div className="text-[10px] text-slate-500">{person.roleOrOffice}</div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-xs text-slate-400 italic py-2">
                          {parsedEmail.concernedStaffText || 'No specific staff names detected'}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Category 4: Description, Attachments & Remarks */}
                  <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-amber-600" />
                      <span>Description, Attachments & Remarks</span>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs text-slate-800 leading-relaxed">
                      {parsedEmail.description || 'No narrative body extracted.'}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="bg-white border border-slate-200 rounded-lg p-2">
                        <span className="text-[10px] font-semibold text-slate-400 uppercase flex items-center gap-1">
                          <Paperclip className="w-3 h-3" /> Attachments Detected
                        </span>
                        <div className="text-xs text-slate-700 mt-0.5 font-mono">
                          {parsedEmail.attachments.length > 0
                            ? parsedEmail.attachments.join(', ')
                            : 'None mentioned'}
                        </div>
                      </div>
                      <CategoryField label="Remarks / Notes" value={parsedEmail.remarks} />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-10 text-center space-y-2.5">
                  <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                    <Mail className="w-6 h-6" />
                  </div>
                  <h4 className="text-sm font-bold text-slate-800">
                    Paste Email Text to Extract & Categorize All Details
                  </h4>
                  <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                    Paste any email request or forwarding chain on the left. All fields—Sender, Date of RSO, DRN, Control No., Subject, Concerned Staff, Offices, Description, and Remarks—will be extracted automatically and synced to the Excel Row and Reply Email tabs.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= SUBTAB 2: EXCEL 13-COLUMN TEXT GENERATOR ================= */}
        {subTab === 'excel' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-2xs space-y-4 max-w-6xl mx-auto">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Table2 className="w-4 h-4 text-emerald-600" />
                  <span>RAMS Excel Log Entry Generator (13 Columns)</span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Edit any column below, then click <strong>Copy Excel Row</strong> and paste directly (Ctrl+V) into Excel across all 13 columns.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyExcelTsv(false)}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-2xs flex items-center gap-1.5 transition-colors"
                >
                  {copiedKey === 'tsv-row' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'tsv-row' ? 'Copied Row!' : 'Copy Excel Row (Values)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyExcelTsv(true)}
                  className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors"
                >
                  {copiedKey === 'tsv-headers' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>Copy with Headers</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
              </div>
            </div>

            {/* 13 Editable Excel Fields Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <ExcelFieldInput
                label="1. Date of RSO"
                value={excelEntry.dateOfRso}
                onChange={(v) => setExcelEntry((p) => ({ ...p, dateOfRso: v }))}
                placeholder="e.g. 11/22/2026"
              />
              <ExcelFieldInput
                label="2. DRN"
                value={excelEntry.drn}
                onChange={(v) => setExcelEntry((p) => ({ ...p, drn: v }))}
                placeholder="e.g. FO1-PROMSD-2026-..."
                mono
              />
              <ExcelFieldInput
                label="3. Control No"
                value={excelEntry.controlNo}
                onChange={(v) => setExcelEntry((p) => ({ ...p, controlNo: v }))}
                placeholder="e.g. RSO 002852 s. 2026"
                mono
              />
              <ExcelFieldInput
                label="4. Subject"
                value={excelEntry.subject}
                onChange={(v) => setExcelEntry((p) => ({ ...p, subject: v }))}
                placeholder="Subject of issuance"
              />
              <ExcelFieldInput
                label="5. Description"
                value={excelEntry.description}
                onChange={(v) => setExcelEntry((p) => ({ ...p, description: v }))}
                placeholder="Brief narrative or details"
              />
              <ExcelFieldInput
                label="6. Concerned Staff"
                value={excelEntry.concernedStaff}
                onChange={(v) => setExcelEntry((p) => ({ ...p, concernedStaff: v }))}
                placeholder="Staff names"
              />
              <ExcelFieldInput
                label="7. RECEIVED BY (RAMS Staff)"
                value={excelEntry.receivedBy}
                onChange={handleRamsStaffChange}
                placeholder="Your name (saved automatically)"
                highlight
              />
              <ExcelFieldInput
                label="8. Date Received"
                value={excelEntry.dateReceived}
                onChange={(v) => setExcelEntry((p) => ({ ...p, dateReceived: v }))}
                placeholder="MM/DD/YYYY"
              />
              <ExcelFieldInput
                label="9. Time"
                value={excelEntry.time}
                onChange={(v) => setExcelEntry((p) => ({ ...p, time: v }))}
                placeholder="e.g. 09:30 AM"
              />
              <ExcelFieldInput
                label="10. Concerned Office"
                value={excelEntry.concernedOffice}
                onChange={(v) => setExcelEntry((p) => ({ ...p, concernedOffice: v }))}
                placeholder="Division / Section / SWAD"
              />
              <ExcelFieldInput
                label="11. Originating Office"
                value={excelEntry.originatingOffice}
                onChange={(v) => setExcelEntry((p) => ({ ...p, originatingOffice: v }))}
                placeholder="Requesting / Issuing Office"
              />
              <ExcelFieldInput
                label="12. Remarks"
                value={excelEntry.remarks}
                onChange={(v) => setExcelEntry((p) => ({ ...p, remarks: v }))}
                placeholder="e.g. Stamped & Done Processing"
              />
              <ExcelFieldInput
                label="13. No. of pages"
                value={excelEntry.noOfPages}
                onChange={(v) => setExcelEntry((p) => ({ ...p, noOfPages: v }))}
                placeholder="e.g. 1"
                mono
              />
            </div>

            {/* Horizontal Table Preview matching exact Excel columns */}
            <div className="space-y-1.5 pt-2">
              <span className="text-[11px] font-bold text-slate-700 block">
                Live Excel Sheet Row Preview:
              </span>
              <div className="border border-slate-200 rounded-xl overflow-x-auto bg-slate-50">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-emerald-50 border-b border-emerald-200 text-emerald-950 font-bold">
                      {EXCEL_TRACKER_HEADERS.map((h) => (
                        <th key={h} className="py-2 px-2.5 whitespace-pre-line border-r border-emerald-100 last:border-r-0 min-w-[110px]">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="bg-white text-slate-800">
                      <td className="py-2 px-2.5 border-r border-slate-100 whitespace-nowrap">{excelEntry.dateOfRso || '—'}</td>
                      <td className="py-2 px-2.5 border-r border-slate-100 font-mono whitespace-nowrap">{excelEntry.drn || '—'}</td>
                      <td className="py-2 px-2.5 border-r border-slate-100 font-mono font-bold text-blue-700 whitespace-nowrap">{excelEntry.controlNo || '—'}</td>
                      <td className="py-2 px-2.5 border-r border-slate-100 max-w-[200px] truncate">{excelEntry.subject || '—'}</td>
                      <td className="py-2 px-2.5 border-r border-slate-100 max-w-[220px] truncate">{excelEntry.description || '—'}</td>
                      <td className="py-2 px-2.5 border-r border-slate-100 max-w-[180px] truncate">{excelEntry.concernedStaff || '—'}</td>
                      <td className="py-2 px-2.5 border-r border-slate-100 font-semibold whitespace-nowrap">{excelEntry.receivedBy || '—'}</td>
                      <td className="py-2 px-2.5 border-r border-slate-100 whitespace-nowrap">{excelEntry.dateReceived || '—'}</td>
                      <td className="py-2 px-2.5 border-r border-slate-100 whitespace-nowrap">{excelEntry.time || '—'}</td>
                      <td className="py-2 px-2.5 border-r border-slate-100 max-w-[150px] truncate">{excelEntry.concernedOffice || '—'}</td>
                      <td className="py-2 px-2.5 border-r border-slate-100 max-w-[150px] truncate">{excelEntry.originatingOffice || '—'}</td>
                      <td className="py-2 px-2.5 border-r border-slate-100 max-w-[160px] truncate">{excelEntry.remarks || '—'}</td>
                      <td className="py-2 px-2.5 font-mono whitespace-nowrap">{excelEntry.noOfPages || '1'}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ================= SUBTAB 3: REPLY IN EMAIL (ACKNOWLEDGE & DONE PROCESSING) ================= */}
        {subTab === 'reply' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-2xs space-y-4 max-w-4xl mx-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Send className="w-4 h-4 text-indigo-600" />
                  <span>Reply in Email — Acknowledge & Done Processing RSO</span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Auto-generated professional reply confirming receipt of email and completion of stamping/processing.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {isManualReplyEdit && (
                  <button
                    type="button"
                    onClick={() => setIsManualReplyEdit(false)}
                    className="px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200 transition-colors"
                  >
                    Re-sync Auto Template
                  </button>
                )}
                <a
                  href={mailtoHref}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors border border-slate-200"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Email Client</span>
                </a>
              </div>
            </div>

            {/* Template Mode Pills */}
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'ack_done', label: 'Acknowledge Email & Done Processing RSO' },
                  { id: 'ack_received', label: 'Acknowledge Email Only (For Processing)' },
                  { id: 'done_release', label: 'Done Processing — Ready for Release' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setReplyMode(m.id);
                    setIsManualReplyEdit(false);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 ${
                    replyMode === m.id
                      ? 'bg-indigo-600 text-white border-indigo-700 shadow-2xs'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  {replyMode === m.id && <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>{m.label}</span>
                </button>
              ))}
            </div>

            {/* Quick Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Recipient Name (Greeting):
                </label>
                <input
                  type="text"
                  value={replyRecipient}
                  onChange={(e) => {
                    setReplyRecipient(e.target.value);
                    setIsManualReplyEdit(false);
                  }}
                  placeholder={parsedEmail?.senderName || 'Sir/Ma’am'}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  RAMS Staff Signatory:
                </label>
                <input
                  type="text"
                  value={ramsStaffName}
                  onChange={(e) => handleRamsStaffChange(e.target.value)}
                  placeholder="Your Name (RAMS Staff)"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Additional Remarks (Optional):
                </label>
                <input
                  type="text"
                  value={replyRemarks}
                  onChange={(e) => {
                    setReplyRemarks(e.target.value);
                    setIsManualReplyEdit(false);
                  }}
                  placeholder="e.g. Ready for pick-up at RAMS"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* Email Subject Line */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-700">Email Subject:</label>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(replySubject);
                    markCopied('reply-subj', 'Copied email subject!');
                  }}
                  className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 flex items-center gap-1"
                >
                  {copiedKey === 'reply-subj' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'reply-subj' ? 'Copied!' : 'Copy Subject'}</span>
                </button>
              </div>
              <input
                type="text"
                value={replySubject}
                onChange={(e) => {
                  setReplySubject(e.target.value);
                  setIsManualReplyEdit(true);
                }}
                className="w-full px-3 py-2 text-xs font-semibold border border-slate-300 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:border-indigo-500 text-slate-900"
              />
            </div>

            {/* Email Body */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-700">Reply Email Message:</label>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(replyBody);
                    markCopied('reply-body', 'Copied acknowledgement & done processing reply!');
                  }}
                  className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors shadow-2xs"
                >
                  {copiedKey === 'reply-body' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'reply-body' ? 'Copied Reply Email!' : 'Copy Reply Message'}</span>
                </button>
              </div>
              <textarea
                rows={12}
                value={replyBody}
                onChange={(e) => {
                  setReplyBody(e.target.value);
                  setIsManualReplyEdit(true);
                }}
                className="w-full p-3.5 text-xs leading-relaxed border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-indigo-500 text-slate-800 font-sans"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const CategoryField: React.FC<{
  label: string;
  value?: string;
  mono?: boolean;
  bold?: boolean;
}> = ({ label, value, mono, bold }) => (
  <div className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
    <span className="text-[10px] font-semibold text-slate-400 uppercase block">{label}</span>
    <div
      className={`text-xs text-slate-800 mt-0.5 break-words ${mono ? 'font-mono' : ''} ${
        bold ? 'font-bold text-slate-900' : 'font-medium'
      }`}
    >
      {value && value.trim() ? value : <span className="text-slate-300 italic">Not detected</span>}
    </div>
  </div>
);

const ExcelFieldInput: React.FC<{
  label: string;
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  mono?: boolean;
  highlight?: boolean;
}> = ({ label, value, onChange, placeholder, mono, highlight }) => (
  <div className={`p-2 rounded-xl border ${highlight ? 'bg-blue-50/60 border-blue-200' : 'bg-slate-50/70 border-slate-200'}`}>
    <label className="text-[10px] font-bold text-slate-700 block mb-1">{label}</label>
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={`w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-emerald-600 ${
        mono ? 'font-mono font-semibold' : 'font-medium'
      } text-slate-900`}
    />
  </div>
);
