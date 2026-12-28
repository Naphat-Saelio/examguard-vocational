import { selectVocationalQuestions } from './vocationalBank.js';
import type {
  AIProvider,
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

export interface AIProviderConfig {
  provider: AIProvider;
  apiKey: string;
  model: string;
  baseUrl: string;
}

export type RawAIFetcher = (prompt: string) => Promise<string>;

const VALID_CHOICES: ChoiceKey[] = ['A', 'B', 'C', 'D'];
const VALID_DIFF: QuestionDifficulty[] = ['easy', 'medium', 'hard', 'applied'];
const BATCH_MAX_SIZE = 12;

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

export interface PromptOptions {
  excludeQuestions?: string[];
  batchInfo?: { index: number; total: number };
}

export function buildPrompt(
  input: GenerateExamInput,
  targetDiffs: QuestionDifficulty[],
  options: PromptOptions = {}
): string {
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

  const excludeBlock =
    options.excludeQuestions && options.excludeQuestions.length > 0
      ? [
          '',
          'ห้ามสร้างโจทย์ซ้ำหรือเนื้อหาซ้ำซ้อนกับคำถามที่มีอยู่แล้วต่อไปนี้:',
          ...options.excludeQuestions.slice(-30).map((q, i) => `${i + 1}. ${q.slice(0, 120)}`),
        ].join('\n')
      : '';

  const batchHint =
    options.batchInfo && options.batchInfo.total > 1
      ? ` (ชุดย่อยที่ ${options.batchInfo.index}/${options.batchInfo.total} — กรุณากระจายหัวข้อย่อยไม่ให้ซ้ำกับชุดอื่นและสร้างให้ครบ ${targetDiffs.length} ข้อพอดี)`
      : '';

  return [
    'คุณคืออาจารย์อาชีวศึกษาผู้เชี่ยวชาญการออกข้อสอบวัดสมรรถนะและผลสัมฤทธิ์มาตรฐานประเทศไทย (ปวช./ปวส./มัธยม)',
    `จงสร้างข้อสอบปรนัย 4 ตัวเลือก รวมทั้งหมด ${targetDiffs.length} ข้อพอดี ห้ามขาดหรือเกิน เป็นภาษาไทย (ยกเว้นศัพท์เทคนิคหรือรายวิชาภาษาต่างประเทศ)${batchHint}`,
    `รายวิชา: ${input.subjectName}`,
    `หัวเรื่อง: ${input.title}`,
    `คำอธิบายรายวิชา / สมรรถนะ / วัตถุประสงค์:\n${input.objectives || 'วัดความเข้าใจและการประยุกต์ใช้งานจริงในหัวเรื่องที่กำหนด'}`,
    `สัดส่วนระดับความยากและลักษณะข้อสอบที่ต้องสร้างให้ครบตามจำนวน (รวมต้องเท่ากับ ${targetDiffs.length} ข้อเป๊ะ):\n${breakdownDesc}`,
    input.appliedMode
      ? 'โหมดประยุกต์พิเศษ: ขอให้ทุกข้อเน้นโจทย์สถานการณ์ปฏิบัติงานจริงในสถานประกอบการหรือห้องปฏิบัติการอาชีวะ (Case Study) หลีกเลี่ยงคำถามท่องจำตรงตัว'
      : '',
    input.extraPrompt ? `คำแนะนำเพิ่มเติมจากครู: ${input.extraPrompt}` : '',
    excludeBlock,
    '',
    'กติกาคุณภาพของโจทย์และตัวเลือก 4 ข้อ (สำคัญมาก):',
    '1. ห้ามสร้างคำถามลอยๆ ที่ถามถึงคำว่า "วัตถุประสงค์" หรือ "สมรรถนะ" ให้ถามเนื้อหาวิชาชีพจริงตามคำอธิบายรายวิชาโดยตรง (เช่น หากวิชามีคำว่า SQL ให้เขียนโจทย์คำสั่ง SQL เช่น SELECT, WHERE, JOIN, GROUP BY, HAVING, COUNT จริงๆ; หากมีความปลอดภัยข้อมูล ให้ถามเรื่อง SQL Injection, Encryption, Masking, Access Control, PDPA; หากมี Unstructured Data ให้ถามเรื่อง JSON/Log/NoSQL)',
    '2. ตัวเลือกทั้ง 4 ข้อ (choice_a, choice_b, choice_c, choice_d) ต้องมีความยาวตัวอักษร จำนวนคำ และโครงสร้างประโยคพอๆ กัน (ต่างกันไม่เกิน ±25%) ห้ามทำให้คำตอบที่ถูกยาวหรือละเอียดกว่าตัวลวงจนนักเรียนเดาได้',
    '3. ตัวลวงทุกข้อต้องสมเหตุสมผลในเชิงวิชาชีพ/วิชาการ ห้ามใช้ตัวเลือกแบบ "ถูกทุกข้อ" หรือ "ไม่มีข้อใดถูก"',
    '4. กระจายตำแหน่งคำตอบที่ถูกต้อง (A, B, C, D) อย่างสมดุลไม่ซ้ำติดกัน',
    '5. ระบุ field "difficulty" ของแต่ละข้อให้ตรงตามสัดส่วน ("easy" | "medium" | "hard" | "applied") และตรวจสอบให้จำนวนสมาชิกใน array "questions" เท่ากับ ' +
      targetDiffs.length +
      ' ข้อ',
    '',
    `ข้อกำหนดรูปแบบผลลัพธ์: ตอบกลับเป็น JSON object เท่านั้น โดยมี key ชื่อ "questions" เป็น array ขนาด ${targetDiffs.length} ข้อ:`,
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

export function splitTargetDiffsIntoBatches(
  targetDiffs: QuestionDifficulty[],
  maxPerBatch = BATCH_MAX_SIZE
): QuestionDifficulty[][] {
  if (targetDiffs.length <= maxPerBatch) {
    return [targetDiffs];
  }
  const numBatches = Math.ceil(targetDiffs.length / maxPerBatch);
  const batches: QuestionDifficulty[][] = Array.from({ length: numBatches }, () => []);
  // Distribute round-robin so each batch gets a balanced mix of difficulties
  targetDiffs.forEach((diff, idx) => {
    batches[idx % numBatches].push(diff);
  });
  return batches.filter((b) => b.length > 0);
}

function normalizeQuestionKey(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

function countByDiff(diffs: readonly QuestionDifficulty[]): Record<QuestionDifficulty, number> {
  const map: Record<QuestionDifficulty, number> = { easy: 0, medium: 0, hard: 0, applied: 0 };
  for (const d of diffs) {
    map[d]++;
  }
  return map;
}

function diffCountsToList(counts: Record<QuestionDifficulty, number>): QuestionDifficulty[] {
  const out: QuestionDifficulty[] = [];
  for (const diff of VALID_DIFF) {
    for (let i = 0; i < counts[diff]; i++) {
      out.push(diff);
    }
  }
  return out;
}

export async function callGemini(apiKey: string, model: string, prompt: string): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const payload = JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.6,
      maxOutputTokens: 8192,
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

/**
 * Generates exam questions in balanced parallel batches, deduplicates stems,
 * issues up to 2 AI top-up passes for any missing difficulty quotas, and fills
 * any rare residual gap from the curated vocational bank so exact counts hold.
 */
export async function generateQuestionsOrchestrated(
  cfg: AIProviderConfig,
  input: GenerateExamInput,
  customFetcher?: RawAIFetcher
): Promise<GenerateExamResult> {
  const targetDiffs = buildDifficultyList(input);
  const safeCount = targetDiffs.length;
  const normalizedInput: GenerateExamInput = {
    ...input,
    count: safeCount,
  };

  if (!customFetcher && (cfg.provider === 'demo' || !cfg.apiKey)) {
    return {
      mode: 'demo',
      warning:
        'กำลังใช้โหมดคลังข้อสอบออฟไลน์ (ดึงโจทย์ตามคำสำคัญจากคำอธิบายรายวิชา) — หากต้องการให้ AI เจนโจทย์สดไม่ซ้ำไม่จำกัด กรุณาใส่ Gemini หรือ OpenAI API Key ด้านบน',
      questions: generateDemoQuestions(normalizedInput),
    };
  }

  const runPrompt: RawAIFetcher =
    customFetcher ??
    ((prompt) =>
      cfg.provider === 'openai'
        ? callOpenAI(cfg.apiKey, cfg.baseUrl, cfg.model, prompt)
        : callGemini(cfg.apiKey, cfg.model, prompt));

  const remainingQuota = countByDiff(targetDiffs);
  const accepted: QuestionTeacher[] = [];
  const seenKeys = new Set<string>();
  const spilloverPool: QuestionTeacher[] = [];

  const absorbCandidates = (candidates: QuestionTeacher[]): void => {
    for (const candidate of candidates) {
      if (accepted.length >= safeCount) break;
      const key = normalizeQuestionKey(candidate.question_text);
      if (!key || seenKeys.has(key)) continue;

      if (remainingQuota[candidate.difficulty] > 0) {
        seenKeys.add(key);
        remainingQuota[candidate.difficulty]--;
        accepted.push(candidate);
      } else {
        spilloverPool.push(candidate);
      }
    }
  };

  try {
    // Stage 1: Parallel chunked generation (<= 12 questions per LLM call)
    const batches = splitTargetDiffsIntoBatches(targetDiffs, BATCH_MAX_SIZE);
    const batchResults = await Promise.allSettled(
      batches.map(async (batchDiffs, idx) => {
        const prompt = buildPrompt(normalizedInput, batchDiffs, {
          batchInfo: { index: idx + 1, total: batches.length },
        });
        const raw = await runPrompt(prompt);
        return normalizeAIQuestions(raw, normalizedInput.difficulty);
      })
    );

    let firstError: unknown = null;
    let succeededBatches = 0;
    for (const res of batchResults) {
      if (res.status === 'fulfilled') {
        succeededBatches++;
        absorbCandidates(res.value);
      } else if (!firstError) {
        firstError = res.reason;
      }
    }

    if (succeededBatches === 0 && firstError) {
      throw firstError;
    }

    // Stage 2: Automatic AI top-up for any missing difficulty quotas (up to 2 rounds)
    for (let topUpRound = 0; topUpRound < 2; topUpRound++) {
      const missingDiffs = diffCountsToList(remainingQuota);
      if (missingDiffs.length === 0) break;

      const topUpBatches = splitTargetDiffsIntoBatches(missingDiffs, BATCH_MAX_SIZE);
      const excludeTexts = accepted.map((q) => q.question_text);
      const topUpResults = await Promise.allSettled(
        topUpBatches.map(async (chunk, idx) => {
          const prompt = buildPrompt(normalizedInput, chunk, {
            excludeQuestions: excludeTexts,
            batchInfo: { index: idx + 1, total: topUpBatches.length },
          });
          const raw = await runPrompt(prompt);
          return normalizeAIQuestions(raw, normalizedInput.difficulty);
        })
      );

      for (const res of topUpResults) {
        if (res.status === 'fulfilled') {
          absorbCandidates(res.value);
        }
      }
    }

    // Stage 3a: Reuse non-duplicate spillover AI questions if exact difficulty label differed slightly
    if (accepted.length < safeCount && spilloverPool.length > 0) {
      const missingList = diffCountsToList(remainingQuota);
      for (const candidate of spilloverPool) {
        if (accepted.length >= safeCount || missingList.length === 0) break;
        const key = normalizeQuestionKey(candidate.question_text);
        if (!key || seenKeys.has(key)) continue;
        const assignedDiff = missingList.shift()!;
        seenKeys.add(key);
        remainingQuota[assignedDiff]--;
        accepted.push({ ...candidate, difficulty: assignedDiff });
      }
    }

    // Stage 3b: Guarantee exact count via curated vocational bank if AI still fell short
    let fallbackAdded = 0;
    const finalMissing = diffCountsToList(remainingQuota);
    if (finalMissing.length > 0) {
      const bankFill = selectVocationalQuestions(
        {
          subjectName: normalizedInput.subjectName,
          title: normalizedInput.title,
          objectives: normalizedInput.objectives,
          extraPrompt: normalizedInput.extraPrompt,
          appliedMode: normalizedInput.appliedMode,
        },
        finalMissing
      );
      for (const q of bankFill) {
        if (accepted.length >= safeCount) break;
        const key = normalizeQuestionKey(q.question_text);
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        accepted.push(q);
        fallbackAdded++;
      }
    }

    const ordered = accepted.slice(0, safeCount).map((q, idx) => ({
      ...q,
      order_index: idx + 1,
    }));

    const resultMode = cfg.provider === 'demo' ? 'gemini' : cfg.provider;
    return {
      mode: resultMode,
      ...(fallbackAdded > 0
        ? {
            warning: `AI สร้างได้ ${ordered.length - fallbackAdded} ข้อ จึงเติมอีก ${fallbackAdded} ข้อจากคลังข้อสอบอาชีวะให้ครบ ${ordered.length} ข้ออัตโนมัติ`,
          }
        : {}),
      questions: ordered,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'AI generation failed';
    throw new Error(`เรียกใช้ AI (${cfg.provider}) ไม่สำเร็จ: ${msg}`);
  }
}
