import { selectVocationalQuestions } from './vocationalBank.js';
import type {
  ChoiceKey,
  DifficultyBreakdown,
  DifficultyLevel,
  QuestionDifficulty,
  QuestionTeacher,
} from './types.js';

export interface GenerateExamInput {
  subjectName: string;
  title: string;
  objectives: string;
  count: number;
  difficulty: DifficultyLevel;
  difficultyBreakdown?: DifficultyBreakdown;
  appliedMode?: boolean;
  extraPrompt?: string;
}

export interface GenerateExamResult {
  mode: 'gemini' | 'openai' | 'demo';
  warning?: string;
  questions: QuestionTeacher[];
}

const VALID_CHOICES: ChoiceKey[] = ['A', 'B', 'C', 'D'];
const VALID_DIFF: QuestionDifficulty[] = ['easy', 'medium', 'hard', 'applied'];

export function buildDifficultyList(input: GenerateExamInput): QuestionDifficulty[] {
  const b = input.difficultyBreakdown;
  if (b) {
    const list: QuestionDifficulty[] = [];
    for (let i = 0; i < Math.max(0, Math.min(50, Math.round(b.easy || 0))); i++) list.push('easy');
    for (let i = 0; i < Math.max(0, Math.min(50, Math.round(b.medium || 0))); i++) list.push('medium');
    for (let i = 0; i < Math.max(0, Math.min(50, Math.round(b.hard || 0))); i++) list.push('hard');
    for (let i = 0; i < Math.max(0, Math.min(50, Math.round(b.applied || 0))); i++) list.push('applied');
    if (list.length > 0) return list.slice(0, 50);
  }
  const safeCount = Math.max(1, Math.min(50, Math.round(input.count || 5)));
  const cycle: QuestionDifficulty[] =
    input.difficulty === 'mixed' ? ['easy', 'medium', 'hard'] : [input.difficulty];
  return Array.from({ length: safeCount }, (_, i) => cycle[i % cycle.length]);
}

export function buildPrompt(input: GenerateExamInput, targetDiffs: QuestionDifficulty[]): string {
  const counts = {
    easy: targetDiffs.filter((d) => d === 'easy').length,
    medium: targetDiffs.filter((d) => d === 'medium').length,
    hard: targetDiffs.filter((d) => d === 'hard').length,
    applied: targetDiffs.filter((d) => d === 'applied').length,
  };
  const breakdownDesc = [
    counts.easy > 0 ? `- ระดับง่าย (easy: ความจำ/ความเข้าใจพื้นฐาน) จำนวน ${counts.easy} ข้อ` : '',
    counts.medium > 0 ? `- ระดับปานกลาง (medium: วิเคราะห์/เปรียบเทียบ/อธิบายหลักการ) จำนวน ${counts.medium} ข้อ` : '',
    counts.hard > 0 ? `- ระดับยาก (hard: วิเคราะห์เชิงลึก/วินิจฉัยปัญหาซับซ้อน) จำนวน ${counts.hard} ข้อ` : '',
    counts.applied > 0
      ? `- แบบประยุกต์ (applied: สถานการณ์จำลองการปฏิบัติงานจริงสายอาชีวะ/Case Study) จำนวน ${counts.applied} ข้อ`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  return [
    'คุณคืออาจารย์อาชีวศึกษาผู้เชี่ยวชาญการออกข้อสอบวัดสมรรถนะและผลสัมฤทธิ์มาตรฐานประเทศไทย (ปวช./ปวส./มัธยม)',
    `จงสร้างข้อสอบปรนัย 4 ตัวเลือก รวมทั้งหมด ${targetDiffs.length} ข้อ เป็นภาษาไทย (ยกเว้นศัพท์เทคนิคหรือรายวิชาภาษาต่างประเทศ)`,
    `รายวิชา: ${input.subjectName}`,
    `หัวเรื่อง: ${input.title}`,
    `คำอธิบายรายวิชา / สมรรถนะ / วัตถุประสงค์:\n${input.objectives || 'วัดความเข้าใจและการประยุกต์ใช้งานจริงในหัวเรื่องที่กำหนด'}`,
    `สัดส่วนระดับความยากและลักษณะข้อสอบที่ต้องสร้างให้ครบตามจำนวน:\n${breakdownDesc}`,
    input.appliedMode
      ? 'โหมดประยุกต์พิเศษ: ขอให้ทุกข้อเน้นโจทย์สถานการณ์ปฏิบัติงานจริงในสถานประกอบการหรือห้องปฏิบัติการอาชีวะ (Case Study) หลีกเลี่ยงคำถามท่องจำตรงตัว'
      : '',
    input.extraPrompt ? `คำแนะนำเพิ่มเติมจากครู: ${input.extraPrompt}` : '',
    '',
    'กติกาคุณภาพของโจทย์และตัวเลือก 4 ข้อ (สำคัญมาก):',
    '1. ห้ามสร้างคำถามลอยๆ ที่ถามถึงคำว่า "วัตถุประสงค์" หรือ "สมรรถนะ" ให้ถามเนื้อหาวิชาชีพจริงตามคำอธิบายรายวิชาโดยตรง (เช่น หากวิชามีคำว่า SQL ให้เขียนโจทย์คำสั่ง SQL เช่น SELECT, WHERE, JOIN, GROUP BY, HAVING, COUNT จริงๆ; หากมีความปลอดภัยข้อมูล ให้ถามเรื่อง SQL Injection, Encryption, Masking, Access Control, PDPA; หากมี Unstructured Data ให้ถามเรื่อง JSON/Log/NoSQL)',
    '2. ตัวเลือกทั้ง 4 ข้อ (choice_a, choice_b, choice_c, choice_d) ต้องมีความยาวตัวอักษร จำนวนคำ และโครงสร้างประโยคพอๆ กัน (ต่างกันไม่เกิน ±25%) ห้ามทำให้คำตอบที่ถูกยาวหรือละเอียดกว่าตัวลวงจนนักเรียนเดาได้',
    '3. ตัวลวงทุกข้อต้องสมเหตุสมผลในเชิงวิชาชีพ/วิชาการ ห้ามใช้ตัวเลือกแบบ "ถูกทุกข้อ" หรือ "ไม่มีข้อใดถูก"',
    '4. กระจายตำแหน่งคำตอบที่ถูกต้อง (A, B, C, D) อย่างสมดุลไม่ซ้ำติดกัน',
    '5. ระบุ field "difficulty" ของแต่ละข้อให้ตรงตามสัดส่วน ("easy" | "medium" | "hard" | "applied")',
    '',
    'ข้อกำหนดรูปแบบผลลัพธ์: ตอบกลับเป็น JSON object เท่านั้น โดยมี key ชื่อ "questions" เป็น array ขนาดเท่ากับจำนวนข้อที่สั่ง:',
    '{',
    '  "questions": [',
    '    {',
    '      "question_text": "โจทย์คำถามชัดเจน ไม่คลุมเครือ",',
    '      "choice_a": "ตัวเลือก ก",',
    '      "choice_b": "ตัวเลือก ข",',
    '      "choice_c": "ตัวเลือก ค",',
    '      "choice_d": "ตัวเลือก ง",',
    '      "correct_choice": "A" | "B" | "C" | "D",',
    '      "explanation": "คำอธิบายเฉลยสั้นกระชับ",',
    '      "difficulty": "easy" | "medium" | "hard" | "applied"',
    '    }',
    '  ]',
    '}',
  ]
    .filter(Boolean)
    .join('\n');
}

export function normalizeAIQuestions(rawText: string, expectedDifficulty: DifficultyLevel): QuestionTeacher[] {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  const parsed = JSON.parse(cleaned) as { questions?: unknown[] } | unknown[];
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.questions) ? parsed.questions : [];
  if (list.length === 0) {
    throw new Error('AI ไม่ได้ส่งรายการข้อสอบกลับมา');
  }

  return list.map((item, idx) => {
    const q = (item ?? {}) as Record<string, unknown>;
    const rawChoices = Array.isArray(q.choices) ? q.choices : null;
    const choiceA = String(q.choice_a ?? rawChoices?.[0] ?? '').trim() || 'ตัวเลือก ก';
    const choiceB = String(q.choice_b ?? rawChoices?.[1] ?? '').trim() || 'ตัวเลือก ข';
    const choiceC = String(q.choice_c ?? rawChoices?.[2] ?? '').trim() || 'ตัวเลือก ค';
    const choiceD = String(q.choice_d ?? rawChoices?.[3] ?? '').trim() || 'ตัวเลือก ง';

    const rawCorrect = String(q.correct_choice ?? 'A').trim().toUpperCase() as ChoiceKey;
    const correctChoice: ChoiceKey = VALID_CHOICES.includes(rawCorrect) ? rawCorrect : 'A';

    const rawDiff = String(q.difficulty ?? '').trim().toLowerCase() as QuestionDifficulty;
    const fallbackDiff: QuestionDifficulty = expectedDifficulty === 'mixed' ? 'medium' : expectedDifficulty;
    const difficulty: QuestionDifficulty = VALID_DIFF.includes(rawDiff) ? rawDiff : fallbackDiff;

    return {
      order_index: idx + 1,
      question_text: String(q.question_text ?? q.question ?? `คำถามข้อที่ ${idx + 1}`).trim(),
      choice_a: choiceA,
      choice_b: choiceB,
      choice_c: choiceC,
      choice_d: choiceD,
      correct_choice: correctChoice,
      explanation: String(q.explanation ?? 'คำตอบที่ถูกต้องสอดคล้องกับวัตถุประสงค์รายวิชา').trim(),
      difficulty,
    };
  });
}

export async function callGemini(apiKey: string, model: string, prompt: string): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const payload = JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.6,
      responseMimeType: 'application/json',
    },
  });

  let lastStatus = 0;
  let lastErrText = '';
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: payload,
    });
    if (res.ok) {
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error('Gemini API returned empty response');
      return text;
    }

    lastStatus = res.status;
    lastErrText = await res.text();
    const isTransient = res.status === 429 || res.status === 500 || res.status === 502 || res.status === 503;
    if (!isTransient || attempt === maxAttempts) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 900));
  }

  throw new Error(`Gemini API error (${lastStatus}): ${lastErrText.slice(0, 200)}`);
}

export async function callOpenAI(
  apiKey: string,
  baseUrl: string,
  model: string,
  prompt: string
): Promise<string> {
  const cleanBase = (baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const res = await fetch(`${cleanBase}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.6,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'You are an expert Thai academic exam author. Always reply with valid JSON.' },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API error (${res.status}): ${errText.slice(0, 200)}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error('OpenAI API returned empty response');
  return text;
}

export function generateDemoQuestions(input: GenerateExamInput): QuestionTeacher[] {
  const targetDiffs = buildDifficultyList(input);
  return selectVocationalQuestions(
    {
      subjectName: input.subjectName,
      title: input.title,
      objectives: input.objectives,
      extraPrompt: input.extraPrompt,
      appliedMode: input.appliedMode,
    },
    targetDiffs
  );
}
