import { createSignedToken, verifySignedToken } from '../auth.js';
import {
  buildStudentExamResult,
  buildStudentQuestions,
  CHOICE_KEYS,
  finalizeAndGradeAttempt,
  shuffleArray,
  type DbQuestionRow,
} from '../grading.js';
import { errorJson, json, randomHex, readJsonBody, type WorkerEnv } from '../http.js';
import type {
  AttemptStatus,
  ChoiceKey,
  DifficultyLevel,
  ExamLookupResponse,
  StartExamResponse,
  ViolationEventType,
} from '../../shared/types.js';

interface AttemptTokenPayload extends Record<string, unknown> {
  attemptId: number;
  examId: number;
  nonce: string;
}

const VALID_VIOLATIONS = new Set<ViolationEventType>([
  'fullscreen_exit',
  'tab_switch',
  'window_blur',
  'copy_attempt',
  'context_menu',
  'shortcut_blocked',
  'split_screen_resize',
  'devtools_suspected',
]);

async function verifyAttemptAccess(
  request: Request,
  env: WorkerEnv,
  secret: string,
  attemptId: number
): Promise<
  | {
      attempt: {
        id: number;
        exam_id: number;
        status: AttemptStatus;
        session_nonce: string;
        violation_count: number;
        choice_order_json: string;
        started_at: string;
      };
    }
  | { error: Response }
> {
  const token = request.headers.get('x-attempt-token');
  if (!token) {
    return { error: errorJson('ไม่พบโทเคนการสอบ กรุณาเข้าห้องสอบใหม่', 401) };
  }
  const payload = verifySignedToken<AttemptTokenPayload>(token, secret);
  if (!payload || payload.attemptId !== attemptId) {
    return { error: errorJson('โทเคนการสอบไม่ถูกต้องหรือหมดอายุ', 401) };
  }

  const attempt = await env.DB.prepare(
    'SELECT id, exam_id, status, session_nonce, violation_count, choice_order_json, started_at FROM attempts WHERE id = ?'
  )
    .bind(attemptId)
    .first<{
      id: number;
      exam_id: number;
      status: AttemptStatus;
      session_nonce: string;
      violation_count: number;
      choice_order_json: string;
      started_at: string;
    }>();

  if (!attempt) {
    return { error: errorJson('ไม่พบข้อมูลการทำข้อสอบ', 404) };
  }

  if (attempt.session_nonce && payload.nonce !== attempt.session_nonce) {
    return { error: errorJson('มีการเปิดข้อสอบซ้อนในหน้าต่างหรืออุปกรณ์อื่น ระบบล็อกเซสชันนี้แล้ว', 409) };
  }

  return { attempt };
}

function computeRemainingSeconds(startedAtRaw: string, durationMinutes: number): number {
  const normalized = startedAtRaw.includes('T') ? startedAtRaw : `${startedAtRaw.replace(' ', 'T')}Z`;
  const startedMs = Date.parse(normalized);
  if (!Number.isFinite(startedMs)) return durationMinutes * 60;
  const elapsedSec = Math.max(0, Math.floor((Date.now() - startedMs) / 1000));
  return Math.max(0, durationMinutes * 60 - elapsedSec);
}

export async function handleStudentRoutes(
  request: Request,
  env: WorkerEnv,
  secret: string,
  subPath: string
): Promise<Response | null> {
  const url = new URL(request.url);

  // GET /api/student/exam-lookup?code=...
  if (request.method === 'GET' && subPath === '/exam-lookup') {
    const code = (url.searchParams.get('code') ?? '').trim().toUpperCase();
    if (!code) {
      return errorJson('กรุณากรอกรหัสชุดข้อสอบ');
    }

    const exam = await env.DB.prepare(
      `SELECT e.id, e.exam_code, e.title, e.course_objectives, e.difficulty,
              e.duration_minutes, e.max_violations, e.is_active,
              s.code AS subject_code, s.name AS subject_name,
              (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count
       FROM exams e
       JOIN subjects s ON s.id = e.subject_id
       WHERE e.exam_code = ?`
    )
      .bind(code)
      .first<{
        id: number;
        exam_code: string;
        title: string;
        course_objectives: string;
        difficulty: DifficultyLevel;
        duration_minutes: number;
        max_violations: number;
        is_active: number;
        subject_code: string;
        subject_name: string;
        question_count: number;
      }>();

    if (!exam) {
      return errorJson('ไม่พบชุดข้อสอบตามรหัสที่ระบุ', 404);
    }
    if (!exam.is_active) {
      return errorJson('ชุดข้อสอบนี้ถูกปิดรับคำตอบแล้ว', 403);
    }

    const { results: classrooms } = await env.DB.prepare(
      `SELECT c.*
       FROM exam_classrooms ec
       JOIN classrooms c ON c.id = ec.classroom_id
       WHERE ec.exam_id = ?
       ORDER BY c.grade_level ASC, c.name ASC`
    )
      .bind(exam.id)
      .all<ExamLookupResponse['classrooms'][number]>();

    const payload: ExamLookupResponse = {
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
    };

    return json({ exam: payload });
  }

  // POST /api/student/start
  if (request.method === 'POST' && subPath === '/start') {
    const body = await readJsonBody(request);
    const examCode = String(body.exam_code ?? '').trim().toUpperCase();
    const classroomId = Number(body.classroom_id);
    const rawStudentNo = Number(body.student_no);
    const studentNo = Number.isFinite(rawStudentNo) && rawStudentNo > 0 ? Math.floor(rawStudentNo) : 0;
    const studentCode = String(body.student_code ?? '').trim();
    const studentName = String(body.student_name ?? '').trim();
    const deviceInfo = String(body.device_info ?? '').slice(0, 240);

    if (!examCode || !classroomId || !studentCode || !studentName) {
      return errorJson('กรุณากรอกข้อมูลการเข้าสอบให้ครบถ้วน (รหัสชุดข้อสอบ ห้องเรียน รหัสนักศึกษา และชื่อ-นามสกุล)');
    }

    const exam = await env.DB.prepare(
      `SELECT e.*, s.name AS subject_name
       FROM exams e
       JOIN subjects s ON s.id = e.subject_id
       WHERE e.exam_code = ?`
    )
      .bind(examCode)
      .first<{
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
      }>();

    if (!exam) return errorJson('ไม่พบชุดข้อสอบ', 404);
    if (!exam.is_active) return errorJson('ชุดข้อสอบนี้ถูกปิดใช้งานแล้ว', 403);

    const allowedRoom = await env.DB.prepare(
      'SELECT 1 FROM exam_classrooms WHERE exam_id = ? AND classroom_id = ?'
    )
      .bind(exam.id, classroomId)
      .first();
    if (!allowedRoom) {
      return errorJson('ห้องเรียนที่เลือกไม่ได้รับอนุญาตให้สอบชุดข้อสอบนี้', 403);
    }

    const classroom = await env.DB.prepare('SELECT id, name FROM classrooms WHERE id = ?')
      .bind(classroomId)
      .first<{ id: number; name: string }>();
    if (!classroom) return errorJson('ไม่พบห้องเรียนที่เลือก', 404);

    const { results: questions } = await env.DB.prepare(
      'SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC, id ASC'
    )
      .bind(exam.id)
      .all<DbQuestionRow>();

    if (questions.length === 0) {
      return errorJson('ชุดข้อสอบนี้ยังไม่มีคำถาม');
    }

    const examMeta: StartExamResponse['exam'] = {
      id: exam.id,
      exam_code: exam.exam_code,
      title: exam.title,
      subject_name: exam.subject_name,
      duration_minutes: exam.duration_minutes,
      max_violations: exam.max_violations,
      show_score_to_student: Boolean(exam.show_score_to_student),
      show_answers_to_student: Boolean(exam.show_answers_to_student),
    };

    const existing = await env.DB.prepare('SELECT * FROM attempts WHERE exam_id = ? AND student_code = ?')
      .bind(exam.id, studentCode)
      .first<{
        id: number;
        classroom_id: number;
        student_no: number;
        student_name: string;
        status: AttemptStatus;
        question_order_json: string;
        choice_order_json: string;
        violation_count: number;
        started_at: string;
      }>();

    const newNonce = randomHex(16);

    if (existing) {
      const effectiveNo = studentNo > 0 ? studentNo : existing.student_no;
      if (existing.status !== 'in_progress') {
        const result = await buildStudentExamResult(
          env,
          existing.id,
          Boolean(exam.show_score_to_student),
          Boolean(exam.show_answers_to_student)
        );
        const attemptToken = createSignedToken({ attemptId: existing.id, examId: exam.id, nonce: '' }, secret, 60 * 60 * 4);
        const resp: StartExamResponse = {
          attempt_id: existing.id,
          attempt_token: attemptToken,
          status: existing.status,
          exam: examMeta,
          student: {
            classroom_id: classroom.id,
            classroom_name: classroom.name,
            student_no: effectiveNo,
            student_code: studentCode,
            student_name: existing.student_name,
          },
          started_at: existing.started_at,
          remaining_seconds: 0,
          violation_count: existing.violation_count,
          questions: [],
          result,
        };
        return json(resp);
      }

      // Resume in-progress attempt with a fresh single-active-session nonce
      await env.DB.prepare(
        `UPDATE attempts
         SET session_nonce = ?,
             student_no = CASE WHEN ? > 0 THEN ? ELSE student_no END,
             student_name = ?,
             device_info = ?
         WHERE id = ?`
      )
        .bind(newNonce, studentNo, studentNo, studentName, deviceInfo, existing.id)
        .run();

      const remaining = computeRemainingSeconds(existing.started_at, exam.duration_minutes);
      if (remaining <= 0) {
        const result = await finalizeAndGradeAttempt(env, existing.id, 'auto_submitted');
        const attemptToken = createSignedToken(
          { attemptId: existing.id, examId: exam.id, nonce: newNonce },
          secret,
          60 * 60 * 4
        );
        const resp: StartExamResponse = {
          attempt_id: existing.id,
          attempt_token: attemptToken,
          status: result.status,
          exam: examMeta,
          student: {
            classroom_id: classroom.id,
            classroom_name: classroom.name,
            student_no: effectiveNo,
            student_code: studentCode,
            student_name: studentName,
          },
          started_at: existing.started_at,
          remaining_seconds: 0,
          violation_count: existing.violation_count,
          questions: [],
          result,
        };
        return json(resp);
      }

      const qOrder = JSON.parse(existing.question_order_json) as number[];
      const choiceOrderMap = JSON.parse(existing.choice_order_json) as Record<string, Record<ChoiceKey, ChoiceKey>>;
      const { results: savedRows } = await env.DB.prepare(
        'SELECT question_id, selected_choice FROM attempt_answers WHERE attempt_id = ?'
      )
        .bind(existing.id)
        .all<{ question_id: number; selected_choice: ChoiceKey | null }>();
      const savedMap = new Map(savedRows.map((r) => [r.question_id, r.selected_choice]));

      const attemptToken = createSignedToken(
        { attemptId: existing.id, examId: exam.id, nonce: newNonce },
        secret,
        60 * 60 * 4
      );
      const resp: StartExamResponse = {
        attempt_id: existing.id,
        attempt_token: attemptToken,
        status: existing.status,
        exam: examMeta,
        student: {
          classroom_id: classroom.id,
          classroom_name: classroom.name,
          student_no: effectiveNo,
          student_code: studentCode,
          student_name: studentName,
        },
        started_at: existing.started_at,
        remaining_seconds: remaining,
        violation_count: existing.violation_count,
        questions: buildStudentQuestions(questions, qOrder, choiceOrderMap, savedMap),
      };
      return json(resp);
    }

    // Create fresh attempt
    const orderedQuestions = exam.shuffle_questions ? shuffleArray(questions) : questions;
    const questionOrderIds = orderedQuestions.map((q) => q.id);

    const choiceOrderMap: Record<string, Record<ChoiceKey, ChoiceKey>> = {};
    for (const q of questions) {
      const canonicalKeys = exam.shuffle_choices ? shuffleArray(CHOICE_KEYS) : CHOICE_KEYS;
      choiceOrderMap[String(q.id)] = {
        A: canonicalKeys[0],
        B: canonicalKeys[1],
        C: canonicalKeys[2],
        D: canonicalKeys[3],
      };
    }

    const startedAtIso = new Date().toISOString();
    const insertRes = await env.DB.prepare(
      `INSERT INTO attempts (
        exam_id, classroom_id, student_no, student_code, student_name, status, session_nonce,
        question_order_json, choice_order_json, score, total_questions, violation_count,
        started_at, device_info
      ) VALUES (?, ?, ?, ?, ?, 'in_progress', ?, ?, ?, 0, ?, 0, ?, ?)`
    )
      .bind(
        exam.id,
        classroomId,
        studentNo,
        studentCode,
        studentName,
        newNonce,
        JSON.stringify(questionOrderIds),
        JSON.stringify(choiceOrderMap),
        questions.length,
        startedAtIso,
        deviceInfo
      )
      .run();

    const attemptId = Number(insertRes.meta.last_row_id);
    const attemptToken = createSignedToken({ attemptId, examId: exam.id, nonce: newNonce }, secret, 60 * 60 * 4);

    const resp: StartExamResponse = {
      attempt_id: attemptId,
      attempt_token: attemptToken,
      status: 'in_progress',
      exam: examMeta,
      student: {
        classroom_id: classroom.id,
        classroom_name: classroom.name,
        student_no: studentNo,
        student_code: studentCode,
        student_name: studentName,
      },
      started_at: startedAtIso,
      remaining_seconds: exam.duration_minutes * 60,
      violation_count: 0,
      questions: buildStudentQuestions(questions, questionOrderIds, choiceOrderMap, new Map()),
    };
    return json(resp);
  }

  // POST /api/student/answer
  if (request.method === 'POST' && subPath === '/answer') {
    const body = await readJsonBody(request);
    const attemptId = Number(body.attempt_id);
    const questionId = Number(body.question_id);
    const selectedSlot = String(body.selected_choice ?? '').toUpperCase() as ChoiceKey;

    if (!attemptId || !questionId || !CHOICE_KEYS.includes(selectedSlot)) {
      return errorJson('ข้อมูลคำตอบไม่ถูกต้อง');
    }

    const access = await verifyAttemptAccess(request, env, secret, attemptId);
    if ('error' in access) return access.error;
    const { attempt } = access;

    if (attempt.status !== 'in_progress') {
      return errorJson('การสอบสิ้นสุดแล้ว ไม่สามารถบันทึกคำตอบเพิ่มได้', 409);
    }

    const exam = await env.DB.prepare('SELECT duration_minutes FROM exams WHERE id = ?')
      .bind(attempt.exam_id)
      .first<{ duration_minutes: number }>();
    if (exam && computeRemainingSeconds(attempt.started_at, exam.duration_minutes) <= 0) {
      await finalizeAndGradeAttempt(env, attemptId, 'auto_submitted');
      return errorJson('หมดเวลาทำข้อสอบ ระบบได้ส่งข้อสอบอัตโนมัติแล้ว', 409);
    }

    const question = await env.DB.prepare('SELECT id, correct_choice FROM questions WHERE id = ? AND exam_id = ?')
      .bind(questionId, attempt.exam_id)
      .first<{ id: number; correct_choice: ChoiceKey }>();
    if (!question) {
      return errorJson('ไม่พบข้อคำถามนี้ในชุดข้อสอบ', 404);
    }

    const choiceOrderMap = JSON.parse(attempt.choice_order_json) as Record<string, Record<ChoiceKey, ChoiceKey>>;
    const slotMap = choiceOrderMap[String(questionId)] ?? { A: 'A', B: 'B', C: 'C', D: 'D' };
    const canonicalChoice = slotMap[selectedSlot] ?? selectedSlot;
    const isCorrect = canonicalChoice === question.correct_choice ? 1 : 0;

    await env.DB.prepare(
      `INSERT INTO attempt_answers (attempt_id, question_id, selected_choice, is_correct, answered_at)
       VALUES (?, ?, ?, ?, datetime('now'))
       ON CONFLICT(attempt_id, question_id) DO UPDATE SET
         selected_choice = excluded.selected_choice,
         is_correct = excluded.is_correct,
         answered_at = datetime('now')`
    )
      .bind(attemptId, questionId, canonicalChoice, isCorrect)
      .run();

    return json({ ok: true });
  }

  // POST /api/student/violation
  if (request.method === 'POST' && subPath === '/violation') {
    const body = await readJsonBody(request);
    const attemptId = Number(body.attempt_id);
    const eventType = String(body.event_type ?? '') as ViolationEventType;
    const detail = String(body.detail ?? '').slice(0, 300);

    if (!attemptId || !VALID_VIOLATIONS.has(eventType)) {
      return errorJson('ข้อมูลเหตุการณ์ละเมิดกฎไม่ถูกต้อง');
    }

    const access = await verifyAttemptAccess(request, env, secret, attemptId);
    if ('error' in access) return access.error;
    const { attempt } = access;

    const exam = await env.DB.prepare('SELECT max_violations FROM exams WHERE id = ?')
      .bind(attempt.exam_id)
      .first<{ max_violations: number }>();
    const maxViolations = exam?.max_violations ?? 3;

    if (attempt.status !== 'in_progress') {
      const result = await finalizeAndGradeAttempt(env, attemptId, 'locked');
      return json({
        violation_count: attempt.violation_count,
        max_violations: maxViolations,
        locked_or_submitted: true,
        status: result.status,
        result,
      });
    }

    const nextCount = attempt.violation_count + 1;
    await env.DB.batch([
      env.DB.prepare('INSERT INTO violation_logs (attempt_id, event_type, detail) VALUES (?, ?, ?)').bind(
        attemptId,
        eventType,
        detail
      ),
      env.DB.prepare('UPDATE attempts SET violation_count = ? WHERE id = ?').bind(nextCount, attemptId),
    ]);

    if (nextCount >= maxViolations) {
      const result = await finalizeAndGradeAttempt(env, attemptId, 'auto_submitted');
      return json({
        violation_count: nextCount,
        max_violations: maxViolations,
        locked_or_submitted: true,
        status: result.status,
        result,
      });
    }

    return json({
      violation_count: nextCount,
      max_violations: maxViolations,
      locked_or_submitted: false,
      status: 'in_progress',
    });
  }

  // POST /api/student/submit
  if (request.method === 'POST' && subPath === '/submit') {
    const body = await readJsonBody(request);
    const attemptId = Number(body.attempt_id);
    const auto = Boolean(body.auto);

    if (!attemptId) {
      return errorJson('ไม่พบรหัสการทำข้อสอบ');
    }

    const access = await verifyAttemptAccess(request, env, secret, attemptId);
    if ('error' in access) return access.error;

    const result = await finalizeAndGradeAttempt(env, attemptId, auto ? 'auto_submitted' : 'submitted');
    return json({ result });
  }

  return null;
}
