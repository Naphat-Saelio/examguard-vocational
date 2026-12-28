import crypto from 'node:crypto';
import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { createSignedToken, verifySignedToken } from '../auth.js';
import {
  buildStudentExamResult,
  buildStudentQuestions,
  CHOICE_KEYS,
  finalizeAndGradeAttempt,
  shuffleArray,
  type DbQuestionRow,
} from '../services/grading.js';
import type { ChoiceKey, Classroom, StartExamResponse, ViolationEventType } from '../../shared/types.js';

const ALLOWED_VIOLATIONS: ViolationEventType[] = [
  'fullscreen_exit',
  'tab_switch',
  'window_blur',
  'copy_attempt',
  'context_menu',
  'shortcut_blocked',
  'split_screen_resize',
  'devtools_suspected',
];

export function createStudentRouter(db: DatabaseSync, sessionSecret: string): Router {
  const router = Router();

  function verifyAttemptAccess(attemptId: number, token: string): { ok: boolean; conflict?: boolean } {
    const payload = verifySignedToken<{ attemptId: number; nonce?: string }>(token, sessionSecret);
    if (!payload || payload.attemptId !== attemptId) {
      return { ok: false };
    }
    const row = db.prepare('SELECT session_nonce FROM attempts WHERE id = ?').get(attemptId) as
      | { session_nonce: string }
      | undefined;
    if (!row) return { ok: false };
    if (row.session_nonce && payload.nonce !== row.session_nonce) {
      return { ok: false, conflict: true };
    }
    return { ok: true };
  }

  router.get('/exam-lookup', (req, res) => {
    const code = String(req.query.code ?? '').trim().toUpperCase();
    if (!code) {
      res.status(400).json({ error: 'กรุณากรอกรหัสสอบ' });
      return;
    }

    const exam = db
      .prepare(
        `SELECT e.id, e.exam_code, e.title, s.code AS subject_code, s.name AS subject_name,
                e.course_objectives, e.difficulty, e.duration_minutes, e.max_violations, e.is_active,
                (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count
         FROM exams e
         JOIN subjects s ON s.id = e.subject_id
         WHERE e.exam_code = ?`
      )
      .get(code) as
      | {
          id: number;
          exam_code: string;
          title: string;
          subject_code: string;
          subject_name: string;
          course_objectives: string;
          difficulty: string;
          duration_minutes: number;
          max_violations: number;
          is_active: number;
          question_count: number;
        }
      | undefined;

    if (!exam) {
      res.status(404).json({ error: 'ไม่พบชุดข้อสอบตามรหัสนี้' });
      return;
    }
    if (!exam.is_active) {
      res.status(403).json({ error: 'ชุดข้อสอบนี้ปิดรับการสอบแล้ว' });
      return;
    }

    const classrooms = db
      .prepare(
        `SELECT c.id, c.name, c.grade_level, c.created_at
         FROM exam_classrooms ec
         JOIN classrooms c ON c.id = ec.classroom_id
         WHERE ec.exam_id = ?
         ORDER BY c.grade_level ASC, c.name ASC`
      )
      .all(exam.id) as unknown as Classroom[];

    res.json({
      exam: {
        id: exam.id,
        exam_code: exam.exam_code,
        title: exam.title,
        subject_code: exam.subject_code,
        subject_name: exam.subject_name,
        course_objectives: exam.course_objectives,
        difficulty: exam.difficulty,
        duration_minutes: exam.duration_minutes,
        max_violations: exam.max_violations,
        question_count: exam.question_count,
        classrooms,
      },
    });
  });

  router.post('/start', (req, res) => {
    const examCode = String(req.body?.exam_code ?? '').trim().toUpperCase();
    const classroomId = Number(req.body?.classroom_id);
    const rawStudentNo = Number(req.body?.student_no);
    const studentCode = String(req.body?.student_code ?? '').trim();
    const studentNo =
      Number.isFinite(rawStudentNo) && rawStudentNo > 0
        ? Math.floor(rawStudentNo)
        : Math.max(0, parseInt(studentCode.replace(/\D+/g, ''), 10) || 0);
    const studentName = String(req.body?.student_name ?? '').trim();
    const deviceInfo = String(req.body?.device_info ?? req.get('user-agent') ?? '').slice(0, 240);

    if (!examCode || !classroomId || !studentCode || !studentName) {
      res.status(400).json({ error: 'กรุณากรอกข้อมูลการเข้าสอบให้ครบถ้วน' });
      return;
    }

    const exam = db
      .prepare(
        `SELECT e.*, s.name AS subject_name
         FROM exams e
         JOIN subjects s ON s.id = e.subject_id
         WHERE e.exam_code = ?`
      )
      .get(examCode) as
      | {
          id: number;
          exam_code: string;
          title: string;
          subject_name: string;
          duration_minutes: number;
          max_violations: number;
          shuffle_questions: number;
          shuffle_choices: number;
          show_score_to_student: number;
          show_answers_to_student: number;
          is_active: number;
        }
      | undefined;

    if (!exam || !exam.is_active) {
      res.status(404).json({ error: 'ไม่พบชุดข้อสอบ หรือชุดข้อสอบปิดรับแล้ว' });
      return;
    }

    const roomAllowed = db
      .prepare(
        `SELECT c.id, c.name FROM exam_classrooms ec
         JOIN classrooms c ON c.id = ec.classroom_id
         WHERE ec.exam_id = ? AND ec.classroom_id = ?`
      )
      .get(exam.id, classroomId) as { id: number; name: string } | undefined;

    if (!roomAllowed) {
      res.status(403).json({ error: 'ห้องเรียนนี้ไม่ได้รับอนุญาตให้เข้าสอบชุดนี้' });
      return;
    }

    const questions = db
      .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC, id ASC')
      .all(exam.id) as unknown as DbQuestionRow[];

    if (questions.length === 0) {
      res.status(400).json({ error: 'ชุดข้อสอบนี้ยังไม่มีคำถาม' });
      return;
    }

    // Check existing attempt for duplicate prevention / resume
    let attempt = db
      .prepare('SELECT * FROM attempts WHERE exam_id = ? AND student_code = ?')
      .get(exam.id, studentCode) as
      | {
          id: number;
          exam_id: number;
          classroom_id: number;
          student_no: number;
          student_code: string;
          student_name: string;
          status: 'in_progress' | 'submitted' | 'auto_submitted' | 'locked';
          session_nonce: string;
          question_order_json: string;
          choice_order_json: string;
          score: number;
          total_questions: number;
          violation_count: number;
          started_at: string;
          submitted_at: string | null;
        }
      | undefined;

    const sessionNonce = crypto.randomBytes(12).toString('hex');

    if (attempt) {
      if (attempt.classroom_id !== classroomId) {
        res.status(409).json({ error: 'รหัสนักศึกษานี้ได้ลงทะเบียนสอบในห้องอื่นแล้ว' });
        return;
      }
      if (attempt.status !== 'in_progress') {
        const result = buildStudentExamResult(
          db,
          attempt.id,
          Boolean(exam.show_score_to_student),
          Boolean(exam.show_answers_to_student)
        );
        const attemptToken = createSignedToken(
          { attemptId: attempt.id, nonce: attempt.session_nonce },
          sessionSecret,
          60 * 60 * 8
        );
        const payload: StartExamResponse = {
          attempt_id: attempt.id,
          attempt_token: attemptToken,
          status: attempt.status,
          exam: {
            id: exam.id,
            exam_code: exam.exam_code,
            title: exam.title,
            subject_name: exam.subject_name,
            duration_minutes: exam.duration_minutes,
            max_violations: exam.max_violations,
            show_score_to_student: Boolean(exam.show_score_to_student),
            show_answers_to_student: Boolean(exam.show_answers_to_student),
          },
          student: {
            classroom_id: roomAllowed.id,
            classroom_name: roomAllowed.name,
            student_no: attempt.student_no,
            student_code: attempt.student_code,
            student_name: attempt.student_name,
          },
          started_at: attempt.started_at,
          remaining_seconds: 0,
          violation_count: attempt.violation_count,
          questions: [],
          result,
        };
        res.json(payload);
        return;
      }

      // Rotate session nonce on resume so an old tab/device cannot continue simultaneously
      db.prepare('UPDATE attempts SET session_nonce = ?, student_no = COALESCE(NULLIF(?, 0), student_no) WHERE id = ?').run(
        sessionNonce,
        studentNo,
        attempt.id
      );
      attempt.session_nonce = sessionNonce;
      if (studentNo > 0) attempt.student_no = studentNo;
    } else {
      const qIds = questions.map((q) => q.id);
      const orderedQIds = exam.shuffle_questions ? shuffleArray(qIds) : qIds;
      const choiceOrderMap: Record<string, Record<ChoiceKey, ChoiceKey>> = {};
      for (const q of questions) {
        const keys = exam.shuffle_choices ? shuffleArray(CHOICE_KEYS) : [...CHOICE_KEYS];
        choiceOrderMap[String(q.id)] = {
          A: keys[0],
          B: keys[1],
          C: keys[2],
          D: keys[3],
        };
      }

      const startedIso = new Date().toISOString();
      const inserted = db
        .prepare(
          `INSERT INTO attempts (
            exam_id, classroom_id, student_no, student_code, student_name, status, session_nonce,
            question_order_json, choice_order_json, score, total_questions,
            violation_count, started_at, device_info
          ) VALUES (?, ?, ?, ?, ?, 'in_progress', ?, ?, ?, 0, ?, 0, ?, ?)`
        )
        .run(
          exam.id,
          classroomId,
          studentNo,
          studentCode,
          studentName,
          sessionNonce,
          JSON.stringify(orderedQIds),
          JSON.stringify(choiceOrderMap),
          questions.length,
          startedIso,
          deviceInfo
        );

      attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(inserted.lastInsertRowid) as typeof attempt;
    }

    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - Date.parse(attempt!.started_at)) / 1000));
    const totalDurationSec = exam.duration_minutes * 60;
    const remainingSeconds = Math.max(0, totalDurationSec - elapsedSeconds);

    if (remainingSeconds === 0) {
      const result = finalizeAndGradeAttempt(db, attempt!.id, 'auto_submitted');
      const attemptToken = createSignedToken(
        { attemptId: attempt!.id, nonce: attempt!.session_nonce },
        sessionSecret,
        60 * 60 * 8
      );
      res.json({
        attempt_id: attempt!.id,
        attempt_token: attemptToken,
        status: 'auto_submitted',
        exam: {
          id: exam.id,
          exam_code: exam.exam_code,
          title: exam.title,
          subject_name: exam.subject_name,
          duration_minutes: exam.duration_minutes,
          max_violations: exam.max_violations,
          show_score_to_student: Boolean(exam.show_score_to_student),
          show_answers_to_student: Boolean(exam.show_answers_to_student),
        },
        student: {
          classroom_id: roomAllowed.id,
          classroom_name: roomAllowed.name,
          student_no: attempt!.student_no,
          student_code: attempt!.student_code,
          student_name: attempt!.student_name,
        },
        started_at: attempt!.started_at,
        remaining_seconds: 0,
        violation_count: attempt!.violation_count,
        questions: [],
        result,
      } satisfies StartExamResponse);
      return;
    }

    const savedRows = db
      .prepare('SELECT question_id, selected_choice FROM attempt_answers WHERE attempt_id = ?')
      .all(attempt!.id) as Array<{ question_id: number; selected_choice: ChoiceKey | null }>;
    const savedMap = new Map(savedRows.map((r) => [r.question_id, r.selected_choice]));

    const orderIds = JSON.parse(attempt!.question_order_json) as number[];
    const choiceOrderMap = JSON.parse(attempt!.choice_order_json) as Record<string, Record<ChoiceKey, ChoiceKey>>;
    const studentQuestions = buildStudentQuestions(questions, orderIds, choiceOrderMap, savedMap);
    const attemptToken = createSignedToken(
      { attemptId: attempt!.id, nonce: attempt!.session_nonce },
      sessionSecret,
      60 * 60 * 8
    );

    const payload: StartExamResponse = {
      attempt_id: attempt!.id,
      attempt_token: attemptToken,
      status: attempt!.status,
      exam: {
        id: exam.id,
        exam_code: exam.exam_code,
        title: exam.title,
        subject_name: exam.subject_name,
        duration_minutes: exam.duration_minutes,
        max_violations: exam.max_violations,
        show_score_to_student: Boolean(exam.show_score_to_student),
        show_answers_to_student: Boolean(exam.show_answers_to_student),
      },
      student: {
        classroom_id: roomAllowed.id,
        classroom_name: roomAllowed.name,
        student_no: attempt!.student_no,
        student_code: attempt!.student_code,
        student_name: attempt!.student_name,
      },
      started_at: attempt!.started_at,
      remaining_seconds: remainingSeconds,
      violation_count: attempt!.violation_count,
      questions: studentQuestions,
    };

    res.json(payload);
  });

  router.post('/answer', (req, res) => {
    const attemptId = Number(req.body?.attempt_id);
    const token = String(req.get('x-attempt-token') ?? req.body?.attempt_token ?? '');
    const questionId = Number(req.body?.question_id);
    const selectedSlot = String(req.body?.selected_choice ?? '').toUpperCase() as ChoiceKey;

    const access = attemptId ? verifyAttemptAccess(attemptId, token) : { ok: false };
    if (!access.ok) {
      res.status(access.conflict ? 409 : 401).json({
        error: access.conflict
          ? 'ตรวจพบการเปิดข้อสอบซ้อนในแท็บหรืออุปกรณ์อื่น เซสชันเดิมถูกยกเลิก'
          : 'สิทธิ์การทำข้อสอบไม่ถูกต้อง',
      });
      return;
    }
    if (!CHOICE_KEYS.includes(selectedSlot)) {
      res.status(400).json({ error: 'ตัวเลือกไม่ถูกต้อง' });
      return;
    }

    const attempt = db.prepare('SELECT id, exam_id, status, choice_order_json FROM attempts WHERE id = ?').get(attemptId) as
      | { id: number; exam_id: number; status: string; choice_order_json: string }
      | undefined;
    if (!attempt || attempt.status !== 'in_progress') {
      res.status(409).json({ error: 'ข้อสอบถูกส่งหรือถูกล็อกแล้ว ไม่สามารถแก้ไขคำตอบได้' });
      return;
    }

    const q = db
      .prepare('SELECT id, correct_choice FROM questions WHERE id = ? AND exam_id = ?')
      .get(questionId, attempt.exam_id) as { id: number; correct_choice: ChoiceKey } | undefined;
    if (!q) {
      res.status(404).json({ error: 'ไม่พบคำถามในชุดข้อสอบนี้' });
      return;
    }

    const choiceOrderMap = JSON.parse(attempt.choice_order_json) as Record<string, Record<ChoiceKey, ChoiceKey>>;
    const canonicalChoice = choiceOrderMap[String(q.id)]?.[selectedSlot] ?? selectedSlot;
    const isCorrect = canonicalChoice === q.correct_choice ? 1 : 0;

    db.prepare(
      `INSERT INTO attempt_answers (attempt_id, question_id, selected_choice, is_correct, answered_at)
       VALUES (?, ?, ?, ?, datetime('now'))
       ON CONFLICT(attempt_id, question_id) DO UPDATE SET
         selected_choice = excluded.selected_choice,
         is_correct = excluded.is_correct,
         answered_at = datetime('now')`
    ).run(attemptId, questionId, canonicalChoice, isCorrect);

    res.json({ ok: true });
  });

  router.post('/violation', (req, res) => {
    const attemptId = Number(req.body?.attempt_id);
    const token = String(req.get('x-attempt-token') ?? req.body?.attempt_token ?? '');
    const eventType = String(req.body?.event_type ?? '') as ViolationEventType;
    const detail = String(req.body?.detail ?? '').slice(0, 300);

    const access = attemptId ? verifyAttemptAccess(attemptId, token) : { ok: false };
    if (!access.ok) {
      res.status(access.conflict ? 409 : 401).json({
        error: access.conflict
          ? 'ตรวจพบการเปิดข้อสอบซ้อนในแท็บหรืออุปกรณ์อื่น เซสชันเดิมถูกยกเลิก'
          : 'สิทธิ์การทำข้อสอบไม่ถูกต้อง',
      });
      return;
    }
    if (!ALLOWED_VIOLATIONS.includes(eventType)) {
      res.status(400).json({ error: 'ประเภทเหตุการณ์ไม่ถูกต้อง' });
      return;
    }

    const attempt = db
      .prepare(
        `SELECT a.id, a.status, a.violation_count, e.max_violations
         FROM attempts a
         JOIN exams e ON e.id = a.exam_id
         WHERE a.id = ?`
      )
      .get(attemptId) as
      | { id: number; status: 'in_progress' | 'submitted' | 'auto_submitted' | 'locked'; violation_count: number; max_violations: number }
      | undefined;

    if (!attempt) {
      res.status(404).json({ error: 'ไม่พบรายการสอบ' });
      return;
    }

    if (attempt.status !== 'in_progress') {
      const result = finalizeAndGradeAttempt(db, attemptId, 'auto_submitted');
      res.json({
        violation_count: attempt.violation_count,
        max_violations: attempt.max_violations,
        status: attempt.status,
        locked_or_submitted: true,
        result,
      });
      return;
    }

    db.prepare('INSERT INTO violation_logs (attempt_id, event_type, detail) VALUES (?, ?, ?)').run(
      attemptId,
      eventType,
      detail
    );
    const nextCount = attempt.violation_count + 1;
    db.prepare('UPDATE attempts SET violation_count = ? WHERE id = ?').run(nextCount, attemptId);

    if (nextCount >= attempt.max_violations) {
      const result = finalizeAndGradeAttempt(db, attemptId, 'auto_submitted');
      res.json({
        violation_count: nextCount,
        max_violations: attempt.max_violations,
        status: result.status,
        locked_or_submitted: true,
        result,
      });
      return;
    }

    res.json({
      violation_count: nextCount,
      max_violations: attempt.max_violations,
      status: 'in_progress',
      locked_or_submitted: false,
    });
  });

  router.post('/submit', (req, res) => {
    const attemptId = Number(req.body?.attempt_id);
    const token = String(req.get('x-attempt-token') ?? req.body?.attempt_token ?? '');
    const reason = req.body?.auto ? 'auto_submitted' : 'submitted';

    const access = attemptId ? verifyAttemptAccess(attemptId, token) : { ok: false };
    if (!access.ok) {
      res.status(access.conflict ? 409 : 401).json({
        error: access.conflict
          ? 'ตรวจพบการเปิดข้อสอบซ้อนในแท็บหรืออุปกรณ์อื่น เซสชันเดิมถูกยกเลิก'
          : 'สิทธิ์การทำข้อสอบไม่ถูกต้อง',
      });
      return;
    }

    const attempt = db.prepare('SELECT id, status FROM attempts WHERE id = ?').get(attemptId) as
      | { id: number; status: string }
      | undefined;
    if (!attempt) {
      res.status(404).json({ error: 'ไม่พบรายการสอบ' });
      return;
    }

    const result = finalizeAndGradeAttempt(db, attemptId, reason);
    res.json({ result });
  });

  return router;
}
