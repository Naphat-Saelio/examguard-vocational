import type { ParsedVocationalSyllabus } from './types.js';

export function cleanSyllabusText(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\(เว้นระยะอักษร\s*\d+\)(?:อักษร\s*\d+\))?/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseVocationalSyllabusText(inputText: string): ParsedVocationalSyllabus {
  const text = cleanSyllabusText(inputText);

  const levelMatch = text.match(
    /(ประกาศนียบัตรวิชาชีพชั้นสูง\s*\(ปวส\.\)|ประกาศนียบัตรวิชาชีพ\s*\(ปวช\.\)|ปวส\.|ปวช\.)/
  );
  const level = levelMatch ? levelMatch[1].replace(/\s+/g, ' ').trim() : '';

  const codeMatch = text.match(/(?:รหัสวิชา|รหัส)\s*[:：]?\s*([0-9]{4,5}-[0-9]{4}|[A-Za-zก-ฮ0-9-]{4,16})/);
  const subjectCode = codeMatch ? codeMatch[1].trim() : '';

  const nameMatch = text.match(/ชื่อวิชา\s*[:：]?\s*([^\n]+)/);
  let subjectName = nameMatch ? nameMatch[1].trim() : '';
  if (subjectName) {
    subjectName = subjectName.split(/\s+(?:ทฤษฎี|ปฏิบัติ|จำนวน)\b/)[0].trim();
  }

  const sectionMarkers: Array<{ key: keyof ParsedVocationalSyllabus; regex: RegExp }> = [
    { key: 'learning_outcomes', regex: /ผลลัพธ์การเรียนรู้ระดับรายวิชา|ผลลัพธ์การเรียนรู้/ },
    { key: 'objectives', regex: /จุดประสงค์รายวิชา(?:\s*เพื่อให้)?/ },
    { key: 'competencies', regex: /สมรรถนะรายวิชา/ },
    { key: 'course_description', regex: /คำอธิบายรายวิชา/ },
  ];

  const stopHeaders =
    /^(?:อ้างอิงมาตรฐาน|มาตรฐานคุณวุฒิ|ผลลัพธ์การเรียนรู้|จุดประสงค์รายวิชา|สมรรถนะรายวิชา|คำอธิบายรายวิชา|หัวข้อเรื่อง|หน่วยการเรียนรู้)/;

  const lines = text.split('\n').map((l) => l.trim());
  const sections: Record<'learning_outcomes' | 'objectives' | 'competencies' | 'course_description', string[]> = {
    learning_outcomes: [],
    objectives: [],
    competencies: [],
    course_description: [],
  };

  let currentSection: keyof typeof sections | null = null;

  for (const line of lines) {
    if (!line) continue;

    let matchedMarker: keyof typeof sections | null = null;
    for (const marker of sectionMarkers) {
      const m = line.match(new RegExp(`^(?:${marker.regex.source})\\s*[:：]?\\s*(.*)$`));
      if (m) {
        matchedMarker = marker.key as keyof typeof sections;
        const remainder = (m[1] ?? '').trim();
        currentSection = matchedMarker;
        if (remainder) {
          sections[currentSection].push(remainder);
        }
        break;
      }
    }
    if (matchedMarker) continue;

    if (stopHeaders.test(line)) {
      currentSection = null;
      continue;
    }

    if (currentSection) {
      sections[currentSection].push(line);
    }
  }

  return {
    level,
    subject_code: subjectCode,
    subject_name: subjectName,
    learning_outcomes: sections.learning_outcomes.join('\n').trim(),
    objectives: sections.objectives.join('\n').trim(),
    competencies: sections.competencies.join('\n').trim(),
    course_description: sections.course_description.join('\n').trim(),
  };
}
