import { unzipSync } from 'fflate';
import { extractText } from 'unpdf';
import { cleanSyllabusText, parseVocationalSyllabusText } from '../shared/syllabusTextParser.js';
import type { ParsedVocationalSyllabus } from '../shared/types.js';

export interface ExtractedSyllabusResult {
  totalPages: number;
  rawText: string;
  parsed: ParsedVocationalSyllabus;
}

const MAX_TEXT_CHARS = 16000;
const textDecoder = new TextDecoder();

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

function extractDocxText(bytes: Uint8Array): string {
  const files = unzipSync(bytes);
  const docXml = files['word/document.xml'];
  if (!docXml) {
    throw new Error('ไฟล์ .docx ไม่สมบูรณ์ (ไม่พบ word/document.xml)');
  }
  const xml = textDecoder.decode(docXml);
  const withBreaks = xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<\/w:tc>/g, ' ')
    .replace(/<w:tab\b[^>]*\/>/g, ' ');
  const stripped = withBreaks.replace(/<[^>]+>/g, '');
  return decodeXmlEntities(stripped);
}

export async function extractSyllabusFromBytes(
  bytes: Uint8Array,
  filename: string,
  mimetype = ''
): Promise<ExtractedSyllabusResult> {
  if (!bytes || bytes.length === 0) {
    throw new Error('ไฟล์ที่อัปโหลดว่างเปล่า');
  }

  const lower = filename.toLowerCase();
  const headerAscii = textDecoder.decode(bytes.subarray(0, 5));
  const isPdf = lower.endsWith('.pdf') || mimetype === 'application/pdf' || headerAscii === '%PDF-';
  const isDocx =
    lower.endsWith('.docx') ||
    mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const isTxt = lower.endsWith('.txt') || mimetype.startsWith('text/');

  let rawText = '';
  let totalPages = 1;

  if (isPdf) {
    if (headerAscii !== '%PDF-') {
      throw new Error('ไฟล์ PDF ไม่ถูกต้อง');
    }
    const res = await extractText(bytes, { mergePages: true });
    rawText = res.text ?? '';
    totalPages = res.totalPages;
  } else if (isDocx) {
    rawText = extractDocxText(bytes);
  } else if (isTxt) {
    rawText = textDecoder.decode(bytes);
  } else {
    throw new Error('รองรับเฉพาะไฟล์ .pdf, .docx (Word) และ .txt เท่านั้น');
  }

  const cleaned = cleanSyllabusText(rawText);
  if (!cleaned) {
    throw new Error('ไม่พบข้อความในไฟล์ที่อัปโหลด (หากเป็นไฟล์สแกนรูปภาพ กรุณาใช้ข้อความหรือ PDF ที่มีข้อความ)');
  }

  const capped = cleaned.length > MAX_TEXT_CHARS ? `${cleaned.slice(0, MAX_TEXT_CHARS)}\n...` : cleaned;
  return {
    totalPages,
    rawText: capped,
    parsed: parseVocationalSyllabusText(capped),
  };
}
