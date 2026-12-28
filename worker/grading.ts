import type {
  AttemptStatus,
  ChoiceKey,
  QuestionDifficulty,
  QuestionStudent,
  StudentAnswerReview,
  StudentExamResult,
} from '../shared/types.js';
import type { WorkerEnv } from './http.js';

export const CHOICE_KEYS: ChoiceKey[] = ['A', 'B', 'C', 'D'];

export function shuffleArray<T>(items: readonly T[]): T[] {
  const copy = [...items];
  const buf = new Uint32Array(1);
  for (let i = copy.length - 1; i > 0; i--) {
    const limit = i + 1;
    const maxUnbiased = Math.floor(0x100000000 / limit) * limit;
    let rand = 0;
    do {
      crypto.getRandomValues(buf);
      rand = buf[0];
    } while (rand >= maxUnbiased);
    const j = rand % limit;
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export interface DbQuestionRow {
  id: number;
  exam_id: number;
  order_index: number;
  question_text: string;
  choice_a: string;
  choice_b: string;
  choice_c: string;
  choice_d: string;
  correct_choice: ChoiceKey;
  explanation: string;
  difficulty: QuestionDifficulty;
}

export function getChoiceText(q: DbQuestionRow, key: ChoiceKey): string {
  switch (key) {
    case 'A':
      return q.choice_a;
    case 'B':
      return q.choice_b;
    case 'C':
      return q.choice_c;
    case 'D':
      return q.choice_d;
  }
}

export function buildStudentQuestions(
  questions: DbQuestionRow[],
  questionOrderIds: number[],
  choiceOrderMap: Record<string, Record<ChoiceKey, ChoiceKey>>,
  savedAnswersMap: Map<number, ChoiceKey | null>
): QuestionStudent[] {
  const byId = new Map(questions.map((q) => [q.id, q]));

  return questionOrderIds
    .map((qId, idx) => {
      const q = byId.get(qId);
      if (!q) return null;
      const slotMap = choiceOrderMap[String(q.id)] ?? { A: 'A', B: 'B', C: 'C', D: 'D' };
      const savedCanonical = savedAnswersMap.get(q.id) ?? null;

      let selectedSlot: ChoiceKey | null = null;
      if (savedCanonical) {
        for (const slot of CHOICE_KEYS) {
          if (slotMap[slot] === savedCanonical) {
            selectedSlot = slot;
            break;
          }
        }
      }

      return {
        id: q.id,
        order_number: idx + 1,
        question_text: q.question_text,
        choices: CHOICE_KEYS.map((slot) => ({
          slot,
          text: getChoiceText(q, slotMap[slot]),
        })),
        selected_choice: selectedSlot,
      };
    })
    .filter((item): item is QuestionStudent => item !== null);
}

export async function finalizeAndGradeAttempt(
  env: WorkerEnv,
  attemptId: number,
  targetStatus: 'submitted' | 'auto_submitted' | 'locked'
): Promise<StudentExamResult> {
  const attempt = await env.DB.prepare('SELECT * FROM attempts WHERE id = ?')
    .bind(attemptId)
    .first<{
      id: number;
      exam_id: number;
      status: AttemptStatus;
      question_order_json: string;
      total_questions: number;
      violation_count: number;
      submitted_at: string | null;
    }>();

  if (!attempt) {
    throw new Error('Attempt not found');
  }

  const exam = await env.DB.prepare('SELECT * FROM exams WHERE id = ?')
    .bind(attempt.exam_id)
    .first<{
      id: number;
      show_score_to_student: number;
      show_answers_to_student: number;
    }>();
  if (!exam) {
    throw new Error('Exam not found');
  }

  const [{ results: questions }, { results: answers }] = await Promise.all([
    env.DB.prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
      .bind(attempt.exam_id)
      .all<DbQuestionRow>(),
    env.DB.prepare('SELECT question_id, selected_choice FROM attempt_answers WHERE attempt_id = ?')
      .bind(attemptId)
      .all<{ question_id: number; selected_choice: ChoiceKey | null }>(),
  ]);

  const answerMap = new Map(answers.map((a) => [a.question_id, a.selected_choice]));
  const upsertSql = `INSERT INTO attempt_answers (attempt_id, question_id, selected_choice, is_correct, answered_at)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(attempt_id, question_id) DO UPDATE SET
       is_correct = excluded.is_correct`;

  let score = 0;
  const statements: D1PreparedStatement[] = [];
  for (const q of questions) {
    const selected = answerMap.get(q.id) ?? null;
    const isCorrect = selected !== null && selected === q.correct_choice ? 1 : 0;
    if (isCorrect) score++;
    statements.push(env.DB.prepare(upsertSql).bind(attemptId, q.id, selected, isCorrect));
  }

  const finalStatus = attempt.status === 'in_progress' ? targetStatus : attempt.status;
  const submittedAt = attempt.submitted_at ?? new Date().toISOString();

  statements.push(
    env.DB.prepare(
      `UPDATE attempts
       SET status = ?, score = ?, total_questions = ?, submitted_at = COALESCE(submitted_at, ?)
       WHERE id = ?`
    ).bind(finalStatus, score, questions.length, submittedAt, attemptId)
  );

  await env.DB.batch(statements);

  return buildStudentExamResult(
    env,
    attemptId,
    Boolean(exam.show_score_to_student),
    Boolean(exam.show_answers_to_student)
  );
}

export async function buildStudentExamResult(
  env: WorkerEnv,
  attemptId: number,
  showScore: boolean,
  showAnswers: boolean
): Promise<StudentExamResult> {
  const attempt = await env.DB.prepare(
    'SELECT id, exam_id, status, score, total_questions, violation_count, submitted_at, question_order_json FROM attempts WHERE id = ?'
  )
    .bind(attemptId)
    .first<{
      id: number;
      exam_id: number;
      status: AttemptStatus;
      score: number;
      total_questions: number;
      violation_count: number;
      submitted_at: string | null;
      question_order_json: string;
    }>();

  if (!attempt) {
    throw new Error('Attempt not found');
  }

  const percentage =
    attempt.total_questions > 0 ? Math.round((attempt.score / attempt.total_questions) * 1000) / 10 : 0;

  let review: StudentAnswerReview[] | undefined;
  if (showAnswers) {
    review = await buildAttemptReview(env, attemptId);
  }

  return {
    attempt_id: attempt.id,
    status: attempt.status,
    score: showScore ? attempt.score : null,
    total_questions: attempt.total_questions,
    percentage: showScore ? percentage : null,
    violation_count: attempt.violation_count,
    submitted_at: attempt.submitted_at,
    show_score_to_student: showScore,
    show_answers_to_student: showAnswers,
    answers: review,
  };
}

export async function buildAttemptReview(env: WorkerEnv, attemptId: number): Promise<StudentAnswerReview[]> {
  const attempt = await env.DB.prepare('SELECT exam_id, question_order_json FROM attempts WHERE id = ?')
    .bind(attemptId)
    .first<{ exam_id: number; question_order_json: string }>();
  if (!attempt) return [];

  const [{ results: questions }, { results: savedRows }] = await Promise.all([
    env.DB.prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
      .bind(attempt.exam_id)
      .all<DbQuestionRow>(),
    env.DB.prepare('SELECT question_id, selected_choice, is_correct FROM attempt_answers WHERE attempt_id = ?')
      .bind(attemptId)
      .all<{ question_id: number; selected_choice: ChoiceKey | null; is_correct: number }>(),
  ]);

  const qMap = new Map(questions.map((q) => [q.id, q]));
  const orderIds = JSON.parse(attempt.question_order_json) as number[];
  const ansMap = new Map(savedRows.map((r) => [r.question_id, r]));

  return orderIds
    .map((qId, idx) => {
      const q = qMap.get(qId);
      if (!q) return null;
      const ans = ansMap.get(qId);
      const selected = ans?.selected_choice ?? null;
      return {
        question_id: q.id,
        order_number: idx + 1,
        question_text: q.question_text,
        choices: {
          A: q.choice_a,
          B: q.choice_b,
          C: q.choice_c,
          D: q.choice_d,
        },
        selected_choice: selected,
        correct_choice: q.correct_choice,
        is_correct: selected === q.correct_choice,
        explanation: q.explanation,
      };
    })
    .filter((item): item is StudentAnswerReview => item !== null);
}
