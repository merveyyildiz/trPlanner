// ADR 0017: notes are plain text; links and phone numbers are made tappable by this detector. It
// never changes the text: concatenating every segment's `value` gives back the input exactly.

export type LinkSegment =
  | { type: 'text'; value: string }
  | { type: 'url'; value: string }
  | { type: 'phone'; value: string };

const URL_PATTERN = /https?:\/\/[^\s<>"]+/gi;

// Candidate phone: optional +, then digit groups joined by single separators (space . - or a
// parenthesised group). Validated further in `isPhone`.
const PHONE_PATTERN = /(?<![\w+])\+?\(?\d[\d\s().-]{5,}\d(?![\w])/g;

const TRAILING_PUNCTUATION = new Set(['.', ',', ';', ':', '!', '?', "'", '"', '*']);

// Sentence punctuation after a URL is not part of it; a closing bracket is only dropped when it
// has no opening partner inside the URL ("(see https://a.com)" vs wikipedia ".../Foo_(bar)").
function trimUrl(raw: string): string {
  let end = raw.length;
  while (end > 0) {
    const ch = raw.charAt(end - 1);
    if (TRAILING_PUNCTUATION.has(ch)) {
      end -= 1;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      const open = ch === ')' ? '(' : ch === ']' ? '[' : '{';
      const body = raw.slice(0, end);
      const opens = body.split(open).length - 1;
      const closes = body.split(ch).length - 1;
      if (closes > opens) end -= 1;
      else break;
    } else {
      break;
    }
  }
  return raw.slice(0, end);
}

const DATE_LIKE = /\d{4}-\d{2}-\d{2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/;
const TIME_LIKE = /\d{1,2}:\d{2}/;

function isPhone(candidate: string, following: string): boolean {
  // "2026-05-12 14:30": the candidate stops right before ":30", so look at what follows.
  if (/^:\d/.test(following)) return false;
  if (DATE_LIKE.test(candidate) || TIME_LIKE.test(candidate)) return false;
  const digits = candidate.replace(/\D/g, '');
  if (digits.length > 15) return false;
  const plus = candidate.startsWith('+');
  // International "+90 212 ..." needs 8+ digits; without + we need a national number (10+ digits)
  // so short numbers, years and prices never match.
  if (plus) return digits.length >= 8;
  const separated = /[\s().-]/.test(candidate);
  if (separated) return digits.length >= 10;
  // Unseparated: only national numbers with a trunk 0 ("05321234567"); a bare 12-digit booking
  // reference must stay text.
  return digits.startsWith('0') && digits.length >= 10 && digits.length <= 11;
}

function phoneSegments(text: string): LinkSegment[] {
  const out: LinkSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(PHONE_PATTERN)) {
    const start = match.index;
    const trimmed = match[0].replace(/[\s.-]+$/, '');
    const end = start + trimmed.length;
    if (!isPhone(trimmed, text.slice(end))) continue;
    if (start > last) out.push({ type: 'text', value: text.slice(last, start) });
    out.push({ type: 'phone', value: trimmed });
    last = end;
  }
  if (last < text.length) out.push({ type: 'text', value: text.slice(last) });
  return out;
}

/** Splits note text into text / url / phone segments (http and https URLs only). */
export function linkify(text: string): LinkSegment[] {
  const out: LinkSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const value = trimUrl(match[0]);
    // Bare "https://" with nothing after it is not a link.
    if (value.replace(/^https?:\/\//i, '').length === 0) continue;
    if (match.index > last) out.push(...phoneSegments(text.slice(last, match.index)));
    out.push({ type: 'url', value });
    last = match.index + value.length;
  }
  if (last < text.length) out.push(...phoneSegments(text.slice(last)));
  return mergeText(out);
}

function mergeText(segments: LinkSegment[]): LinkSegment[] {
  const merged: LinkSegment[] = [];
  for (const seg of segments) {
    const prev = merged[merged.length - 1];
    if (seg.type === 'text' && prev?.type === 'text') {
      merged[merged.length - 1] = { type: 'text', value: prev.value + seg.value };
    } else if (seg.value.length > 0) {
      merged.push(seg);
    }
  }
  return merged;
}

/** `tel:` target for a detected phone: digits with a single leading + kept. */
export function phoneToTel(value: string): string {
  const digits = value.replace(/\D/g, '');
  return value.trimStart().startsWith('+') ? `+${digits}` : digits;
}
