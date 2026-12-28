import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AttemptStatus,
  ChoiceKey,
  QuestionDifficulty,
  QuestionStudent,
  StudentAnswerReview,
  StudentExamResult,
} from '../../shared/types.js';

export const CHOICE_KEYS: ChoiceKey[] = ['A', 'B', 'C', 'D'];

export function shuffleArray<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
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

/**
 * choiceOrderMap[questionId] maps displayed slot ('A'|'B'|'C'|'D') -> canonical choice key ('A'|'B'|'C'|'D').
 */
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

export function finalizeAndGradeAttempt(
  db: DatabaseSync,
  attemptId: number,
  targetStatus: 'submitted' | 'auto_submitted' | 'locked'
): StudentExamResult {
  const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId) as
    | {
        id: number;
        exam_id: number;
        status: AttemptStatus;
        question_order_json: string;
        total_questions: number;
        violation_count: number;
        submitted_at: string | null;
      }
    | undefined;

  if (!attempt) {
    throw new Error('Attempt not found');
  }

  const exam = db.prepare('SELECT * FROM exams WHERE id = ?').get(attempt.exam_id) as {
    id: number;
    show_score_to_student: number;
    show_answers_to_student: number;
  };

  const questions = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(attempt.exam_id) as unknown as DbQuestionRow[];

  const answers = db
    .prepare('SELECT question_id, selected_choice FROM attempt_answers WHERE attempt_id = ?')
    .all(attemptId) as Array<{ question_id: number; selected_choice: ChoiceKey | null }>;

  const answerMap = new Map(answers.map((a) => [a.question_id, a.selected_choice]));
  const upsertAnswer = db.prepare(
    `INSERT INTO attempt_answers (attempt_id, question_id, selected_choice, is_correct, answered_at)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(attempt_id, question_id) DO UPDATE SET
       is_correct = excluded.is_correct`
  );

  let score = 0;
  for (const q of questions) {
    const selected = answerMap.get(q.id) ?? null;
    const isCorrect = selected !== null && selected === q.correct_choice ? 1 : 0;
    if (isCorrect) score++;
    upsertAnswer.run(attemptId, q.id, selected, isCorrect);
  }

  const finalStatus = attempt.status === 'in_progress' ? targetStatus : attempt.status;
  const submittedAt = attempt.submitted_at ?? new Date().toISOString();

  db.prepare(
    `UPDATE attempts
     SET status = ?, score = ?, total_questions = ?, submitted_at = COALESCE(submitted_at, ?)
     WHERE id = ?`
  ).run(finalStatus, score, questions.length, submittedAt, attemptId);

  return buildStudentExamResult(db, attemptId, Boolean(exam.show_score_to_student), Boolean(exam.show_answers_to_student));
}

export function buildStudentExamResult(
  db: DatabaseSync,
  attemptId: number,
  showScore: boolean,
  showAnswers: boolean
): StudentExamResult {
  const attempt = db
    .prepare('SELECT id, exam_id, status, score, total_questions, violation_count, submitted_at, question_order_json FROM attempts WHERE id = ?')
    .get(attemptId) as {
    id: number;
    exam_id: number;
    status: AttemptStatus;
    score: number;
    total_questions: number;
    violation_count: number;
    submitted_at: string | null;
    question_order_json: string;
  };

  const percentage = attempt.total_questions > 0 ? Math.round((attempt.score / attempt.total_questions) * 1000) / 10 : 0;

  let review: StudentAnswerReview[] | undefined;
  if (showAnswers) {
    review = buildAttemptReview(db, attemptId);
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

export function buildAttemptReview(db: DatabaseSync, attemptId: number): StudentAnswerReview[] {
  const attempt = db
    .prepare('SELECT exam_id, question_order_json FROM attempts WHERE id = ?')
    .get(attemptId) as { exam_id: number; question_order_json: string };

  const questions = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(attempt.exam_id) as unknown as DbQuestionRow[];
  const qMap = new Map(questions.map((q) => [q.id, q]));

  const orderIds = JSON.parse(attempt.question_order_json) as number[];
  const savedRows = db
    .prepare('SELECT question_id, selected_choice, is_correct FROM attempt_answers WHERE attempt_id = ?')
    .all(attemptId) as Array<{ question_id: number; selected_choice: ChoiceKey | null; is_correct: number }>;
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
