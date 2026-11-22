import {
  PRESET_FILENAME_SUBJECTS,
  sanitizeFilenamePart,
  toSentenceCase,
} from './filenameGenerator';

const STORAGE_KEY = 'docstamp_saved_custom_subjects_v1';
const MAX_CUSTOM_SUBJECTS = 30;

export function loadSavedCustomSubjects(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, MAX_CUSTOM_SUBJECTS);
  } catch {
    return [];
  }
}

export function saveCustomSubject(subject: string): {
  subjects: string[];
  added: boolean;
  normalized: string;
} {
  const cleaned = toSentenceCase(sanitizeFilenamePart(subject));
  const current = loadSavedCustomSubjects();

  if (!cleaned || cleaned.length < 2) {
    return { subjects: current, added: false, normalized: cleaned };
  }

  const lower = cleaned.toLowerCase();
  const isBuiltIn = PRESET_FILENAME_SUBJECTS.some(
    (preset) => preset.toLowerCase() === lower
  );
  if (isBuiltIn) {
    return { subjects: current, added: false, normalized: cleaned };
  }

  const filtered = current.filter((item) => item.toLowerCase() !== lower);
  const next = [cleaned, ...filtered].slice(0, MAX_CUSTOM_SUBJECTS);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('Could not save custom subject:', err);
  }

  return {
    subjects: next,
    added: !current.some((item) => item.toLowerCase() === lower),
    normalized: cleaned,
  };
}

export function removeSavedCustomSubject(subject: string): string[] {
  const lower = subject.trim().toLowerCase();
  const next = loadSavedCustomSubjects().filter(
    (item) => item.toLowerCase() !== lower
  );
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('Could not remove custom subject:', err);
  }
  return next;
}
