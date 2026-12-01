import React, { useState, useCallback, useRef } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  CheckCircle2,
  AlertCircle,
  X,
  ListFilter,
  Mail,
} from 'lucide-react';
import { TopNavbar } from './components/TopNavbar';
import { PdfDropzone } from './components/PdfDropzone';
import { PdfViewer } from './components/PdfViewer';
import { StampControls } from './components/StampControls';
import { DownloadModal } from './components/DownloadModal';
import { DocumentInfoModal } from './components/DocumentInfoModal';
import { RecentTrackerModal } from './components/RecentTrackerModal';
import { EmailAndExcelWorkspace } from './components/EmailAndExcelWorkspace';
import {
  StampConfig,
  ExtraTextStamp,
  stampAndExtractSelectedPagesPdf,
  convertImageToPdfBytes,
  downloadPdfBlob,
  GOVERNMENT_DOCUMENT_TYPES,
} from './utils/pdfStamper';
import { loadPdfDocument, extractFullTextFromPdf, findPdfHeaderOffset } from './utils/pdfRenderer';
import {
  CategorizedDocumentInfo,
  EMPTY_DOCUMENT_METADATA,
} from './types/documentMetadata';
import { parseDocumentInfoFromExtractedText } from './utils/textParser';
import { GovernmentDocType, GOVERNMENT_DOC_TYPES } from './utils/filenameGenerator';
import {
  RecentTrackerState,
  loadRecentTracker,
  recordStampedDownload,
  clearRecentTracker,
  removeTrackedHistoryItem,
} from './utils/recentTracker';
import {
  loadSavedCustomSubjects,
  saveCustomSubject as persistCustomSubject,
  removeSavedCustomSubject as deleteCustomSubject,
} from './utils/customSubjects';
import { ParsedEmailInfo } from './utils/emailParser';

export default function App() {
  const [pdfBytes, setPdfBytes] = useState<ArrayBuffer | null>(null);
  const [pdfDocument, setPdfDocument] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [filename, setFilename] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState<boolean>(false);
  const [isDownloadModalOpen, setIsDownloadModalOpen] = useState<boolean>(false);
  const [isMetadataModalOpen, setIsMetadataModalOpen] = useState<boolean>(false);
  const [isTrackerModalOpen, setIsTrackerModalOpen] = useState<boolean>(false);
  const [isEmailExcelModalOpen, setIsEmailExcelModalOpen] = useState<boolean>(false);
  const [emailExcelInitialTab, setEmailExcelInitialTab] = useState<'extract' | 'excel' | 'reply'>('extract');
  const [trackerState, setTrackerState] = useState<RecentTrackerState>(() => loadRecentTracker());
  const [savedCustomSubjects, setSavedCustomSubjects] = useState<string[]>(() => loadSavedCustomSubjects());
  const [lastDownloadedFilename, setLastDownloadedFilename] = useState<string>('');
  const [extractedEmailInfo, setExtractedEmailInfo] = useState<ParsedEmailInfo | null>(null);
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Categorized Document Information (Name, Subject, Dates, Personnel, Approval)
  const [metadata, setMetadata] = useState<CategorizedDocumentInfo>(EMPTY_DOCUMENT_METADATA);
  const [extractedPdfSubject, setExtractedPdfSubject] = useState<string>('');
  const [extraTexts, setExtraTexts] = useState<ExtraTextStamp[]>([]);
  const [activeStampId, setActiveStampId] = useState<'primary' | string>('primary');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Default stamp config initialized to match official government standards
  const [stamp, setStamp] = useState<StampConfig>({
    id: 'default-stamp',
    number: '002852',
    prefix: '',
    suffix: '',
    xPercent: 18.0,
    yPercent: 16.8, // Exactly on the blank underline of "No. ________"
    pageNumber: 1,
    applyToAllPages: false,
    sequential: false,
    fontSize: 15, // Standard professional 15pt government numbering
    fontFamily: 'TimesRoman', // Default Stamp Typography: Formal Serif
    color: '#0038a8', // Official Philippine Government blue stamp ink
    opacity: 0.96,
    rotation: 0, // Clean 0° horizontal government alignment
    boxStyle: 'none',
    padWithZeros: false,
    letterSpacing: 0,
    isStampDistressed: true,
    documentType: 'NONE',
  });

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage({ type, text });
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 4000);
  };

  // Helper to load a PDF from ArrayBuffer or Uint8Array
  const loadPdfBytes = async (
    data: ArrayBuffer | Uint8Array,
    name: string,
    customToastText?: string
  ) => {
    setIsProcessing(true);
    try {
      let rawBytes = data instanceof Uint8Array ? data : new Uint8Array(data);

      if (rawBytes.byteLength === 0) {
        showToast('The uploaded document is empty. Please select a valid document.', 'error');
        return;
      }

      // Check if file contains a valid %PDF header or is an image/scanned document needing conversion
      let headerOffset = findPdfHeaderOffset(rawBytes);
      if (headerOffset === -1) {
        // Not a PDF binary (e.g. image file, screenshot, or scan) - auto-convert to PDF
        try {
          rawBytes = await convertImageToPdfBytes(rawBytes, name);
          headerOffset = findPdfHeaderOffset(rawBytes);
        } catch (convErr) {
          console.warn('Image auto-conversion fallback failed:', convErr);
        }
      } else if (headerOffset > 0) {
        rawBytes = rawBytes.subarray(headerOffset);
      }

      let masterCopy = new Uint8Array(rawBytes.byteLength);
      masterCopy.set(rawBytes);

      let doc;
      try {
        doc = await loadPdfDocument(masterCopy);
      } catch (loadErr) {
        // If initial load failed, try image conversion fallback once more
        try {
          const convertedPdf = await convertImageToPdfBytes(rawBytes, name);
          const resizedCopy = new Uint8Array(convertedPdf.byteLength);
          resizedCopy.set(convertedPdf);
          doc = await loadPdfDocument(resizedCopy);
          masterCopy = resizedCopy;
        } catch {
          throw loadErr;
        }
      }

      setPdfBytes(masterCopy.buffer);
      setPdfDocument(doc);
      setFilename(name);
      setTotalPages(doc.numPages);
      setCurrentPage(1);
      setStamp((prev) => ({ ...prev, pageNumber: 1 }));
      setActiveStampId('primary');
      setLastDownloadedFilename('');

      // Extract verbatim text + spatial line geometry from PDF
      let extractedFullText = '';
      let extractedPages: { pageNumber: number; text: string }[] = [];
      let extractedLines: Awaited<ReturnType<typeof extractFullTextFromPdf>>['linesInfo'] = [];
      try {
        const textResult = await extractFullTextFromPdf(doc);
        extractedFullText = textResult.fullText;
        extractedPages = textResult.pagesText;
        extractedLines = textResult.linesInfo;
      } catch (err) {
        console.warn('Text extraction fallback:', err);
      }

      // Automatically extract all text and parse into Categorized Document Info for the uploaded PDF
      const newDocMetadata = parseDocumentInfoFromExtractedText(
        extractedFullText,
        name,
        doc.numPages,
        masterCopy.byteLength,
        extractedPages,
        extractedLines
      );

      setMetadata(newDocMetadata);
      setExtractedPdfSubject(newDocMetadata.subject || '');

      // If a document number was detected in the new PDF, set stamp number to match
      if (newDocMetadata.documentNumber && newDocMetadata.documentNumber !== '000001') {
        setStamp((prev) => ({
          ...prev,
          number: newDocMetadata.documentNumber,
        }));
      }

      showToast(
        customToastText ||
          `Loaded ${name} (${doc.numPages} page${doc.numPages > 1 ? 's' : ''}) - Subject: "${newDocMetadata.subject}"`
      );
    } catch (err: any) {
      console.error('Failed to load PDF bytes:', err);
      showToast('Could not parse PDF. Please verify it is a valid PDF document or image file.', 'error');
    } finally {
      setIsProcessing(false);
      setIsUploadModalOpen(false);
    }
  };

  const handleFileSelected = async (file: File) => {
    setIsProcessing(true);
    try {
      const arrayBuffer = await file.arrayBuffer();
      const rawBytes = new Uint8Array(arrayBuffer);
      const isPdf = findPdfHeaderOffset(rawBytes) !== -1;

      if (isPdf) {
        await loadPdfBytes(arrayBuffer, file.name);
      } else if (
        file.type.startsWith('image/') ||
        /\.(png|jpe?g|webp|bmp|gif|svg)$/i.test(file.name) ||
        !isPdf
      ) {
        const convertedPdf = await convertImageToPdfBytes(arrayBuffer, file.name);
        const pdfName = file.name.replace(/\.[^/.]+$/, '') + '.pdf';
        await loadPdfBytes(
          convertedPdf,
          pdfName,
          `Converted image "${file.name}" to PDF successfully!`
        );
      } else {
        await loadPdfBytes(arrayBuffer, file.name);
      }
    } catch (err) {
      console.error('Error opening file:', err);
      showToast('Could not open file. Please upload a valid PDF or image.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleResetStamp = () => {
    setStamp((prev) => ({
      ...prev,
      xPercent: 18.0,
      yPercent: 16.8,
      number: '002852',
      rotation: 0,
      fontSize: 15,
      fontFamily: 'TimesRoman',
      boxStyle: 'none',
      color: '#0038a8',
    }));
    setActiveStampId('primary');
    showToast('Stamp reset to default settings (Formal Serif)');
  };

  const handleStampChange = (updated: Partial<StampConfig>) => {
    setStamp((prev) => ({ ...prev, ...updated }));
    if (updated.number !== undefined) {
      setMetadata((m) => ({ ...m, documentNumber: updated.number! }));
    }
  };

  const handleStampPositionChange = (xPercent: number, yPercent: number) => {
    setStamp((prev) => ({ ...prev, xPercent, yPercent }));
  };

  const handleAddExtraText = (presetText?: string) => {
    const offset = (extraTexts.length % 5) * 4;
    const newItem: ExtraTextStamp = {
      id: `text_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: presetText || 'Sample Text',
      xPercent: Math.min(75, 58),
      yPercent: Math.min(85, 16 + offset),
      pageNumber: currentPage,
      applyToAllPages: false,
      fontSize: stamp.fontSize,
      fontFamily: stamp.fontFamily,
      color: stamp.color,
      opacity: 0.96,
      rotation: 0,
      boxStyle: 'none',
    };
    setExtraTexts((prev) => [...prev, newItem]);
    setActiveStampId(newItem.id);
    showToast(`Added text stamp "${newItem.text}" — drag anywhere on page`);
  };

  const handleUpdateExtraText = (id: string, updated: Partial<ExtraTextStamp>) => {
    setExtraTexts((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...updated } : item))
    );
  };

  const handleDeleteExtraText = (id: string) => {
    setExtraTexts((prev) => prev.filter((item) => item.id !== id));
    setActiveStampId((prevId) => (prevId === id ? 'primary' : prevId));
  };

  const handleExtraTextPositionChange = (id: string, xPercent: number, yPercent: number) => {
    setExtraTexts((prev) =>
      prev.map((item) => (item.id === id ? { ...item, xPercent, yPercent } : item))
    );
  };

  const handleStampNudge = useCallback(
    (deltaX: number, deltaY: number) => {
      if (activeStampId !== 'primary') {
        setExtraTexts((prev) =>
          prev.map((item) => {
            if (item.id !== activeStampId) return item;
            const newX = Math.max(0, Math.min(95, Number((item.xPercent + deltaX).toFixed(2))));
            const newY = Math.max(0, Math.min(95, Number((item.yPercent + deltaY).toFixed(2))));
            return { ...item, xPercent: newX, yPercent: newY };
          })
        );
        return;
      }
      setStamp((prev) => {
        const newX = Math.max(0, Math.min(95, Number((prev.xPercent + deltaX).toFixed(2))));
        const newY = Math.max(0, Math.min(95, Number((prev.yPercent + deltaY).toFixed(2))));
        return { ...prev, xPercent: newX, yPercent: newY };
      });
    },
    [activeStampId]
  );

  // Opens the single file / download options modal
  const handleOpenDownloadModal = () => {
    if (!pdfBytes) {
      showToast('No PDF loaded to stamp', 'error');
      return;
    }
    setIsDownloadModalOpen(true);
  };

  // Executes download based on user's selected pages and records in Recent Tracker
  const handleConfirmDownload = async (
    selectedPages: number[],
    customFilename: string,
    docType: GovernmentDocType,
    subjectUsed: string
  ) => {
    if (!pdfBytes) return;

    setIsProcessing(true);
    try {
      // Extract and stamp only the chosen pages (e.g. [1, 3, 4] of 4), including additional text stamps
      const finalBytes = await stampAndExtractSelectedPagesPdf(
        pdfBytes.slice(0),
        stamp,
        selectedPages,
        extraTexts
      );

      downloadPdfBlob(finalBytes, customFilename);
      setLastDownloadedFilename(customFilename);

      // Track the last downloaded and stamped PDF for RSO, MEMO ES/FWA, MEMO_ATT/ATA, RAO_RMC, U_MEMO, NOV
      setTrackerState((prev) =>
        recordStampedDownload(prev, {
          docType,
          stampNumber: stamp.number,
          fullStampText: `${stamp.prefix}${stamp.number}${stamp.suffix}`,
          filename: customFilename,
          subject: subjectUsed || metadata.subject || 'Official document',
          selectedPages,
          totalPages,
        })
      );

      setIsDownloadModalOpen(false);
      showToast(
        selectedPages.length === totalPages
          ? `Downloaded all ${totalPages} pages: "${customFilename}"!`
          : `Downloaded ${selectedPages.length} selected page${selectedPages.length > 1 ? 's' : ''} (Pages ${selectedPages.join(', ')}): "${customFilename}"!`
      );
    } catch (err) {
      console.error('Error stamping PDF document:', err);
      showToast('Error generating PDF file. Please try again.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveCustomSubject = (rawSubject: string) => {
    const res = persistCustomSubject(rawSubject);
    setSavedCustomSubjects(res.subjects);
    if (!res.normalized || res.normalized.length < 2) {
      showToast('Enter a subject before saving.', 'error');
      return;
    }
    if (res.added) {
      showToast(`Saved custom subject: "${res.normalized}"`);
    } else {
      showToast(`Custom subject "${res.normalized}" is already in your list`);
    }
  };

  const handleRemoveSavedCustomSubject = (subject: string) => {
    const next = deleteCustomSubject(subject);
    setSavedCustomSubjects(next);
    showToast(`Removed saved subject "${subject}"`);
  };

  const handleApplyExtractedEmail = (parsed: ParsedEmailInfo) => {
    setExtractedEmailInfo(parsed);
    const matchedDocType = GOVERNMENT_DOCUMENT_TYPES.find((d) => d.id === parsed.docType);
    setStamp((prev) => ({
      ...prev,
      documentType: parsed.docType,
      prefix: matchedDocType ? matchedDocType.defaultPrefix : prev.prefix,
      number: parsed.controlNo || prev.number,
    }));
    setMetadata((prev) => ({
      ...prev,
      subject: parsed.subject || prev.subject,
      documentType: parsed.docType,
      documentNumber: parsed.controlNo || prev.documentNumber,
      series: `Series of ${parsed.seriesYear || new Date().getFullYear()}`,
      annexRef: parsed.drn || prev.annexRef,
      bodyParagraph: parsed.description || prev.bodyParagraph,
      dates: {
        ...prev.dates,
        documentDate: parsed.dateOfRso || prev.dates.documentDate,
        effectiveDateRange: parsed.effectiveDates || prev.dates.effectiveDateRange,
      },
      personnel:
        parsed.concernedStaffList.length > 0
          ? parsed.concernedStaffList.map((p) => ({
              id: p.id,
              name: p.name,
              position: p.roleOrOffice || 'Staff',
              division: parsed.concernedOffice || 'Department Office',
              classification: 'Official Business',
            }))
          : prev.personnel,
      approval: {
        ...prev.approval,
        issuingOffice: parsed.originatingOffice || prev.approval.issuingOffice,
        annexRef: parsed.drn || prev.approval.annexRef,
      },
      event: {
        purpose: parsed.subject || prev.event.purpose,
        venue: parsed.venue || prev.event.venue,
      },
      notes: parsed.remarks || prev.notes,
    }));
    showToast('Applied extracted email details & subject to current document!');
  };

  const handleUseTrackedNumber = (docType: GovernmentDocType, stampNumber: string) => {
    const matchedDocType = GOVERNMENT_DOCUMENT_TYPES.find((d) => d.id === docType);
    setStamp((prev) => ({
      ...prev,
      documentType: docType,
      prefix: matchedDocType ? matchedDocType.defaultPrefix : prev.prefix,
      number: stampNumber,
    }));
    showToast(
      pdfDocument
        ? `Applied ${docType} #${stampNumber} to current document`
        : `Queued ${docType} #${stampNumber} for your next PDF upload`
    );
  };

  const handleClearTracker = () => {
    setTrackerState(clearRecentTracker());
    showToast('Recent tracker history cleared');
  };

  const handleDeleteTrackedItem = (id: string) => {
    setTrackerState((prev) => removeTrackedHistoryItem(prev, id));
  };

  const handleUpdateMetadata = (updated: Partial<CategorizedDocumentInfo>) => {
    setMetadata((prev) => ({ ...prev, ...updated }));
  };

  const handleApplyStampNumber = (num: string) => {
    handleStampChange({ number: num });
    showToast(`Applied "${num}" to stamp number!`);
  };

  const trackedCategoryCount = GOVERNMENT_DOC_TYPES.filter((t) => Boolean(trackerState.lastByType[t])).length;

  return (
    <div className="flex flex-col h-screen w-screen bg-slate-100 text-slate-900 overflow-hidden font-sans">
      {/* 1. TOP NAVIGATION BAR */}
      <TopNavbar
        filename={filename}
        totalPages={totalPages}
        currentPage={currentPage}
        currentNumber={stamp.number}
        trackedCount={trackedCategoryCount}
        isProcessing={isProcessing}
        onDownload={handleOpenDownloadModal}
        onResetStamp={handleResetStamp}
        onOpenUploadModal={() => setIsUploadModalOpen(true)}
        onOpenMetadataModal={() => setIsMetadataModalOpen(true)}
        onOpenTrackerModal={() => setIsTrackerModalOpen(true)}
        onOpenEmailExcelModal={() => {
          setEmailExcelInitialTab('extract');
          setIsEmailExcelModalOpen(true);
        }}
      />

      {/* 2. MAIN WORKSPACE CONTAINER */}
      <main className="flex-1 flex flex-col md:flex-row overflow-hidden relative">
        {pdfDocument ? (
          <>
            {/* Center: Interactive PDF Page Canvas Viewport */}
            <div className="flex-1 h-full overflow-hidden flex flex-col relative">
              <PdfViewer
                pdfDocument={pdfDocument}
                currentPage={currentPage}
                totalPages={totalPages}
                stamp={stamp}
                extraTexts={extraTexts}
                activeStampId={activeStampId}
                metadata={metadata}
                extractedFullText={metadata.fullVerbatimText}
                pagesText={metadata.pagesText}
                lastDownloadedFilename={lastDownloadedFilename}
                onPageChange={(page) => {
                  setCurrentPage(page);
                  if (!stamp.applyToAllPages) {
                    setStamp((prev) => ({ ...prev, pageNumber: page }));
                  }
                }}
                onSelectActiveStamp={setActiveStampId}
                onStampPositionChange={handleStampPositionChange}
                onExtraTextPositionChange={handleExtraTextPositionChange}
                onStampNudge={handleStampNudge}
                onApplyStampNumber={handleApplyStampNumber}
                onApplyExtractedEmail={handleApplyExtractedEmail}
                onShowToast={showToast}
              />

              {/* Quick Floating Pill: Document Info Drawer Access */}
              <div className="absolute bottom-4 left-4 z-20 hidden sm:flex items-center gap-2">
                <button
                  onClick={() => setIsMetadataModalOpen(true)}
                  className="px-3 py-1.5 bg-white/95 hover:bg-white text-slate-800 text-xs font-semibold rounded-lg shadow-md border border-slate-200 backdrop-blur-xs flex items-center gap-2 transition-all hover:scale-102"
                  title="View full categorized details by Subject, Names, and Dates"
                >
                  <ListFilter className="w-3.5 h-3.5 text-blue-600" />
                  <span>Subject: <strong className="text-slate-900 truncate max-w-[160px] inline-block align-bottom">{metadata.subject}</strong></span>
                  <span className="text-[10px] text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded font-mono">
                    {metadata.personnel.length} Names
                  </span>
                </button>
              </div>
            </div>

            {/* Right: Stamp Number & Styling Sidebar */}
            <StampControls
              stamp={stamp}
              extraTexts={extraTexts}
              activeStampId={activeStampId}
              metadata={metadata}
              trackerState={trackerState}
              currentPage={currentPage}
              totalPages={totalPages}
              isProcessing={isProcessing}
              onStampChange={handleStampChange}
              onAddExtraText={handleAddExtraText}
              onUpdateExtraText={handleUpdateExtraText}
              onDeleteExtraText={handleDeleteExtraText}
              onSelectActiveStamp={setActiveStampId}
              onStampNudge={handleStampNudge}
              onDownload={handleOpenDownloadModal}
              onOpenTrackerModal={() => setIsTrackerModalOpen(true)}
              onUseTrackedNumber={handleUseTrackedNumber}
            />
          </>
        ) : (
          /* Empty / Initial Dropzone View */
          <div className="flex-1 overflow-auto flex items-center justify-center p-4">
            <PdfDropzone
              onFileSelected={handleFileSelected}
              trackerState={trackerState}
              onOpenTrackerModal={() => setIsTrackerModalOpen(true)}
              onUseTrackedNumber={handleUseTrackedNumber}
              onOpenEmailExcelHub={() => {
                setEmailExcelInitialTab('extract');
                setIsEmailExcelModalOpen(true);
              }}
            />
          </div>
        )}
      </main>

      {/* 3. DOWNLOAD MODAL (Choose single file / specific page, with live alignment preview and government filename) */}
      <DownloadModal
        isOpen={isDownloadModalOpen}
        pdfBytes={pdfBytes}
        filename={filename || 'document.pdf'}
        totalPages={totalPages}
        currentPage={currentPage}
        stamp={stamp}
        extraTexts={extraTexts}
        metadata={metadata}
        pdfSubject={extractedPdfSubject}
        savedCustomSubjects={savedCustomSubjects}
        extractedEmailInfo={extractedEmailInfo}
        isProcessing={isProcessing}
        onClose={() => setIsDownloadModalOpen(false)}
        onSaveCustomSubject={handleSaveCustomSubject}
        onRemoveSavedCustomSubject={handleRemoveSavedCustomSubject}
        onOpenEmailReplyModal={(tab) => {
          setEmailExcelInitialTab(tab);
          setIsEmailExcelModalOpen(true);
        }}
        onShowToast={(text) => showToast(text)}
        onConfirmDownload={handleConfirmDownload}
      />

      {/* 4. CATEGORIZED DOCUMENT INFO & METADATA MODAL */}
      <DocumentInfoModal
        isOpen={isMetadataModalOpen}
        metadata={metadata}
        onClose={() => setIsMetadataModalOpen(false)}
        onUpdateMetadata={handleUpdateMetadata}
        onApplyStampNumber={handleApplyStampNumber}
      />

      {/* 5. RECENT TRACKER MODAL (RSO, MEMO ES/FWA, MEMO_ATT/ATA, RAO_RMC, U_MEMO, NOV) */}
      <RecentTrackerModal
        isOpen={isTrackerModalOpen}
        trackerState={trackerState}
        hasActiveDocument={Boolean(pdfDocument)}
        onClose={() => setIsTrackerModalOpen(false)}
        onUseNumber={handleUseTrackedNumber}
        onClearTracker={handleClearTracker}
        onDeleteHistoryItem={handleDeleteTrackedItem}
      />

      {/* 5B. EMAIL PASTE EXTRACT, EXCEL LOG & REPLY EMAIL HUB MODAL */}
      {isEmailExcelModalOpen && (
        <div className="fixed inset-0 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 md:p-6 z-50 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-6xl w-full h-[90vh] flex flex-col shadow-2xl relative border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shadow-xs">
                  <Mail className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm md:text-base font-bold text-slate-900">
                    Email Extract · RAMS Excel Row (13 Columns) · RSO Reply Email
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Paste email text to categorize details, copy tab-separated Excel log rows, or reply confirming completion
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsEmailExcelModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200/60 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <EmailAndExcelWorkspace
              metadata={metadata}
              stamp={stamp}
              totalPages={totalPages}
              hasActivePdf={Boolean(pdfDocument)}
              lastDownloadedFilename={lastDownloadedFilename}
              initialSubTab={emailExcelInitialTab}
              onApplyExtractedInfo={(parsed) => {
                handleApplyExtractedEmail(parsed);
                setIsEmailExcelModalOpen(false);
              }}
              onShowToast={showToast}
            />
          </div>
        </div>
      )}

      {/* 6. UPLOAD MODAL (when document is already open) */}
      {isUploadModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl relative border border-slate-200">
            <button
              onClick={() => setIsUploadModalOpen(false)}
              className="absolute top-4 right-4 p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-lg font-bold text-slate-900 mb-1">Upload New Document</h3>
            <p className="text-xs text-slate-500 mb-4">
              Select or drop a new PDF file to stamp with numbers, text, or symbols.
            </p>

            <PdfDropzone
              onFileSelected={handleFileSelected}
            />
          </div>
        </div>
      )}

      {/* 6. TOAST NOTIFICATION */}
      {toastMessage && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 px-4 py-2.5 bg-slate-900 text-white rounded-lg shadow-xl text-xs font-medium animate-in slide-in-from-bottom-3 duration-200">
          {toastMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}
    </div>
  );
}
