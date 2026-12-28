import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import { cleanSyllabusText, parseVocationalSyllabusText } from '../../shared/syllabusTextParser.js';
import type { ParsedVocationalSyllabus } from '../../shared/types.js';

export { cleanSyllabusText, parseVocationalSyllabusText };

export interface ExtractedSyllabusResult {
  totalPages: number;
  rawText: string;
  parsed: ParsedVocationalSyllabus;
}

const MAX_TEXT_CHARS = 16000;

export async function extractSyllabusFromFile(
  buffer: Buffer,
  filename: string,
  mimetype = ''
): Promise<ExtractedSyllabusResult> {
  if (!buffer || buffer.length === 0) {
    throw new Error('ไฟล์ที่อัปโหลดว่างเปล่า');
  }

  const lower = filename.toLowerCase();
  const isPdf =
    lower.endsWith('.pdf') ||
    mimetype === 'application/pdf' ||
    buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const isDocx =
    lower.endsWith('.docx') ||
    mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const isTxt = lower.endsWith('.txt') || mimetype.startsWith('text/');

  let rawText = '';
  let totalPages = 1;

  if (isPdf) {
    const header = buffer.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      throw new Error('ไฟล์ PDF ไม่ถูกต้อง');
    }
    const res = await extractText(new Uint8Array(buffer), { mergePages: true });
    rawText = res.text ?? '';
    totalPages = res.totalPages;
  } else if (isDocx) {
    const res = await mammoth.extractRawText({ buffer });
    rawText = res.value ?? '';
  } else if (isTxt) {
    rawText = buffer.toString('utf8');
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
