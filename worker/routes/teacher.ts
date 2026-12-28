import { cleanSyllabusText, parseVocationalSyllabusText } from '../../shared/syllabusTextParser.js';
import type {
  AIProvider,
  AnalyticsResponse,
  AttemptDetailResponse,
  AttemptStatus,
  ChoiceKey,
  DifficultyBreakdown,
  DifficultyLevel,
  MonitorParticipantItem,
  MonitorQuestionPill,
  QuestionDifficulty,
  QuestionTeacher,
  RoomStats,
  SubjectStats,
  ViolationLogItem,
} from '../../shared/types.js';
import { generateQuestionsWithAI, getPublicAISettings, saveAISettings } from '../ai.js';
import {
  authenticateTeacher,
  createSignedToken,
  hashPassword,
  TEACHER_COOKIE_NAME,
  verifyPassword,
} from '../auth.js';
import { buildAttemptReview } from '../grading.js';
import {
  applySecurityHeaders,
  buildCookieHeader,
  errorJson,
  generateExamCode,
  isHttpsRequest,
  json,
  readJsonBody,
  type WorkerEnv,
} from '../http.js';
import { extractSyllabusFromBytes } from '../syllabus.js';

const VALID_CHOICES: ChoiceKey[] = ['A', 'B', 'C', 'D'];
const VALID_DIFFS: QuestionDifficulty[] = ['easy', 'medium', 'hard', 'applied'];

function sanitizeQuestions(rawQuestions: QuestionTeacher[]): Array<{
  order_index: number;
  question_text: string;
  choice_a: string;
  choice_b: string;
  choice_c: string;
  choice_d: string;
  correct_choice: ChoiceKey;
  explanation: string;
  difficulty: QuestionDifficulty;
}> {
  return rawQuestions.map((q, idx) => {
    const rawCorrect = String(q.correct_choice ?? 'A').toUpperCase() as ChoiceKey;
    const rawDiff = String(q.difficulty ?? 'medium').toLowerCase() as QuestionDifficulty;
    return {
      order_index: idx + 1,
      question_text: String(q.question_text ?? '').trim() || `คำถามข้อที่ ${idx + 1}`,
      choice_a: String(q.choice_a ?? '').trim() || 'ตัวเลือก ก',
      choice_b: String(q.choice_b ?? '').trim() || 'ตัวเลือก ข',
      choice_c: String(q.choice_c ?? '').trim() || 'ตัวเลือก ค',
      choice_d: String(q.choice_d ?? '').trim() || 'ตัวเลือก ง',
      correct_choice: VALID_CHOICES.includes(rawCorrect) ? rawCorrect : 'A',
      explanation: String(q.explanation ?? '').trim(),
      difficulty: VALID_DIFFS.includes(rawDiff) ? rawDiff : 'medium',
    };
  });
}

export async function handleTeacherRoutes(
  request: Request,
  env: WorkerEnv,
  secret: string,
  subPath: string
): Promise<Response | null> {
  const url = new URL(request.url);
  const method = request.method;

  // POST /api/teacher/login
  if (method === 'POST' && subPath === '/login') {
    const body = await readJsonBody(request);
    const username = String(body.username ?? '').trim();
    const password = String(body.password ?? '');
    if (!username || !password) {
      return errorJson('กรุณากรอกชื่อผู้ใช้และรหัสผ่าน');
    }

    const row = await env.DB.prepare('SELECT id, username, password_hash, display_name FROM teachers WHERE username = ?')
      .bind(username)
      .first<{ id: number; username: string; password_hash: string; display_name: string }>();

    if (!row || !verifyPassword(password, row.password_hash)) {
      return errorJson('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง', 401);
    }

    const token = createSignedToken({ teacherId: row.id }, secret, 60 * 60 * 12);
    const cookie = buildCookieHeader(TEACHER_COOKIE_NAME, token, {
      maxAgeSeconds: 60 * 60 * 12,
      secure: isHttpsRequest(request),
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
    });

    return json(
      { teacher: { id: row.id, username: row.username, display_name: row.display_name } },
      200,
      { 'Set-Cookie': cookie }
    );
  }

  // POST /api/teacher/logout
  if (method === 'POST' && subPath === '/logout') {
    const cookie = buildCookieHeader(TEACHER_COOKIE_NAME, '', {
      maxAgeSeconds: 0,
      secure: isHttpsRequest(request),
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
    });
    return json({ ok: true }, 200, { 'Set-Cookie': cookie });
  }

  // All subsequent routes require teacher authentication
  const auth = await authenticateTeacher(request, env, secret);
  if ('error' in auth) return auth.error;
  const { teacher } = auth;

  // GET /api/teacher/me
  if (method === 'GET' && subPath === '/me') {
    return json({ teacher });
  }

  // GET /api/teacher/network-info
  if (method === 'GET' && subPath === '/network-info') {
    return json({ origins: [url.origin] });
  }

  // POST /api/teacher/change-password
  if (method === 'POST' && subPath === '/change-password') {
    const body = await readJsonBody(request);
    const currentPassword = String(body.current_password ?? '');
    const newPassword = String(body.new_password ?? '');
    if (newPassword.length < 6) {
      return errorJson('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
    }
    const row = await env.DB.prepare('SELECT id, password_hash FROM teachers WHERE id = ?')
      .bind(teacher.id)
      .first<{ id: number; password_hash: string }>();
    if (!row || !verifyPassword(currentPassword, row.password_hash)) {
      return errorJson('รหัสผ่านเดิมไม่ถูกต้อง');
    }
    await env.DB.prepare('UPDATE teachers SET password_hash = ? WHERE id = ?')
      .bind(hashPassword(newPassword), row.id)
      .run();
    return json({ ok: true });
  }

  // Subjects
  if (method === 'GET' && subPath === '/subjects') {
    const { results } = await env.DB.prepare('SELECT * FROM subjects ORDER BY code ASC, name ASC').all();
    return json({ subjects: results });
  }

  if (method === 'POST' && subPath === '/subjects') {
    const body = await readJsonBody(request);
    const code = String(body.code ?? '').trim();
    const name = String(body.name ?? '').trim();
    const description = String(body.description ?? '').trim();
    if (!code || !name) {
      return errorJson('กรุณากรอกรหัสวิชาและชื่อวิชา');
    }
    try {
      const res = await env.DB.prepare('INSERT INTO subjects (code, name, description) VALUES (?, ?, ?)')
        .bind(code, name, description)
        .run();
      const subject = await env.DB.prepare('SELECT * FROM subjects WHERE id = ?')
        .bind(Number(res.meta.last_row_id))
        .first();
      return json({ subject }, 201);
    } catch {
      return errorJson('รหัสวิชานี้มีอยู่ในระบบแล้ว', 409);
    }
  }

  const subjectDeleteMatch = subPath.match(/^\/subjects\/(\d+)$/);
  if (method === 'DELETE' && subjectDeleteMatch) {
    const id = Number(subjectDeleteMatch[1]);
    await env.DB.prepare('DELETE FROM subjects WHERE id = ?').bind(id).run();
    return json({ ok: true });
  }

  // Classrooms
  if (method === 'GET' && subPath === '/classrooms') {
    const { results } = await env.DB.prepare('SELECT * FROM classrooms ORDER BY grade_level ASC, name ASC').all();
    return json({ classrooms: results });
  }

  if (method === 'POST' && subPath === '/classrooms') {
    const body = await readJsonBody(request);
    const name = String(body.name ?? '').trim();
    const gradeLevel = String(body.grade_level ?? '').trim();
    if (!name) {
      return errorJson('กรุณากรอกชื่อห้องเรียน เช่น ม.1/1');
    }
    try {
      const res = await env.DB.prepare('INSERT INTO classrooms (name, grade_level) VALUES (?, ?)')
        .bind(name, gradeLevel)
        .run();
      const classroom = await env.DB.prepare('SELECT * FROM classrooms WHERE id = ?')
        .bind(Number(res.meta.last_row_id))
        .first();
      return json({ classroom }, 201);
    } catch {
      return errorJson('ห้องเรียนนี้มีอยู่ในระบบแล้ว', 409);
    }
  }

  const roomDeleteMatch = subPath.match(/^\/classrooms\/(\d+)$/);
  if (method === 'DELETE' && roomDeleteMatch) {
    const id = Number(roomDeleteMatch[1]);
    try {
      await env.DB.prepare('DELETE FROM classrooms WHERE id = ?').bind(id).run();
      return json({ ok: true });
    } catch {
      return errorJson('ไม่สามารถลบห้องเรียนที่มีประวัติการสอบแล้วได้', 409);
    }
  }

  // Exams list
  if (method === 'GET' && subPath === '/exams') {
    const subjectId = url.searchParams.get('subjectId') ? Number(url.searchParams.get('subjectId')) : null;
    const classroomId = url.searchParams.get('classroomId') ? Number(url.searchParams.get('classroomId')) : null;

    const examsSql = `SELECT e.*, s.code AS subject_code, s.name AS subject_name,
        (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count,
        (SELECT COUNT(*) FROM attempts a WHERE a.exam_id = e.id) AS attempt_count
       FROM exams e
       JOIN subjects s ON s.id = e.subject_id
       ${subjectId ? 'WHERE e.subject_id = ?' : ''}
       ORDER BY e.created_at DESC, e.id DESC`;

    const [{ results: exams }, { results: roomLinks }] = await Promise.all([
      (subjectId ? env.DB.prepare(examsSql).bind(subjectId) : env.DB.prepare(examsSql)).all<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT ec.exam_id, c.id AS classroom_id, c.name AS classroom_name
         FROM exam_classrooms ec
         JOIN classrooms c ON c.id = ec.classroom_id`
      ).all<{ exam_id: number; classroom_id: number; classroom_name: string }>(),
    ]);

    const roomsByExam = new Map<number, Array<{ id: number; name: string }>>();
    for (const r of roomLinks) {
      const list = roomsByExam.get(r.exam_id) ?? [];
      list.push({ id: r.classroom_id, name: r.classroom_name });
      roomsByExam.set(r.exam_id, list);
    }

    const mapped = exams
      .map((e) => {
        const rooms = roomsByExam.get(Number(e.id)) ?? [];
        return {
          ...e,
          shuffle_questions: Boolean(e.shuffle_questions),
          shuffle_choices: Boolean(e.shuffle_choices),
          show_score_to_student: Boolean(e.show_score_to_student),
          show_answers_to_student: Boolean(e.show_answers_to_student),
          is_active: Boolean(e.is_active),
          classroom_ids: rooms.map((r) => r.id),
          classroom_names: rooms.map((r) => r.name),
        };
      })
      .filter((e) => !classroomId || e.classroom_ids.includes(classroomId));

    return json({ exams: mapped });
  }

  // Create exam
  if (method === 'POST' && subPath === '/exams') {
    const body = await readJsonBody(request);
    const title = String(body.title ?? '').trim();
    const subjectId = Number(body.subject_id);
    const examCode = String(body.exam_code ?? '').trim().toUpperCase() || generateExamCode();
    const objectives = String(body.course_objectives ?? '').trim();
    const difficulty = (['easy', 'medium', 'hard', 'mixed'].includes(String(body.difficulty))
      ? body.difficulty
      : 'medium') as DifficultyLevel;
    const durationMinutes = Math.max(1, Math.min(300, Number(body.duration_minutes) || 30));
    const maxViolations = Math.max(1, Math.min(20, Number(body.max_violations) || 3));
    const classroomIds = Array.isArray(body.classroom_ids)
      ? body.classroom_ids.map(Number).filter((n) => Number.isFinite(n) && n > 0)
      : [];
    const questions = Array.isArray(body.questions) ? sanitizeQuestions(body.questions as QuestionTeacher[]) : [];

    if (!title || !subjectId) {
      return errorJson('กรุณาระบุชื่อชุดข้อสอบและรายวิชา');
    }
    if (classroomIds.length === 0) {
      return errorJson('กรุณาเลือกห้องเรียนที่อนุญาตให้เข้าสอบอย่างน้อย 1 ห้อง');
    }
    if (questions.length === 0) {
      return errorJson('กรุณาเพิ่มข้อสอบอย่างน้อย 1 ข้อ');
    }

    let examId: number;
    try {
      const insertRes = await env.DB.prepare(
        `INSERT INTO exams (
          exam_code, title, subject_id, course_objectives, difficulty,
          duration_minutes, max_violations, shuffle_questions, shuffle_choices,
          show_score_to_student, show_answers_to_student, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
        .bind(
          examCode,
          title,
          subjectId,
          objectives,
          difficulty,
          durationMinutes,
          maxViolations,
          body.shuffle_questions === false ? 0 : 1,
          body.shuffle_choices === false ? 0 : 1,
          body.show_score_to_student === false ? 0 : 1,
          body.show_answers_to_student ? 1 : 0
        )
        .run();
      examId = Number(insertRes.meta.last_row_id);
    } catch {
      return errorJson('รหัสชุดข้อสอบนี้ซ้ำกับชุดที่มีอยู่แล้ว กรุณาเปลี่ยนรหัสชุดข้อสอบ', 409);
    }

    const statements: D1PreparedStatement[] = [
      ...classroomIds.map((rId) =>
        env.DB.prepare('INSERT OR IGNORE INTO exam_classrooms (exam_id, classroom_id) VALUES (?, ?)').bind(examId, rId)
      ),
      ...questions.map((q) =>
        env.DB.prepare(
          `INSERT INTO questions (
            exam_id, order_index, question_text, choice_a, choice_b, choice_c, choice_d,
            correct_choice, explanation, difficulty
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          examId,
          q.order_index,
          q.question_text,
          q.choice_a,
          q.choice_b,
          q.choice_c,
          q.choice_d,
          q.correct_choice,
          q.explanation,
          q.difficulty
        )
      ),
    ];

    if (statements.length > 0) {
      await env.DB.batch(statements);
    }

    return json({ id: examId, exam_code: examCode }, 201);
  }

  // Single exam routes (/exams/:id, /exams/:id/toggle, /exams/:id/export)
  const examToggleMatch = subPath.match(/^\/exams\/(\d+)\/toggle$/);
  if (method === 'PATCH' && examToggleMatch) {
    const id = Number(examToggleMatch[1]);
    const body = await readJsonBody(request);
    const active = body.is_active ? 1 : 0;
    await env.DB.prepare('UPDATE exams SET is_active = ? WHERE id = ?').bind(active, id).run();
    return json({ ok: true, is_active: Boolean(active) });
  }

  const examExportMatch = subPath.match(/^\/exams\/(\d+)\/export$/);
  if (method === 'GET' && examExportMatch) {
    const examId = Number(examExportMatch[1]);
    const classroomId = url.searchParams.get('classroomId') ? Number(url.searchParams.get('classroomId')) : null;

    const exam = await env.DB.prepare('SELECT exam_code, title FROM exams WHERE id = ?')
      .bind(examId)
      .first<{ exam_code: string; title: string }>();
    if (!exam) {
      return errorJson('ไม่พบชุดข้อสอบ', 404);
    }

    const sql = `SELECT c.name AS classroom_name, a.student_no, a.student_code, a.student_name, a.status,
              a.score, a.total_questions, a.violation_count, a.started_at, a.submitted_at
       FROM attempts a
       JOIN classrooms c ON c.id = a.classroom_id
       WHERE a.exam_id = ? ${classroomId ? 'AND a.classroom_id = ?' : ''}
       ORDER BY c.name ASC, a.student_no ASC, CAST(a.student_code AS INTEGER) ASC, a.student_code ASC`;

    const { results: rows } = await (classroomId
      ? env.DB.prepare(sql).bind(examId, classroomId)
      : env.DB.prepare(sql).bind(examId)
    ).all<{
      classroom_name: string;
      student_no: number;
      student_code: string;
      student_name: string;
      status: string;
      score: number;
      total_questions: number;
      violation_count: number;
      started_at: string;
      submitted_at: string | null;
    }>();

    const escapeCsv = (val: unknown): string => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const header = [
      'ห้องเรียน',
      'เลขที่',
      'รหัสนักศึกษา',
      'ชื่อ-นามสกุล',
      'สถานะ',
      'คะแนน',
      'คะแนนเต็ม',
      'ร้อยละ',
      'ครั้งที่ละเมิด',
      'เวลาเริ่ม',
      'เวลาส่ง',
    ];
    const lines = [
      header.map(escapeCsv).join(','),
      ...rows.map((r) => {
        const pct = r.total_questions > 0 ? Math.round((r.score / r.total_questions) * 1000) / 10 : 0;
        return [
          r.classroom_name,
          r.student_no > 0 ? r.student_no : r.student_code,
          r.student_code,
          r.student_name,
          r.status,
          r.score,
          r.total_questions,
          `${pct}%`,
          r.violation_count,
          r.started_at,
          r.submitted_at ?? '',
        ]
          .map(escapeCsv)
          .join(',');
      }),
    ];

    return applySecurityHeaders(
      new Response(`\uFEFF${lines.join('\r\n')}`, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="exam-${exam.exam_code}.csv"`,
        },
      })
    );
  }

  const examIdMatch = subPath.match(/^\/exams\/(\d+)$/);
  if (examIdMatch) {
    const id = Number(examIdMatch[1]);

    if (method === 'GET') {
      const exam = await env.DB.prepare(
        `SELECT e.*, s.code AS subject_code, s.name AS subject_name
         FROM exams e
         JOIN subjects s ON s.id = e.subject_id
         WHERE e.id = ?`
      )
        .bind(id)
        .first<Record<string, unknown>>();

      if (!exam) {
        return errorJson('ไม่พบชุดข้อสอบ', 404);
      }

      const [{ results: rooms }, { results: questions }] = await Promise.all([
        env.DB.prepare(
          `SELECT c.id, c.name FROM exam_classrooms ec
           JOIN classrooms c ON c.id = ec.classroom_id
           WHERE ec.exam_id = ?`
        )
          .bind(id)
          .all<{ id: number; name: string }>(),
        env.DB.prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC, id ASC')
          .bind(id)
          .all(),
      ]);

      return json({
        exam: {
          ...exam,
          shuffle_questions: Boolean(exam.shuffle_questions),
          shuffle_choices: Boolean(exam.shuffle_choices),
          show_score_to_student: Boolean(exam.show_score_to_student),
          show_answers_to_student: Boolean(exam.show_answers_to_student),
          is_active: Boolean(exam.is_active),
          classroom_ids: rooms.map((r) => r.id),
          classroom_names: rooms.map((r) => r.name),
        },
        questions,
      });
    }

    if (method === 'PUT') {
      const existing = await env.DB.prepare('SELECT id FROM exams WHERE id = ?').bind(id).first();
      if (!existing) return errorJson('ไม่พบชุดข้อสอบ', 404);

      const body = await readJsonBody(request);
      const title = String(body.title ?? '').trim();
      const subjectId = Number(body.subject_id);
      const objectives = String(body.course_objectives ?? '').trim();
      const difficulty = (['easy', 'medium', 'hard', 'mixed'].includes(String(body.difficulty))
        ? body.difficulty
        : 'medium') as DifficultyLevel;
      const durationMinutes = Math.max(1, Math.min(300, Number(body.duration_minutes) || 30));
      const maxViolations = Math.max(1, Math.min(20, Number(body.max_violations) || 3));
      const classroomIds = Array.isArray(body.classroom_ids)
        ? body.classroom_ids.map(Number).filter((n) => Number.isFinite(n) && n > 0)
        : [];
      const questions = Array.isArray(body.questions) ? sanitizeQuestions(body.questions as QuestionTeacher[]) : [];

      if (!title || !subjectId || classroomIds.length === 0 || questions.length === 0) {
        return errorJson('ข้อมูลชุดข้อสอบไม่ครบถ้วน');
      }

      const statements: D1PreparedStatement[] = [
        env.DB.prepare(
          `UPDATE exams
           SET title = ?, subject_id = ?, course_objectives = ?, difficulty = ?,
               duration_minutes = ?, max_violations = ?, shuffle_questions = ?, shuffle_choices = ?,
               show_score_to_student = ?, show_answers_to_student = ?
           WHERE id = ?`
        ).bind(
          title,
          subjectId,
          objectives,
          difficulty,
          durationMinutes,
          maxViolations,
          body.shuffle_questions === false ? 0 : 1,
          body.shuffle_choices === false ? 0 : 1,
          body.show_score_to_student === false ? 0 : 1,
          body.show_answers_to_student ? 1 : 0,
          id
        ),
        env.DB.prepare('DELETE FROM exam_classrooms WHERE exam_id = ?').bind(id),
        ...classroomIds.map((rId) =>
          env.DB.prepare('INSERT OR IGNORE INTO exam_classrooms (exam_id, classroom_id) VALUES (?, ?)').bind(id, rId)
        ),
        env.DB.prepare('DELETE FROM questions WHERE exam_id = ?').bind(id),
        ...questions.map((q) =>
          env.DB.prepare(
            `INSERT INTO questions (
              exam_id, order_index, question_text, choice_a, choice_b, choice_c, choice_d,
              correct_choice, explanation, difficulty
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            id,
            q.order_index,
            q.question_text,
            q.choice_a,
            q.choice_b,
            q.choice_c,
            q.choice_d,
            q.correct_choice,
            q.explanation,
            q.difficulty
          )
        ),
      ];

      await env.DB.batch(statements);
      return json({ ok: true, id });
    }

    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM exams WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
  }

  // AI settings
  if (method === 'GET' && subPath === '/ai-settings') {
    const settings = await getPublicAISettings(env);
    return json({ settings });
  }

  if (method === 'PUT' && subPath === '/ai-settings') {
    const body = await readJsonBody(request);
    const rawProvider = String(body.provider ?? 'demo') as AIProvider;
    const provider: AIProvider = ['demo', 'gemini', 'openai'].includes(rawProvider) ? rawProvider : 'demo';
    const settings = await saveAISettings(env, {
      provider,
      model: typeof body.model === 'string' ? body.model : undefined,
      base_url: typeof body.base_url === 'string' ? body.base_url : undefined,
      api_key: typeof body.api_key === 'string' ? body.api_key : undefined,
      clear_api_key: Boolean(body.clear_api_key),
    });
    return json({ settings });
  }

  // Syllabus / PDF / DOCX / TXT / Raw Text parser
  if (method === 'POST' && (subPath === '/parse-pdf' || subPath === '/parse-syllabus')) {
    const contentType = request.headers.get('content-type') ?? '';
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const entry = form.get('file');
      if (!entry || typeof entry === 'string') {
        return errorJson('กรุณาอัปโหลดไฟล์คำอธิบายรายวิชา (.pdf, .docx หรือ .txt)');
      }
      if (entry.size > 10 * 1024 * 1024) {
        return errorJson('ขนาดไฟล์ต้องไม่เกิน 10 MB');
      }
      try {
        const buf = new Uint8Array(await entry.arrayBuffer());
        const result = await extractSyllabusFromBytes(buf, entry.name, entry.type);
        return json({
          total_pages: result.totalPages,
          raw_text: result.rawText,
          parsed: result.parsed,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ได้';
        return errorJson(message);
      }
    }

    const body = await readJsonBody(request);
    const textInput = cleanSyllabusText(String(body.raw_text ?? body.text ?? ''));
    if (!textInput) {
      return errorJson('กรุณาอัปโหลดไฟล์หรือวางข้อความคำอธิบายรายวิชา');
    }
    return json({
      total_pages: 1,
      raw_text: textInput,
      parsed: parseVocationalSyllabusText(textInput),
    });
  }

  // AI Question Generator
  if (method === 'POST' && subPath === '/ai-generate') {
    const body = await readJsonBody(request);
    const subjectId = Number(body.subject_id);
    const subjectNameFromBody = String(body.subject_name ?? '').trim();
    const title = String(body.title ?? '').trim();
    const objectives = String(body.course_objectives ?? '').trim();
    const count = Number(body.count) || 5;
    const difficulty = (['easy', 'medium', 'hard', 'mixed'].includes(String(body.difficulty))
      ? body.difficulty
      : 'mixed') as DifficultyLevel;
    const extraPrompt = String(body.extra_prompt ?? '').trim();
    const appliedMode = Boolean(body.applied_mode);
    const rawBreakdown = body.difficulty_breakdown as DifficultyBreakdown | undefined;
    const difficultyBreakdown =
      rawBreakdown && typeof rawBreakdown === 'object'
        ? {
            easy: Number(rawBreakdown.easy) || 0,
            medium: Number(rawBreakdown.medium) || 0,
            hard: Number(rawBreakdown.hard) || 0,
            applied: Number(rawBreakdown.applied) || 0,
          }
        : undefined;

    let subjectName = subjectNameFromBody;
    if (!subjectName && subjectId) {
      const sub = await env.DB.prepare('SELECT name FROM subjects WHERE id = ?')
        .bind(subjectId)
        .first<{ name: string }>();
      subjectName = sub?.name ?? 'รายวิชาทั่วไป';
    }
    if (!subjectName) subjectName = 'รายวิชาทั่วไป';

    if (!title) {
      return errorJson('กรุณากรอกหัวเรื่องที่ต้องการออกข้อสอบ');
    }

    try {
      const result = await generateQuestionsWithAI(env, {
        subjectName,
        title,
        objectives,
        count,
        difficulty,
        difficultyBreakdown,
        appliedMode,
        extraPrompt,
      });
      return json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดระหว่างสร้างข้อสอบด้วย AI';
      return errorJson(message, 502);
    }
  }

  // Live Monitor
  if (method === 'GET' && subPath === '/monitor') {
    const subjectId = url.searchParams.get('subjectId') ? Number(url.searchParams.get('subjectId')) : null;
    const classroomId = url.searchParams.get('classroomId') ? Number(url.searchParams.get('classroomId')) : null;
    const examId = url.searchParams.get('examId') ? Number(url.searchParams.get('examId')) : null;

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (subjectId) {
      conditions.push('e.subject_id = ?');
      params.push(subjectId);
    }
    if (classroomId) {
      conditions.push('a.classroom_id = ?');
      params.push(classroomId);
    }
    if (examId) {
      conditions.push('a.exam_id = ?');
      params.push(examId);
    }
    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const attemptsSql = `SELECT a.id, a.exam_id, a.classroom_id, a.student_no, a.student_code, a.student_name,
              a.status, a.score, a.total_questions, a.violation_count, a.question_order_json,
              a.started_at, a.submitted_at,
              e.exam_code, e.title AS exam_title,
              c.name AS classroom_name,
              s.name AS subject_name
       FROM attempts a
       JOIN exams e ON e.id = a.exam_id
       JOIN subjects s ON s.id = e.subject_id
       JOIN classrooms c ON c.id = a.classroom_id
       ${whereSql}
       ORDER BY c.name ASC, a.student_no ASC, CAST(a.student_code AS INTEGER) ASC, a.student_code ASC`;

    const questionsSql = `SELECT q.id, q.exam_id, q.order_index
       FROM questions q
       ${examId ? 'WHERE q.exam_id = ?' : subjectId ? 'JOIN exams e ON e.id = q.exam_id WHERE e.subject_id = ?' : ''}
       ORDER BY q.order_index ASC, q.id ASC`;

    const answersSql = `SELECT aa.attempt_id, aa.question_id, aa.selected_choice, aa.is_correct
       FROM attempt_answers aa
       JOIN attempts a ON a.id = aa.attempt_id
       JOIN exams e ON e.id = a.exam_id
       ${whereSql}`;

    const qParams: unknown[] = examId ? [examId] : subjectId ? [subjectId] : [];

    const [{ results: attempts }, { results: qRows }, { results: ansRows }] = await Promise.all([
      env.DB.prepare(attemptsSql).bind(...params).all<{
        id: number;
        exam_id: number;
        classroom_id: number;
        student_no: number;
        student_code: string;
        student_name: string;
        status: AttemptStatus;
        score: number;
        total_questions: number;
        violation_count: number;
        question_order_json: string;
        started_at: string;
        submitted_at: string | null;
        exam_code: string;
        exam_title: string;
        classroom_name: string;
        subject_name: string;
      }>(),
      env.DB.prepare(questionsSql).bind(...qParams).all<{ id: number; exam_id: number; order_index: number }>(),
      env.DB.prepare(answersSql).bind(...params).all<{
        attempt_id: number;
        question_id: number;
        selected_choice: string | null;
        is_correct: number;
      }>(),
    ]);

    const questionIdsByExam = new Map<number, number[]>();
    for (const q of qRows) {
      const list = questionIdsByExam.get(q.exam_id) ?? [];
      list.push(q.id);
      questionIdsByExam.set(q.exam_id, list);
    }

    const ansByAttempt = new Map<number, Map<number, { selected_choice: string | null; is_correct: number }>>();
    for (const ans of ansRows) {
      let inner = ansByAttempt.get(ans.attempt_id);
      if (!inner) {
        inner = new Map();
        ansByAttempt.set(ans.attempt_id, inner);
      }
      inner.set(ans.question_id, { selected_choice: ans.selected_choice, is_correct: ans.is_correct });
    }

    const participants: MonitorParticipantItem[] = attempts.map((a) => {
      let orderIds: number[] = [];
      try {
        orderIds = JSON.parse(a.question_order_json) as number[];
      } catch {
        orderIds = questionIdsByExam.get(a.exam_id) ?? [];
      }
      if (!Array.isArray(orderIds) || orderIds.length === 0) {
        orderIds = questionIdsByExam.get(a.exam_id) ?? [];
      }
      const aMap = ansByAttempt.get(a.id) ?? new Map();
      const isFinished = a.status !== 'in_progress';
      let answeredCount = 0;

      const pills: MonitorQuestionPill[] = orderIds.map((qId, idx) => {
        const ans = aMap.get(qId);
        const answered = Boolean(ans?.selected_choice);
        if (answered) answeredCount++;
        return {
          question_id: qId,
          order_number: idx + 1,
          answered,
          is_correct: isFinished ? Boolean(ans?.is_correct) : null,
        };
      });

      return {
        id: a.id,
        exam_id: a.exam_id,
        exam_code: a.exam_code,
        exam_title: a.exam_title,
        subject_name: a.subject_name,
        classroom_id: a.classroom_id,
        classroom_name: a.classroom_name,
        student_no: a.student_no,
        student_code: a.student_code,
        student_name: a.student_name,
        status: a.status,
        score: a.score,
        total_questions: a.total_questions || orderIds.length,
        answered_count: answeredCount,
        violation_count: a.violation_count,
        started_at: a.started_at,
        submitted_at: a.submitted_at,
        pills,
      };
    });

    return json({ participants });
  }

  // Attempt reset & unlock & list & detail
  const resetMatch = subPath.match(/^\/attempts\/(\d+)\/reset$/);
  if (method === 'POST' && resetMatch) {
    const attemptId = Number(resetMatch[1]);
    const body = await readJsonBody(request);
    const mode = body.mode === 'reset_fresh' ? 'reset_fresh' : 'unlock';

    const existing = await env.DB.prepare('SELECT id FROM attempts WHERE id = ?').bind(attemptId).first();
    if (!existing) return errorJson('ไม่พบข้อมูลการสอบของนักเรียนคนนี้', 404);

    if (mode === 'reset_fresh') {
      await env.DB.prepare('DELETE FROM attempts WHERE id = ?').bind(attemptId).run();
    } else {
      await env.DB.prepare(
        `UPDATE attempts
         SET status = 'in_progress', violation_count = 0, submitted_at = NULL
         WHERE id = ?`
      )
        .bind(attemptId)
        .run();
    }
    return json({ ok: true, mode });
  }

  const unlockMatch = subPath.match(/^\/attempts\/(\d+)\/unlock$/);
  if (method === 'POST' && unlockMatch) {
    const attemptId = Number(unlockMatch[1]);
    await env.DB.prepare("UPDATE attempts SET status = 'in_progress', violation_count = 0 WHERE id = ?")
      .bind(attemptId)
      .run();
    return json({ ok: true });
  }

  if (method === 'GET' && subPath === '/attempts') {
    const subjectId = url.searchParams.get('subjectId') ? Number(url.searchParams.get('subjectId')) : null;
    const classroomId = url.searchParams.get('classroomId') ? Number(url.searchParams.get('classroomId')) : null;
    const examId = url.searchParams.get('examId') ? Number(url.searchParams.get('examId')) : null;

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (subjectId) {
      conditions.push('e.subject_id = ?');
      params.push(subjectId);
    }
    if (classroomId) {
      conditions.push('a.classroom_id = ?');
      params.push(classroomId);
    }
    if (examId) {
      conditions.push('a.exam_id = ?');
      params.push(examId);
    }
    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const { results } = await env.DB.prepare(
      `SELECT a.id, a.exam_id, a.classroom_id, a.student_no, a.student_code, a.student_name,
              a.status, a.score, a.total_questions,
              ROUND(CASE WHEN a.total_questions > 0 THEN (CAST(a.score AS REAL) / a.total_questions) * 100.0 ELSE 0 END, 1) AS percentage,
              a.violation_count, a.started_at, a.submitted_at, a.device_info,
              e.exam_code, e.title AS exam_title, e.subject_id,
              c.name AS classroom_name,
              s.name AS subject_name
       FROM attempts a
       JOIN exams e ON e.id = a.exam_id
       JOIN subjects s ON s.id = e.subject_id
       JOIN classrooms c ON c.id = a.classroom_id
       ${whereSql}
       ORDER BY c.name ASC, a.student_no ASC, CAST(a.student_code AS INTEGER) ASC, a.student_code ASC`
    )
      .bind(...params)
      .all();

    return json({ attempts: results });
  }

  const attemptDetailMatch = subPath.match(/^\/attempts\/(\d+)$/);
  if (method === 'GET' && attemptDetailMatch) {
    const attemptId = Number(attemptDetailMatch[1]);
    const attempt = await env.DB.prepare(
      `SELECT a.id, a.exam_id, a.classroom_id, a.student_no, a.student_code, a.student_name,
              a.status, a.score, a.total_questions,
              ROUND(CASE WHEN a.total_questions > 0 THEN (CAST(a.score AS REAL) / a.total_questions) * 100.0 ELSE 0 END, 1) AS percentage,
              a.violation_count, a.started_at, a.submitted_at, a.device_info,
              e.exam_code, e.title AS exam_title, e.subject_id,
              c.name AS classroom_name,
              s.name AS subject_name
       FROM attempts a
       JOIN exams e ON e.id = a.exam_id
       JOIN subjects s ON s.id = e.subject_id
       JOIN classrooms c ON c.id = a.classroom_id
       WHERE a.id = ?`
    )
      .bind(attemptId)
      .first<AttemptDetailResponse['attempt']>();

    if (!attempt) {
      return errorJson('ไม่พบข้อมูลการทำข้อสอบ', 404);
    }

    const [answers, { results: violations }] = await Promise.all([
      buildAttemptReview(env, attemptId),
      env.DB.prepare('SELECT id, event_type, detail, created_at FROM violation_logs WHERE attempt_id = ? ORDER BY id DESC')
        .bind(attemptId)
        .all<ViolationLogItem>(),
    ]);

    const payload: AttemptDetailResponse = { attempt, answers, violations };
    return json(payload);
  }

  // Analytics
  if (method === 'GET' && subPath === '/analytics') {
    const subjectId = url.searchParams.get('subjectId') ? Number(url.searchParams.get('subjectId')) : null;
    const classroomId = url.searchParams.get('classroomId') ? Number(url.searchParams.get('classroomId')) : null;
    const examId = url.searchParams.get('examId') ? Number(url.searchParams.get('examId')) : null;

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (subjectId) {
      conditions.push('e.subject_id = ?');
      params.push(subjectId);
    }
    if (classroomId) {
      conditions.push('a.classroom_id = ?');
      params.push(classroomId);
    }
    if (examId) {
      conditions.push('a.exam_id = ?');
      params.push(examId);
    }
    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const { results: rows } = await env.DB.prepare(
      `SELECT a.id, a.exam_id, a.classroom_id, a.status, a.score, a.total_questions, a.violation_count,
              e.subject_id, s.code AS subject_code, s.name AS subject_name, c.name AS classroom_name
       FROM attempts a
       JOIN exams e ON e.id = a.exam_id
       JOIN subjects s ON s.id = e.subject_id
       JOIN classrooms c ON c.id = a.classroom_id
       ${whereSql}`
    )
      .bind(...params)
      .all<{
        id: number;
        exam_id: number;
        classroom_id: number;
        status: AttemptStatus;
        score: number;
        total_questions: number;
        violation_count: number;
        subject_id: number;
        subject_code: string;
        subject_name: string;
        classroom_name: string;
      }>();

    const completed = rows.filter((r) => r.status !== 'in_progress');
    const percentages = completed
      .map((r) => (r.total_questions > 0 ? (r.score / r.total_questions) * 100 : 0))
      .sort((a, b) => a - b);

    const avgPct =
      percentages.length > 0
        ? Math.round((percentages.reduce((acc, v) => acc + v, 0) / percentages.length) * 10) / 10
        : 0;
    const avgScore =
      completed.length > 0
        ? Math.round((completed.reduce((acc, r) => acc + r.score, 0) / completed.length) * 100) / 100
        : 0;

    let medianPct = 0;
    if (percentages.length > 0) {
      const mid = Math.floor(percentages.length / 2);
      medianPct =
        percentages.length % 2 !== 0
          ? Math.round(percentages[mid] * 10) / 10
          : Math.round(((percentages[mid - 1] + percentages[mid]) / 2) * 10) / 10;
    }

    const passCount = percentages.filter((p) => p >= 50).length;
    const totalViolations = rows.reduce((acc, r) => acc + r.violation_count, 0);

    const roomMap = new Map<number, typeof rows>();
    for (const r of rows) {
      const list = roomMap.get(r.classroom_id) ?? [];
      list.push(r);
      roomMap.set(r.classroom_id, list);
    }

    const byRoom: RoomStats[] = Array.from(roomMap.entries()).map(([roomId, items]) => {
      const comp = items.filter((i) => i.status !== 'in_progress');
      const pcts = comp.map((i) => (i.total_questions > 0 ? (i.score / i.total_questions) * 100 : 0));
      const meanPct = pcts.length > 0 ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : 0;
      const meanScore =
        comp.length > 0 ? Math.round((comp.reduce((a, b) => a + b.score, 0) / comp.length) * 100) / 100 : 0;
      return {
        classroom_id: roomId,
        classroom_name: items[0].classroom_name,
        participant_count: items.length,
        completed_count: comp.length,
        in_progress_count: items.length - comp.length,
        flagged_count: items.filter((i) => i.violation_count > 0 || i.status === 'auto_submitted' || i.status === 'locked')
          .length,
        average_score: meanScore,
        average_percentage: meanPct,
        min_percentage: pcts.length > 0 ? Math.round(Math.min(...pcts) * 10) / 10 : 0,
        max_percentage: pcts.length > 0 ? Math.round(Math.max(...pcts) * 10) / 10 : 0,
        pass_rate: pcts.length > 0 ? Math.round((pcts.filter((p) => p >= 50).length / pcts.length) * 1000) / 10 : 0,
      };
    });

    const subjectMap = new Map<number, typeof rows>();
    for (const r of rows) {
      const list = subjectMap.get(r.subject_id) ?? [];
      list.push(r);
      subjectMap.set(r.subject_id, list);
    }

    const bySubject: SubjectStats[] = Array.from(subjectMap.entries()).map(([sId, items]) => {
      const comp = items.filter((i) => i.status !== 'in_progress');
      const pcts = comp.map((i) => (i.total_questions > 0 ? (i.score / i.total_questions) * 100 : 0));
      const examIds = new Set(items.map((i) => i.exam_id));
      return {
        subject_id: sId,
        subject_code: items[0].subject_code,
        subject_name: items[0].subject_name,
        exam_count: examIds.size,
        participant_count: items.length,
        completed_count: comp.length,
        average_percentage:
          pcts.length > 0 ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : 0,
        pass_rate: pcts.length > 0 ? Math.round((pcts.filter((p) => p >= 50).length / pcts.length) * 1000) / 10 : 0,
      };
    });

    let questionAnalysis: AnalyticsResponse['question_analysis'] = [];
    if (examId) {
      const [{ results: questions }, { results: ansRows }] = await Promise.all([
        env.DB.prepare(
          'SELECT id, order_index, question_text, correct_choice, difficulty FROM questions WHERE exam_id = ? ORDER BY order_index ASC'
        )
          .bind(examId)
          .all<{
            id: number;
            order_index: number;
            question_text: string;
            correct_choice: ChoiceKey;
            difficulty: QuestionDifficulty;
          }>(),
        completed.length > 0
          ? (classroomId
              ? env.DB.prepare(
                  `SELECT aa.question_id, aa.selected_choice, aa.is_correct
                   FROM attempt_answers aa
                   JOIN attempts a ON a.id = aa.attempt_id
                   WHERE a.exam_id = ? AND a.status != 'in_progress' AND a.classroom_id = ?`
                ).bind(examId, classroomId)
              : env.DB.prepare(
                  `SELECT aa.question_id, aa.selected_choice, aa.is_correct
                   FROM attempt_answers aa
                   JOIN attempts a ON a.id = aa.attempt_id
                   WHERE a.exam_id = ? AND a.status != 'in_progress'`
                ).bind(examId)
            ).all<{ question_id: number; selected_choice: ChoiceKey | null; is_correct: number }>()
          : Promise.resolve({ results: [] as Array<{ question_id: number; selected_choice: ChoiceKey | null; is_correct: number }> }),
      ]);

      questionAnalysis = questions.map((q) => {
        const qAns = ansRows.filter((a) => a.question_id === q.id);
        const choiceCounts: Record<ChoiceKey, number> = { A: 0, B: 0, C: 0, D: 0 };
        let correctCount = 0;
        let wrongCount = 0;
        for (const a of qAns) {
          if (a.selected_choice && a.selected_choice in choiceCounts) {
            choiceCounts[a.selected_choice]++;
          }
          if (a.is_correct) correctCount++;
          else wrongCount++;
        }
        const totalAnswered = qAns.length;
        return {
          question_id: q.id,
          order_index: q.order_index,
          question_text: q.question_text,
          correct_choice: q.correct_choice,
          difficulty: q.difficulty,
          total_answered: totalAnswered,
          correct_count: correctCount,
          wrong_count: wrongCount,
          correct_rate: totalAnswered > 0 ? Math.round((correctCount / totalAnswered) * 1000) / 10 : 0,
          choice_counts: choiceCounts,
        };
      });
    }

    const response: AnalyticsResponse = {
      overview: {
        total_participants: rows.length,
        completed_count: completed.length,
        in_progress_count: rows.length - completed.length,
        auto_submitted_or_locked_count: rows.filter((r) => r.status === 'auto_submitted' || r.status === 'locked')
          .length,
        average_score: avgScore,
        average_percentage: avgPct,
        median_percentage: medianPct,
        min_percentage: percentages.length > 0 ? Math.round(percentages[0] * 10) / 10 : 0,
        max_percentage: percentages.length > 0 ? Math.round(percentages[percentages.length - 1] * 10) / 10 : 0,
        pass_rate: percentages.length > 0 ? Math.round((passCount / percentages.length) * 1000) / 10 : 0,
        total_violations: totalViolations,
      },
      by_subject: bySubject,
      by_room: byRoom,
      question_analysis: questionAnalysis,
    };

    return json(response);
  }

  return null;
}
