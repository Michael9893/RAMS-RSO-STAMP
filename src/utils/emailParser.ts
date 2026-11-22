import { GovernmentDocType, toSentenceCase } from './filenameGenerator';

export interface ParsedEmailPersonnel {
  id: string;
  name: string;
  roleOrOffice: string;
}

export interface ParsedEmailInfo {
  rawText: string;
  // Email headers
  senderName: string;
  senderEmail: string;
  recipients: string;
  cc: string;
  emailDate: string;
  emailTime: string;
  emailSubject: string;

  // Document & RSO categorization
  docType: GovernmentDocType;
  dateOfRso: string;
  drn: string;
  controlNo: string;
  seriesYear: string;
  subject: string;
  description: string;

  // Staff & Offices
  concernedStaffList: ParsedEmailPersonnel[];
  concernedStaffText: string;
  concernedOffice: string;
  originatingOffice: string;

  // Timeline, Logistics & Remarks
  effectiveDates: string;
  venue: string;
  attachments: string[];
  remarks: string;
  pageCount: string;
}

const KNOWN_OFFICES_REGEX =
  /\b(DSWD\s+FO\s*(?:1|I)|Field Office\s*(?:1|I)|RAMS|Records(?:\s+and\s+Archives\s+Management\s+Section)?|ORD|Office of the Regional Director|ARDA|ARDO|PromSD|Promotive\s+Services\s+Division|ProtSD|Protective\s+Services\s+Division|SLP|Sustainable\s+Livelihood\s+Program|4Ps|Pantawid(?:\s+Pamilyang\s+Pilipino\s+Program)?|AICS|CIS|HRMDD|Human\s+Resource\s+Management(?:\s+and\s+Development\s+Division)?|FMD|Financial\s+Management\s+Division|DRMD|Disaster\s+Response\s+Management\s+Division|PPD|Policy\s+and\s+Plans\s+Division|KC-NCDDP|KALAHI|SOCPEN|Centenarian|SWAD(?:\s+[A-Za-z\s]+)?|POU|Accounting|Budget|Procurement|Cash|Legal|ICTMS|SMD|Administrative\s+Division)\b/gi;

function cleanLine(text: string): string {
  return text.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseFromHeader(rawFrom: string): { name: string; email: string } {
  const cleaned = cleanLine(rawFrom);
  if (!cleaned) return { name: '', email: '' };

  const angleMatch = cleaned.match(/^(.*?)<([^>\s]+@[^>\s]+)>/);
  if (angleMatch) {
    return {
      name: angleMatch[1].replace(/^["']|["']$/g, '').trim(),
      email: angleMatch[2].trim(),
    };
  }

  const emailMatch = cleaned.match(/([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/);
  if (emailMatch) {
    const withoutEmail = cleaned.replace(emailMatch[0], '').replace(/[<>()"]/g, '').trim();
    return {
      name: withoutEmail,
      email: emailMatch[1],
    };
  }

  return { name: cleaned, email: '' };
}

function detectDocTypeFromEmail(text: string): GovernmentDocType {
  const upper = text.toUpperCase();
  if (/\bMEMO(?:RANDUM)?\s*[-_\s]*(?:ATT|ATA)\b/.test(upper) || /AUTHORITY\s+TO\s+TRAVEL/i.test(upper)) {
    if (/\bRSO\b|REGIONAL\s+SPECIAL\s+ORDER/i.test(upper)) return 'RSO';
    return 'MEMO_ATT/ATA';
  }
  if (/\bMEMO\s*ES\/?FWA\b|\bES\/FWA\b|FLEXIBLE\s+WORK/i.test(upper)) {
    return 'MEMO ES/FWA';
  }
  if (/\bRAO_RMC\b|\bRAO\b|\bRMC\b|REGIONAL\s+MEMORANDUM\s+CIRCULAR|ADMINISTRATIVE\s+ORDER/i.test(upper)) {
    return 'RAO_RMC';
  }
  if (/\bU[_\s-]?MEMO\b|UNNUMBERED\s+MEMO/i.test(upper)) {
    return 'U_MEMO';
  }
  if (/\bNOV\b|NOTICE\s+OF\s+VIOLATION/i.test(upper)) {
    return 'NOV';
  }
  return 'RSO';
}

export function parseEmailTextToCategorizedInfo(rawInput: string): ParsedEmailInfo {
  const normalizedRaw = rawInput.replace(/\r\n/g, '\n').replace(/\u00A0/g, ' ');
  const lines = normalizedRaw.split('\n').map((l) => l.trim());
  const nonEmptyLines = lines.filter(Boolean);

  // 1. Parse Email Headers (From, To, Cc, Date/Sent, Subject) or Gmail/Outlook forward quote lines
  let rawFrom = '';
  let recipients = '';
  let cc = '';
  let rawDateLine = '';
  let emailSubject = '';

  for (const line of nonEmptyLines.slice(0, 25)) {
    const fromMatch = line.match(/^(?:From|Sender)\s*:\s*(.+)$/i);
    if (fromMatch && !rawFrom) {
      rawFrom = fromMatch[1].trim();
      continue;
    }
    const toMatch = line.match(/^To\s*:\s*(.+)$/i);
    if (toMatch && !recipients) {
      recipients = cleanLine(toMatch[1]);
      continue;
    }
    const ccMatch = line.match(/^Cc\s*:\s*(.+)$/i);
    if (ccMatch && !cc) {
      cc = cleanLine(ccMatch[1]);
      continue;
    }
    const dateMatch = line.match(/^(?:Date|Sent)\s*:\s*(.+)$/i);
    if (dateMatch && !rawDateLine) {
      rawDateLine = cleanLine(dateMatch[1]);
      continue;
    }
    const subjMatch = line.match(/^(?:Subject|Re|Regarding)\s*:\s*(.+)$/i);
    if (subjMatch && !emailSubject) {
      emailSubject = cleanLine(subjMatch[1]);
      continue;
    }
  }

  // Fallback Gmail/Outlook quote header: "On Fri, Nov 22, 2026 at 10:15 AM Maria Santos <...> wrote:"
  if (!rawDateLine || !rawFrom) {
    const quoteMatch = normalizedRaw.match(
      /\bOn\s+([A-Za-z0-9,\s]+?\d{4}(?:\s+(?:at\s+)?\d{1,2}:\d{2}\s*(?:AM|PM)?)?)\s+([^<\n]+<[^>\s]+@[^>\s]+>|[^\n]+?)\s+wrote:/i
    );
    if (quoteMatch) {
      if (!rawDateLine) rawDateLine = cleanLine(quoteMatch[1]);
      if (!rawFrom) rawFrom = cleanLine(quoteMatch[2]);
    }
  }

  // Fallback sender detection from email headers, signature block, or email address
  const { name: parsedFromName, email: parsedFromEmail } = parseFromHeader(rawFrom);
  let senderName = parsedFromName;
  let senderEmail = parsedFromEmail;

  if (!senderName) {
    const signOffMatch = normalizedRaw.match(
      /(?:Respectfully|Sincerely|Best\s+regards|Warm\s+regards|Regards|Thank\s+you|Thanks|Prepared\s+by|Requested\s+by|Submitted\s+by)[,:\s]*\n+[ \t]*((?:Mr\.|Ms\.|Mrs\.|Engr\.|Atty\.|Dr\.)?[ \t]*[A-Z][a-zA-ZñÑ'.-]+(?:[ \t]+[A-Z][a-zA-ZñÑ'.-]*){1,4})/
    );
    if (signOffMatch) {
      senderName = cleanLine(signOffMatch[1]);
    }
  }

  if (!senderEmail) {
    const firstEmailMatch = normalizedRaw.match(/([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/);
    if (firstEmailMatch) {
      senderEmail = firstEmailMatch[1];
    }
  }
  if (!senderName && senderEmail) {
    const localPart = senderEmail.split('@')[0].replace(/[._-]+/g, ' ');
    senderName = localPart.replace(/\b\w/g, (c) => c.toUpperCase());
  }

  // Extract date and time from header or body
  let emailDate = '';
  let emailTime = '';
  if (rawDateLine) {
    const timeMatch = rawDateLine.match(/\b(\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)\b/i);
    if (timeMatch) {
      emailTime = timeMatch[1].toUpperCase();
      emailDate = cleanLine(rawDateLine.replace(timeMatch[0], '').replace(/,\s*at\s*$/i, '').replace(/,\s*$/, ''));
    } else {
      emailDate = rawDateLine;
    }
  }

  // Fallback RSO / Issuance date from email text
  let dateOfRso = '';
  const explicitRsoDate = normalizedRaw.match(
    /(?:Date\s+of\s+(?:RSO|Order|Issuance|Memo)|Dated|Issuance\s+Date)\s*[:\-][ \t]*([^\n,;]+)/i
  );
  if (explicitRsoDate) {
    dateOfRso = cleanLine(explicitRsoDate[1]);
  } else {
    const genericDate = normalizedRaw.match(
      /\b((?:\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})|(?:(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+\d{1,2}(?:-\d{1,2})?,?\s+\d{4})|(?:\d{4}-\d{2}-\d{2})|(?:\d{1,2}\/\d{1,2}\/\d{2,4}))\b/i
    );
    if (genericDate) {
      dateOfRso = cleanLine(genericDate[1]);
    }
  }

  // 2. Extract DRN & Control Number
  let drn = '';
  const drnMatch = normalizedRaw.match(
    /(?:DRN|Document\s+Reference\s+No\.?|Ref(?:erence)?\s*No\.?|Routing\s+No\.?)\s*[:\-#]?[ \t]*([A-Za-z0-9][A-Za-z0-9\-/_]{2,40})/i
  );
  if (drnMatch) {
    drn = drnMatch[1].trim();
  } else {
    const dswdDrnMatch = normalizedRaw.match(/\b(FO\d-[A-Za-z0-9]+-\d{4}-\d{2}-\d{2,}|\d{4}-\d{2}-\d{4,})\b/i);
    if (dswdDrnMatch) {
      drn = dswdDrnMatch[1];
    }
  }

  let controlNo = '';
  const controlMatch = normalizedRaw.match(
    /(?:Control\s*No\.?|RSO\s*No\.?|Order\s*No\.?|Memo\s*No\.?|Serial\s*No\.?|Regional\s+Special\s+Order\s+No\.?)\s*[:\-#]?[ \t]*([A-Za-z0-9][A-Za-z0-9\-/]{1,28})/i
  );
  if (controlMatch && /\d/.test(controlMatch[1])) {
    controlNo = controlMatch[1].trim();
  }

  // 3. Doc Type & Series Year
  const docType = detectDocTypeFromEmail(normalizedRaw);
  const yearMatch = normalizedRaw.match(/\b(202[0-9]|203[0-9])\b/);
  const seriesYear = yearMatch ? yearMatch[1] : String(new Date().getFullYear());

  // 4. Subject extraction (supports labeled headers OR plain emailed messages/sentences)
  let subject = '';
  const explicitDocSubject = normalizedRaw.match(
    /(?:^|\n)[ \t]*(?:SUBJECT|Subj|Request[ \t]+for[ \t]+RSO(?:[ \t]+Number)?|Re)[ \t]*[:\-][ \t]*([^\n]+)/im
  );
  if (explicitDocSubject) {
    subject = cleanLine(explicitDocSubject[1]);
  } else if (emailSubject) {
    subject = emailSubject.replace(/^(?:Re|Fwd|Fw)\s*:\s*/i, '').trim();
  }

  // Fallback for pasted plain emailed message / request paragraph without "Subject:" line
  if (!subject) {
    const knownPhraseMatch = normalizedRaw.match(
      /\b((?:Confirmation\s+of\s+(?:Official\s+Station|Authority\s+to\s+Render\s+Overtime|Travel)|Authority\s+to\s+(?:Travel|Render\s+Overtime)|Render\s+Extra\s+Services|Official\s+Station|Creation\s+of\s+(?:the\s+)?[A-Za-z0-9\s,&/-]{3,70}|Designation\s+of\s+[A-Za-z0-9\s.,'-]{3,70}|Reassignment\s+of\s+[A-Za-z0-9\s.,'-]{3,70}|Attendance\s+(?:to|in)\s+[A-Za-z0-9\s,&/-]{3,70}|Conduct\s+of\s+[A-Za-z0-9\s,&/-]{3,70}))\b/i
    );
    if (knownPhraseMatch) {
      subject = cleanLine(knownPhraseMatch[1]).replace(/\s+(?:of|to|on|under)\s+Ms\.?.*$/i, '').trim();
    } else {
      const requestForMatch = normalizedRaw.match(
        /(?:request(?:ing)?\s+(?:an?\s+)?(?:RSO\s+(?:control\s+)?number|control\s+number|issuance|approval)\s+(?:for|regarding|on)\s+(?:the\s+)?|regarding\s+(?:the\s+)?|concerning\s+(?:the\s+)?)([^.!?\n]{5,110})/i
      );
      if (requestForMatch) {
        subject = cleanLine(requestForMatch[1]);
      } else {
        const fallbackLine = nonEmptyLines.find(
          (l) =>
            !/^(?:good\s+(?:day|morning|afternoon|evening)|dear\s+|hi\b|hello\b|thank|respectfully|sincerely|best\s+regards)/i.test(l) &&
            !/^(?:from|to|cc|bcc|date|sent|drn|originating|concerned|remarks|no\.\s*of\s*pages)\s*:/i.test(l) &&
            l.length >= 6
        );
        if (fallbackLine) {
          const stripped = cleanLine(fallbackLine.replace(/^please\s+(?:process|assign|issue|check|see)\s+/i, ''));
          subject = stripped.length > 90 ? stripped.slice(0, 87).trim() : stripped;
        }
      }
    }
  }

  subject = subject
    .replace(/^(?:Request\s+for\s+(?:RSO\s+)?Control\s+No\.?\s*[:\-]?\s*)/i, '')
    .replace(/^(?:RSO|MEMO(?:RANDUM)?)\s*(?:Control\s*)?(?:No\.?\s*)?\d*\s*(?:s\.?\s*\d{4})?\s*[-–—:]\s*/i, '')
    .trim();

  // 5. Concerned Staff / Personnel
  const concernedStaffList: ParsedEmailPersonnel[] = [];
  const seenNames = new Set<string>();

  const pushPerson = (name: string, roleOrOffice: string) => {
    const cleanName = cleanLine(name).replace(/^[\d.)\-•*\s]+/, '').replace(/[.,;:]+$/, '').trim();
    if (cleanName.length < 3 || cleanName.length > 60) return;
    if (/^(subject|date|time|drn|office|remarks|regards|thank|sincerely|good\s+day|dear|attachment|san\s+juan|la\s+union|pangasinan|ilocos)/i.test(cleanName)) {
      return;
    }
    const key = cleanName.toLowerCase();
    if (seenNames.has(key)) return;
    seenNames.add(key);
    concernedStaffList.push({
      id: `ep_${concernedStaffList.length + 1}`,
      name: cleanName,
      roleOrOffice: cleanLine(roleOrOffice),
    });
  };

  // Explicit Concerned Staff line (inline only)
  const explicitStaffMatch = normalizedRaw.match(
    /(?:^|\n)[ \t]*(?:Concerned[ \t]+Staff|Personnel|Employee(?:s)?|Staff[ \t]+Involved|Name(?:s)?)[ \t]*[:\-][ \t]*([^\n]+)/i
  );
  if (explicitStaffMatch) {
    const parts = explicitStaffMatch[1].split(/[;/]+|\band\b/i);
    for (const part of parts) {
      const roleSplit = part.split(/\s*[-–—,]\s*/);
      if (roleSplit[0].trim().length >= 3) {
        pushPerson(roleSplit[0], roleSplit.slice(1).join(' - ') || 'Mentioned in Staff Field');
      }
    }
  }

  // Numbered / bulleted names in body
  const bulletNameMatches = normalizedRaw.matchAll(
    /(?:^|\n)[ \t]*(?:\d+[.)]|[•\-*])[ \t]*((?:Mr\.|Ms\.|Mrs\.|Engr\.|Atty\.|Dr\.)?[ \t]*[A-Z][a-zA-ZñÑ'-]+(?:[ \t]+(?:[A-Z]\.?|[a-z]{2,4}))?[ \t]+[A-Z][a-zA-ZñÑ'-]+(?:[ \t]+[A-Z][a-zA-ZñÑ'-]+)?)(?:[ \t]*[-–—,/(][ \t]*([^\n)]+)\)?)?/g
  );
  for (const m of bulletNameMatches) {
    pushPerson(m[1], m[2] || 'Listed Personnel');
  }

  // Inline honorific names (e.g., "Ms. Modesta L. Baguingan, SWO III", "Mr. Roel R. Lazo")
  const honorificMatches = normalizedRaw.matchAll(
    /\b((?:Mr|Ms|Mrs|Engr|Atty|Dr)\.[ \t]+[A-Z][a-zA-ZñÑ'-]+(?:[ \t]+(?:[A-Z]\.?|Dela|De|Los|Las|San))?[ \t]+[A-Z][a-zA-ZñÑ'-]+(?:[ \t]+[A-Z][a-zA-ZñÑ'-]+)?)(?:,[ \t]*([A-Za-z0-9\s/.-]{2,35}?)(?=[,.]|\band\b|\bto\b|\bon\b|\bunder\b|\n|$))?/g
  );
  for (const m of honorificMatches) {
    pushPerson(m[1], m[2] || 'Mentioned in Email');
  }

  // Inline un-honorific "<Phrase> of [Full Name], [Position/Division]" in headerless messages
  if (concernedStaffList.length === 0) {
    const ofPersonMatch = normalizedRaw.matchAll(
      /\b(?:of|for)[ \t]+([A-Z][a-zA-ZñÑ'-]+(?:[ \t]+(?:[A-Z]\.?|Dela|De|Los))?[ \t]+[A-Z][a-zA-ZñÑ'-]+(?:[ \t]+[A-Z][a-zA-ZñÑ'-]+)?)[ \t]*,[ \t]*([A-Za-z][A-Za-z0-9\s/.-]{2,40}?)(?=[.,\n]|$)/g
    );
    for (const m of ofPersonMatch) {
      pushPerson(m[1], m[2]);
    }
  }

  const concernedStaffText =
    concernedStaffList.length > 0
      ? concernedStaffList.map((p) => p.name).join(', ')
      : senderName || '';

  // 6. Offices (Concerned Office & Originating Office)
  let concernedOffice = '';
  const concernedOfficeMatch = normalizedRaw.match(
    /(?:^|\n)[ \t]*(?:Concerned[ \t]+Office|Concerned[ \t]+Division|Destination[ \t]+Office|Office[ \t]+Concerned)[ \t]*[:\-][ \t]*([^\n]+)/i
  );
  if (concernedOfficeMatch) {
    concernedOffice = cleanLine(concernedOfficeMatch[1]);
  }

  let originatingOffice = '';
  const origOfficeMatch = normalizedRaw.match(
    /(?:^|\n)[ \t]*(?:Originating[ \t]+Office|Source[ \t]+Office|Requesting[ \t]+Office|Issued[ \t]+by|Division\/Section|Unit\/Office)[ \t]*[:\-][ \t]*([^\n]+)/i
  );
  if (origOfficeMatch) {
    originatingOffice = cleanLine(origOfficeMatch[1]);
  }

  // Infer offices from known DSWD/agency acronyms if missing
  const matchedOffices = Array.from(
    new Set(
      Array.from(normalizedRaw.matchAll(KNOWN_OFFICES_REGEX))
        .map((m) => cleanLine(m[0]))
        .filter((o) => !/^RAMS$/i.test(o))
    )
  );
  if (!originatingOffice && matchedOffices.length > 0) {
    originatingOffice = matchedOffices[0];
  }
  if (!concernedOffice && matchedOffices.length > 0) {
    concernedOffice = matchedOffices.length > 1 ? matchedOffices[1] : matchedOffices[0];
  }

  // 7. Venue, Effective Dates, Attachments, Remarks, Pages
  let venue = '';
  const venueMatch = normalizedRaw.match(/(?:^|\n)[ \t]*(?:Venue|Location|Place(?:[ \t]+of[ \t]+Travel)?|Station)[ \t]*[:\-][ \t]*([^\n]+)/i);
  if (venueMatch) {
    venue = cleanLine(venueMatch[1]);
  } else {
    const inlineVenues = normalizedRaw.matchAll(/\b(?:at|to)[ \t]+([A-Z][A-Za-z0-9\s,.-]{3,55}?)(?=[ \t]+(?:on|from|for|effective|under)\b|[.;\n]|$)/g);
    for (const m of inlineVenues) {
      const candidate = cleanLine(m[1]);
      if (!/^(?:travel|render|process|issue|assign|check|inform|request|attend)\b/i.test(candidate)) {
        venue = candidate;
        break;
      }
    }
  }

  let effectiveDates = '';
  const effMatch = normalizedRaw.match(
    /(?:^|\n)[ \t]*(?:Travel[ \t]+Date(?:s)?|Inclusive[ \t]+Date(?:s)?|Effective[ \t]+Date(?:s)?|Schedule|Date[ \t]+of[ \t]+(?:Travel|Activity|Event))[ \t]*[:\-][ \t]*([^\n]+)/i
  );
  if (effMatch) {
    effectiveDates = cleanLine(effMatch[1]);
  } else {
    const inlineEff = normalizedRaw.match(
      /\b(?:on|effective|from)[ \t]+((?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+\d{1,2}(?:\s*[-–to]+\s*(?:[A-Za-z]+\s+)?\d{1,2})?,?\s+\d{4}|\d{1,2}(?:\s*[-–]\s*\d{1,2})?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})/i
    );
    if (inlineEff) {
      effectiveDates = cleanLine(inlineEff[1]);
    }
  }

  const attachments: string[] = [];
  const attMatches = normalizedRaw.matchAll(/([A-Za-z0-9_.\-\s()]+\.(?:pdf|docx?|xlsx?|png|jpe?g))/gi);
  for (const m of attMatches) {
    const file = cleanLine(m[1]);
    if (file && !attachments.includes(file)) {
      attachments.push(file);
    }
  }

  let remarks = '';
  const remarksMatch = normalizedRaw.match(/(?:^|\n)[ \t]*(?:Remarks?|Note(?:s)?|Instruction(?:s)?)[ \t]*[:\-][ \t]*([^\n]+)/i);
  if (remarksMatch) {
    remarks = cleanLine(remarksMatch[1]);
  }

  let pageCount = '';
  const pageMatch = normalizedRaw.match(/(?:No\.?\s*of\s*pages?|Pages?)\s*[:\-]?\s*(\d{1,3})\b/i);
  if (pageMatch) {
    pageCount = pageMatch[1];
  } else {
    const inlinePageMatch = normalizedRaw.match(/\b(\d{1,3})\s+pages?\b/i);
    if (inlinePageMatch) {
      pageCount = inlinePageMatch[1];
    }
  }

  // 8. Description / Body Narrative (strip header lines & signature greetings)
  const bodyLines = lines.filter((line) => {
    if (!line) return false;
    if (/^(?:From|Sender|To|Cc|Bcc|Date|Sent|Subject)\s*:/i.test(line)) return false;
    if (/^(?:Good\s+(?:day|morning|afternoon|evening)|Dear\s+|Hi\s+|Hello\b|Respectfully|Sincerely|Thanks|Thank\s+you|Best\s+regards)/i.test(line)) {
      return false;
    }
    if (/^[-_=]{3,}$/.test(line)) return false;
    return true;
  });

  const descriptionSource = bodyLines.join(' ').replace(/\s+/g, ' ').trim() || cleanLine(normalizedRaw);
  const description =
    descriptionSource.length > 280
      ? `${descriptionSource.slice(0, 277).trim()}...`
      : descriptionSource;

  return {
    rawText: rawInput,
    senderName,
    senderEmail,
    recipients,
    cc,
    emailDate,
    emailTime,
    emailSubject,
    docType,
    dateOfRso,
    drn,
    controlNo,
    seriesYear,
    subject: subject ? toSentenceCase(subject) : '',
    description,
    concernedStaffList,
    concernedStaffText,
    concernedOffice,
    originatingOffice,
    effectiveDates,
    venue,
    attachments,
    remarks,
    pageCount,
  };
}

export type ReplyTemplateMode = 'ack_done' | 'ack_received' | 'done_release';

export function generateRsoReplyEmail(params: {
  mode: ReplyTemplateMode;
  recipientName?: string;
  originalEmailSubject?: string;
  docType: GovernmentDocType;
  controlNo: string;
  seriesYear: string;
  subject: string;
  drn?: string;
  processedFilename?: string;
  ramsStaffName?: string;
  customRemarks?: string;
}): { replySubject: string; replyBody: string } {
  const greetingName = params.recipientName?.trim()
    ? params.recipientName.trim()
    : 'Sir/Ma’am';

  const baseSubj =
    params.originalEmailSubject?.trim() ||
    `${params.docType} ${params.controlNo} s. ${params.seriesYear} - ${params.subject || 'Official Issuance'}`;
  const replySubject = /^re:/i.test(baseSubj) ? baseSubj : `Re: ${baseSubj}`;

  const docDescriptor = `${params.docType} No. ${params.controlNo}, Series of ${params.seriesYear}`;
  const drnLine = params.drn?.trim() ? `\nDRN: ${params.drn.trim()}` : '';
  const fileLine = params.processedFilename?.trim()
    ? `\nProcessed File: ${params.processedFilename.trim()}`
    : '';
  const remarksLine = params.customRemarks?.trim()
    ? `\nRemarks: ${params.customRemarks.trim()}`
    : '';
  const staffFooter = params.ramsStaffName?.trim()
    ? `\n${params.ramsStaffName.trim()}\nRAMS Staff / Records and Archives Management Section`
    : `\nRAMS Staff\nRecords and Archives Management Section`;

  if (params.mode === 'ack_received') {
    return {
      replySubject,
      replyBody: `Good day, ${greetingName}!

This is to acknowledge receipt of your email and the attached request for processing.

Document Details:
Issuance Type & No.: ${docDescriptor}
Subject: ${params.subject || 'Official Issuance'}${drnLine}${remarksLine}

Your request has been logged and queued for numbering and processing. We will send an update once completed.

Thank you.

Best regards,${staffFooter}`,
    };
  }

  if (params.mode === 'done_release') {
    return {
      replySubject,
      replyBody: `Good day, ${greetingName}!

Please be informed that the processing and numbering of ${docDescriptor} ("${params.subject || 'Official Issuance'}") is now DONE and ready for release.${drnLine}${fileLine}${remarksLine}

Kindly confirm receipt or coordinate with RAMS for the signed/stamped copy.

Thank you.

Best regards,${staffFooter}`,
    };
  }

  // Default: 'ack_done' — Acknowledge Email & Done Processing of the RSO
  return {
    replySubject,
    replyBody: `Good day, ${greetingName}!

This is to acknowledge receipt of your email and to inform you that the processing and stamping of the ${docDescriptor} is now DONE.

Summary of Processed Issuance:
- Document Type & Control No.: ${docDescriptor}
- Subject: ${params.subject || 'Official Issuance'}${drnLine}${fileLine}${remarksLine}

Please find the processed/stamped document for your reference, filing, and appropriate action.

Thank you.

Respectfully,${staffFooter}`,
  };
}
