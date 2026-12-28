import { extractText } from 'unpdf';

export interface ExtractedPdfResult {
  totalPages: number;
  text: string;
}

const MAX_EXTRACTED_CHARS = 12000;

export async function extractTextFromPdfBuffer(buffer: Buffer): Promise<ExtractedPdfResult> {
  if (!buffer || buffer.length === 0) {
    throw new Error('ไฟล์ PDF ว่างเปล่า');
  }

  const header = buffer.subarray(0, 5).toString('ascii');
  if (header !== '%PDF-') {
    throw new Error('ไฟล์ที่อัปโหลดไม่ใช่ไฟล์ PDF ที่ถูกต้อง');
  }

  const result = await extractText(new Uint8Array(buffer), { mergePages: true });
  const raw = result.text ?? '';

  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!cleaned) {
    throw new Error(
      'ไม่พบข้อความในไฟล์ PDF นี้ (อาจเป็นไฟล์สแกนรูปภาพ กรุณาคัดลอกข้อความมากรอกหรือใช้ PDF ที่มีข้อความ)'
    );
  }

  return {
    totalPages: result.totalPages,
    text: cleaned.length > MAX_EXTRACTED_CHARS ? `${cleaned.slice(0, MAX_EXTRACTED_CHARS)}\n...` : cleaned,
  };
}
