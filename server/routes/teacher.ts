import crypto from 'node:crypto';
import os from 'node:os';
import { Router } from 'express';
import multer from 'multer';
import type { DatabaseSync } from 'node:sqlite';
import {
  createSignedToken,
  hashPassword,
  requireTeacherAuth,
  TEACHER_COOKIE_NAME,
  verifyPassword,
  type AuthenticatedRequest,
} from '../auth.js';
import { generateQuestionsWithAI, getPublicAISettings, saveAISettings } from '../services/aiGenerator.js';
import { extractTextFromPdfBuffer } from '../services/pdfExtractor.js';
import { extractSyllabusFromFile, parseVocationalSyllabusText } from '../services/syllabusParser.js';
import { buildAttemptReview } from '../services/grading.js';
import type {
  AIProvider,
  AnalyticsResponse,
  AttemptSummary,
  ChoiceKey,
  DifficultyBreakdown,
  DifficultyLevel,
  MonitorParticipantItem,
  QuestionDifficulty,
  QuestionTeacher,
  RoomStats,
  SubjectStats,
} from '../../shared/types.js';

function isHttpsRequest(req: import('express').Request): boolean {
  return req.secure || req.get('x-forwarded-proto') === 'https';
}

function generateExamCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[crypto.randomInt(0, chars.length)];
  }
  return out;
}

export function createTeacherRouter(db: DatabaseSync, sessionSecret: string): Router {
  const router = Router();
  const auth = requireTeacherAuth(db, sessionSecret);
  const uploadPdf = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
  });

  router.post('/login', (req, res) => {
    const username = String(req.body?.username ?? '').trim();
    const password = String(req.body?.password ?? '');
    if (!username || !password) {
      res.status(400).json({ error: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน' });
      return;
    }

    const row = db
      .prepare('SELECT id, username, password_hash, display_name FROM teachers WHERE username = ?')
      .get(username) as { id: number; username: string; password_hash: string; display_name: string } | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
      return;
    }

    const token = createSignedToken({ teacherId: row.id }, sessionSecret, 60 * 60 * 12);
    res.cookie(TEACHER_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttpsRequest(req),
      path: '/',
      maxAge: 1000 * 60 * 60 * 12,
    });

    res.json({
      teacher: { id: row.id, username: row.username, display_name: row.display_name },
    });
  });

  router.post('/logout', (req, res) => {
    res.clearCookie(TEACHER_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttpsRequest(req),
      path: '/',
    });
    res.json({ ok: true });
  });

  router.get('/me', auth, (req: AuthenticatedRequest, res) => {
    res.json({ teacher: req.teacher });
  });

  router.get('/network-info', auth, (req, res) => {
    const hostHeader = req.get('host') || 'localhost:3001';
    const portMatch = hostHeader.match(/:(\d+)$/);
    const port = portMatch ? portMatch[1] : process.env.PORT || '3001';
    const protocol = req.secure || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http';

    const origins = new Set<string>();
    const interfaces = os.networkInterfaces();
    for (const items of Object.values(interfaces)) {
      if (!items) continue;
      for (const info of items) {
        if (info.family === 'IPv4' && !info.internal) {
          origins.add(`${protocol}://${info.address}:${port}`);
        }
      }
    }
    origins.add(`${protocol}://${hostHeader}`);

    res.json({ origins: Array.from(origins) });
  });

  router.post('/change-password', auth, (req: AuthenticatedRequest, res) => {
    const currentPassword = String(req.body?.current_password ?? '');
    const newPassword = String(req.body?.new_password ?? '');
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร' });
      return;
    }
    const row = db
      .prepare('SELECT id, password_hash FROM teachers WHERE id = ?')
      .get(req.teacher!.id) as { id: number; password_hash: string } | undefined;
    if (!row || !verifyPassword(currentPassword, row.password_hash)) {
      res.status(400).json({ error: 'รหัสผ่านเดิมไม่ถูกต้อง' });
      return;
    }
    db.prepare('UPDATE teachers SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), row.id);
    res.json({ ok: true });
  });

  // Subjects
  router.get('/subjects', auth, (_req, res) => {
    const rows = db.prepare('SELECT * FROM subjects ORDER BY code ASC, name ASC').all();
    res.json({ subjects: rows });
  });

  router.post('/subjects', auth, (req, res) => {
    const code = String(req.body?.code ?? '').trim();
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    if (!code || !name) {
      res.status(400).json({ error: 'กรุณากรอกรหัสวิชาและชื่อวิชา' });
      return;
    }
    try {
      const result = db
        .prepare('INSERT INTO subjects (code, name, description) VALUES (?, ?, ?)')
        .run(code, name, description);
      const subject = db.prepare('SELECT * FROM subjects WHERE id = ?').get(result.lastInsertRowid);
      res.status(201).json({ subject });
    } catch {
      res.status(409).json({ error: 'รหัสวิชานี้มีอยู่ในระบบแล้ว' });
    }
  });

  router.delete('/subjects/:id', auth, (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // Classrooms
  router.get('/classrooms', auth, (_req, res) => {
    const rows = db.prepare('SELECT * FROM classrooms ORDER BY grade_level ASC, name ASC').all();
    res.json({ classrooms: rows });
  });

  router.post('/classrooms', auth, (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const gradeLevel = String(req.body?.grade_level ?? '').trim();
    if (!name) {
      res.status(400).json({ error: 'กรุณากรอกชื่อห้องเรียน เช่น ม.1/1' });
      return;
    }
    try {
      const result = db
        .prepare('INSERT INTO classrooms (name, grade_level) VALUES (?, ?)')
        .run(name, gradeLevel);
      const classroom = db.prepare('SELECT * FROM classrooms WHERE id = ?').get(result.lastInsertRowid);
      res.status(201).json({ classroom });
    } catch {
      res.status(409).json({ error: 'ห้องเรียนนี้มีอยู่ในระบบแล้ว' });
    }
  });

  router.delete('/classrooms/:id', auth, (req, res) => {
    const id = Number(req.params.id);
    try {
      db.prepare('DELETE FROM classrooms WHERE id = ?').run(id);
      res.json({ ok: true });
    } catch {
      res.status(409).json({ error: 'ไม่สามารถลบห้องเรียนที่มีประวัติการสอบแล้วได้' });
    }
  });

  // Exams
  router.get('/exams', auth, (req, res) => {
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
    const classroomId = req.query.classroomId ? Number(req.query.classroomId) : null;

    const exams = db
      .prepare(
        `SELECT e.*, s.code AS subject_code, s.name AS subject_name,
          (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count,
          (SELECT COUNT(*) FROM attempts a WHERE a.exam_id = e.id) AS attempt_count
         FROM exams e
         JOIN subjects s ON s.id = e.subject_id
         ${subjectId ? 'WHERE e.subject_id = ?' : ''}
         ORDER BY e.created_at DESC, e.id DESC`
      )
      .all(...(subjectId ? [subjectId] : [])) as Array<Record<string, unknown>>;

    const roomLinks = db
      .prepare(
        `SELECT ec.exam_id, c.id AS classroom_id, c.name AS classroom_name
         FROM exam_classrooms ec
         JOIN classrooms c ON c.id = ec.classroom_id`
      )
      .all() as Array<{ exam_id: number; classroom_id: number; classroom_name: string }>;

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

    res.json({ exams: mapped });
  });

  router.get('/exams/:id', auth, (req, res) => {
    const id = Number(req.params.id);
    const exam = db
      .prepare(
        `SELECT e.*, s.code AS subject_code, s.name AS subject_name
         FROM exams e
         JOIN subjects s ON s.id = e.subject_id
         WHERE e.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;

    if (!exam) {
      res.status(404).json({ error: 'ไม่พบชุดข้อสอบ' });
      return;
    }

    const rooms = db
      .prepare(
        `SELECT c.id, c.name FROM exam_classrooms ec
         JOIN classrooms c ON c.id = ec.classroom_id
         WHERE ec.exam_id = ?`
      )
      .all(id) as Array<{ id: number; name: string }>;

    const questions = db
      .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC, id ASC')
      .all(id);

    res.json({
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
  });

  router.post('/exams', auth, (req, res) => {
    const body = req.body ?? {};
    const title = String(body.title ?? '').trim();
    const subjectId = Number(body.subject_id);
    const examCode = String(body.exam_code ?? '').trim().toUpperCase() || generateExamCode();
    const objectives = String(body.course_objectives ?? '').trim();
    const difficulty = (['easy', 'medium', 'hard', 'mixed'].includes(body.difficulty)
      ? body.difficulty
      : 'medium') as DifficultyLevel;
    const durationMinutes = Math.max(1, Math.min(300, Number(body.duration_minutes) || 30));
    const maxViolations = Math.max(1, Math.min(20, Number(body.max_violations) || 3));
    const classroomIds = Array.isArray(body.classroom_ids) ? body.classroom_ids.map(Number).filter(Boolean) : [];
    const questions = Array.isArray(body.questions) ? (body.questions as QuestionTeacher[]) : [];

    if (!title || !subjectId) {
      res.status(400).json({ error: 'กรุณาระบุชื่อชุดข้อสอบและรายวิชา' });
      return;
    }
    if (classroomIds.length === 0) {
      res.status(400).json({ error: 'กรุณาเลือกห้องเรียนที่อนุญาตให้เข้าสอบอย่างน้อย 1 ห้อง' });
      return;
    }
    if (questions.length === 0) {
      res.status(400).json({ error: 'กรุณาเพิ่มข้อสอบอย่างน้อย 1 ข้อ' });
      return;
    }

    try {
      db.exec('BEGIN');
      const result = db
        .prepare(
          `INSERT INTO exams (
            exam_code, title, subject_id, course_objectives, difficulty,
            duration_minutes, max_violations, shuffle_questions, shuffle_choices,
            show_score_to_student, show_answers_to_student, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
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
          body.show_answers_to_student === true ? 1 : 0,
          body.is_active === false ? 0 : 1
        );

      const examId = Number(result.lastInsertRowid);
      const linkStmt = db.prepare('INSERT INTO exam_classrooms (exam_id, classroom_id) VALUES (?, ?)');
      for (const roomId of classroomIds) {
        linkStmt.run(examId, roomId);
      }

      const qStmt = db.prepare(
        `INSERT INTO questions (
          exam_id, order_index, question_text, choice_a, choice_b, choice_c, choice_d,
          correct_choice, explanation, difficulty
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      questions.forEach((q, idx) => {
        const correct = (['A', 'B', 'C', 'D'].includes(String(q.correct_choice)) ? q.correct_choice : 'A') as ChoiceKey;
        const qDiff = ['easy', 'medium', 'hard', 'applied'].includes(String(q.difficulty)) ? q.difficulty : 'medium';
        qStmt.run(
          examId,
          idx + 1,
          String(q.question_text ?? '').trim(),
          String(q.choice_a ?? '').trim(),
          String(q.choice_b ?? '').trim(),
          String(q.choice_c ?? '').trim(),
          String(q.choice_d ?? '').trim(),
          correct,
          String(q.explanation ?? '').trim(),
          qDiff
        );
      });
      db.exec('COMMIT');
      res.status(201).json({ id: examId, exam_code: examCode });
    } catch (err) {
      db.exec('ROLLBACK');
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: `รหัสสอบ "${examCode}" ถูกใช้งานแล้ว กรุณาเปลี่ยนรหัสใหม่` });
        return;
      }
      res.status(500).json({ error: 'บันทึกชุดข้อสอบไม่สำเร็จ' });
    }
  });

  router.put('/exams/:id', auth, (req, res) => {
    const examId = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM exams WHERE id = ?').get(examId);
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบชุดข้อสอบ' });
      return;
    }

    const body = req.body ?? {};
    const title = String(body.title ?? '').trim();
    const subjectId = Number(body.subject_id);
    const examCode = String(body.exam_code ?? '').trim().toUpperCase();
    const objectives = String(body.course_objectives ?? '').trim();
    const difficulty = (['easy', 'medium', 'hard', 'mixed'].includes(body.difficulty)
      ? body.difficulty
      : 'medium') as DifficultyLevel;
    const durationMinutes = Math.max(1, Math.min(300, Number(body.duration_minutes) || 30));
    const maxViolations = Math.max(1, Math.min(20, Number(body.max_violations) || 3));
    const classroomIds = Array.isArray(body.classroom_ids) ? body.classroom_ids.map(Number).filter(Boolean) : [];
    const questions = Array.isArray(body.questions) ? (body.questions as QuestionTeacher[]) : null;

    if (!title || !subjectId || !examCode || classroomIds.length === 0) {
      res.status(400).json({ error: 'ข้อมูลชุดข้อสอบไม่ครบถ้วน' });
      return;
    }

    try {
      db.exec('BEGIN');
      db.prepare(
        `UPDATE exams SET
          exam_code = ?, title = ?, subject_id = ?, course_objectives = ?, difficulty = ?,
          duration_minutes = ?, max_violations = ?, shuffle_questions = ?, shuffle_choices = ?,
          show_score_to_student = ?, show_answers_to_student = ?, is_active = ?
         WHERE id = ?`
      ).run(
        examCode,
        title,
        subjectId,
        objectives,
        difficulty,
        durationMinutes,
        maxViolations,
        body.shuffle_questions ? 1 : 0,
        body.shuffle_choices ? 1 : 0,
        body.show_score_to_student ? 1 : 0,
        body.show_answers_to_student ? 1 : 0,
        body.is_active ? 1 : 0,
        examId
      );

      db.prepare('DELETE FROM exam_classrooms WHERE exam_id = ?').run(examId);
      const linkStmt = db.prepare('INSERT INTO exam_classrooms (exam_id, classroom_id) VALUES (?, ?)');
      for (const roomId of classroomIds) {
        linkStmt.run(examId, roomId);
      }

      // Only replace questions when explicitly provided and no attempts exist yet; otherwise update existing questions cleanly
      if (questions && questions.length > 0) {
        const attemptCount = (
          db.prepare('SELECT COUNT(*) AS count FROM attempts WHERE exam_id = ?').get(examId) as { count: number }
        ).count;
        if (attemptCount === 0) {
          db.prepare('DELETE FROM questions WHERE exam_id = ?').run(examId);
          const qStmt = db.prepare(
            `INSERT INTO questions (
              exam_id, order_index, question_text, choice_a, choice_b, choice_c, choice_d,
              correct_choice, explanation, difficulty
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          );
          questions.forEach((q, idx) => {
            qStmt.run(
              examId,
              idx + 1,
              String(q.question_text ?? '').trim(),
              String(q.choice_a ?? '').trim(),
              String(q.choice_b ?? '').trim(),
              String(q.choice_c ?? '').trim(),
              String(q.choice_d ?? '').trim(),
              (['A', 'B', 'C', 'D'].includes(String(q.correct_choice)) ? q.correct_choice : 'A') as ChoiceKey,
              String(q.explanation ?? '').trim(),
              ['easy', 'medium', 'hard', 'applied'].includes(String(q.difficulty)) ? q.difficulty : 'medium'
            );
          });
        } else {
          const updateQ = db.prepare(
            `UPDATE questions SET
              question_text = ?, choice_a = ?, choice_b = ?, choice_c = ?, choice_d = ?,
              correct_choice = ?, explanation = ?, difficulty = ?
             WHERE id = ? AND exam_id = ?`
          );
          for (const q of questions) {
            if (q.id) {
              updateQ.run(
                String(q.question_text ?? '').trim(),
                String(q.choice_a ?? '').trim(),
                String(q.choice_b ?? '').trim(),
                String(q.choice_c ?? '').trim(),
                String(q.choice_d ?? '').trim(),
                (['A', 'B', 'C', 'D'].includes(String(q.correct_choice)) ? q.correct_choice : 'A') as ChoiceKey,
                String(q.explanation ?? '').trim(),
                ['easy', 'medium', 'hard', 'applied'].includes(String(q.difficulty)) ? q.difficulty : 'medium',
                q.id,
                examId
              );
            }
          }
        }
      }

      db.exec('COMMIT');
      res.json({ ok: true });
    } catch {
      db.exec('ROLLBACK');
      res.status(500).json({ error: 'อัปเดตชุดข้อสอบไม่สำเร็จ' });
    }
  });

  router.patch('/exams/:id/toggle', auth, (req, res) => {
    const examId = Number(req.params.id);
    const body = req.body ?? {};
    const fields: string[] = [];
    const values: Array<number> = [];

    for (const key of ['is_active', 'show_score_to_student', 'show_answers_to_student'] as const) {
      if (typeof body[key] === 'boolean') {
        fields.push(`${key} = ?`);
        values.push(body[key] ? 1 : 0);
      }
    }
    if (fields.length === 0) {
      res.status(400).json({ error: 'ไม่มีค่าที่ต้องการอัปเดต' });
      return;
    }
    values.push(examId);
    db.prepare(`UPDATE exams SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    res.json({ ok: true });
  });

  router.delete('/exams/:id', auth, (req, res) => {
    db.prepare('DELETE FROM exams WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // AI Settings & Generator
  router.get('/ai-settings', auth, (_req, res) => {
    res.json({ settings: getPublicAISettings(db) });
  });

  router.put('/ai-settings', auth, (req, res) => {
    const provider = req.body?.provider as AIProvider;
    if (!['gemini', 'openai', 'demo'].includes(provider)) {
      res.status(400).json({ error: 'ผู้ให้บริการ AI ไม่ถูกต้อง' });
      return;
    }
    const updated = saveAISettings(db, {
      provider,
      model: typeof req.body?.model === 'string' ? req.body.model : undefined,
      base_url: typeof req.body?.base_url === 'string' ? req.body.base_url : undefined,
      api_key: typeof req.body?.api_key === 'string' ? req.body.api_key : undefined,
      clear_api_key: req.body?.clear_api_key === true,
    });
    res.json({ settings: updated });
  });

  router.post('/parse-pdf', auth, uploadPdf.single('file'), async (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'กรุณาเลือกไฟล์ PDF ที่ต้องการอัปโหลด' });
      return;
    }
    try {
      const extracted = await extractTextFromPdfBuffer(file.buffer);
      res.json({
        filename: file.originalname,
        total_pages: extracted.totalPages,
        text: extracted.text,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ PDF ได้';
      res.status(400).json({ error: msg });
    }
  });

  router.post('/parse-syllabus', auth, uploadPdf.single('file'), async (req, res) => {
    try {
      const file = req.file;
      if (file) {
        const extracted = await extractSyllabusFromFile(file.buffer, file.originalname, file.mimetype);
        res.json({
          filename: file.originalname,
          total_pages: extracted.totalPages,
          raw_text: extracted.rawText,
          parsed: extracted.parsed,
        });
        return;
      }

      const rawText = String(req.body?.raw_text ?? '').trim();
      if (!rawText) {
        res.status(400).json({ error: 'กรุณาแนบไฟล์หลักสูตร (.pdf / .docx / .txt) หรือวางข้อความคำอธิบายรายวิชา' });
        return;
      }
      const parsed = parseVocationalSyllabusText(rawText);
      res.json({
        filename: 'ข้อความที่วาง',
        total_pages: 1,
        raw_text: rawText,
        parsed,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์คำอธิบายรายวิชาได้';
      res.status(400).json({ error: msg });
    }
  });

  router.post('/ai-generate', auth, async (req, res) => {
    const body = req.body ?? {};
    const subjectId = Number(body.subject_id);
    const title = String(body.title ?? '').trim();
    const objectives = String(body.course_objectives ?? '').trim();
    const count = Number(body.count) || 5;
    const difficulty = (['easy', 'medium', 'hard', 'mixed'].includes(body.difficulty)
      ? body.difficulty
      : 'medium') as DifficultyLevel;
    const difficultyBreakdown = body.difficulty_breakdown as DifficultyBreakdown | undefined;
    const appliedMode = Boolean(body.applied_mode);
    const extraPrompt = String(body.extra_prompt ?? '').trim();

    if (!title) {
      res.status(400).json({ error: 'กรุณาระบุหัวเรื่องของข้อสอบก่อนสร้างด้วย AI' });
      return;
    }

    let subjectName = String(body.subject_name ?? '').trim();
    if (subjectId) {
      const s = db.prepare('SELECT name FROM subjects WHERE id = ?').get(subjectId) as { name: string } | undefined;
      if (s) subjectName = s.name;
    }
    if (!subjectName) subjectName = 'ทั่วไป';

    try {
      const generated = await generateQuestionsWithAI(db, {
        subjectName,
        title,
        objectives,
        count,
        difficulty,
        difficultyBreakdown,
        appliedMode,
        extraPrompt,
      });
      res.json(generated);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'ไม่สามารถสร้างข้อสอบได้';
      res.status(502).json({ error: msg });
    }
  });

  // Live Monitor & Per-Question Pills
  router.get('/monitor', auth, (req, res) => {
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
    const classroomId = req.query.classroomId ? Number(req.query.classroomId) : null;
    const examId = req.query.examId ? Number(req.query.examId) : null;

    const conditions: string[] = [];
    const params: number[] = [];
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

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const attemptRows = db
      .prepare(
        `SELECT a.id, a.exam_id, e.title AS exam_title, e.exam_code, s.name AS subject_name,
                a.classroom_id, c.name AS classroom_name, a.student_no, a.student_code, a.student_name,
                a.status, a.score, a.total_questions, a.violation_count, a.started_at, a.submitted_at
         FROM attempts a
         JOIN exams e ON e.id = a.exam_id
         JOIN subjects s ON s.id = e.subject_id
         JOIN classrooms c ON c.id = a.classroom_id
         ${whereClause}
         ORDER BY c.name ASC, a.student_no ASC, CAST(a.student_code AS INTEGER) ASC, a.student_code ASC`
      )
      .all(...params) as Array<Omit<MonitorParticipantItem, 'answered_count' | 'pills'>>;

    if (attemptRows.length === 0) {
      res.json({ participants: [] });
      return;
    }

    const examIds = Array.from(new Set(attemptRows.map((a) => a.exam_id)));
    const qPlaceholders = examIds.map(() => '?').join(',');
    const questionRows = db
      .prepare(
        `SELECT id, exam_id, order_index FROM questions WHERE exam_id IN (${qPlaceholders}) ORDER BY order_index ASC, id ASC`
      )
      .all(...examIds) as Array<{ id: number; exam_id: number; order_index: number }>;

    const questionsByExam = new Map<number, Array<{ id: number; order_index: number }>>();
    for (const q of questionRows) {
      const list = questionsByExam.get(q.exam_id) ?? [];
      list.push({ id: q.id, order_index: q.order_index });
      questionsByExam.set(q.exam_id, list);
    }

    const attemptIds = attemptRows.map((a) => a.id);
    const aPlaceholders = attemptIds.map(() => '?').join(',');
    const ansRows = db
      .prepare(
        `SELECT attempt_id, question_id, selected_choice, is_correct
         FROM attempt_answers
         WHERE attempt_id IN (${aPlaceholders})`
      )
      .all(...attemptIds) as Array<{
      attempt_id: number;
      question_id: number;
      selected_choice: ChoiceKey | null;
      is_correct: number;
    }>;

    const ansByAttempt = new Map<number, Map<number, { selected_choice: ChoiceKey | null; is_correct: number }>>();
    for (const r of ansRows) {
      let map = ansByAttempt.get(r.attempt_id);
      if (!map) {
        map = new Map();
        ansByAttempt.set(r.attempt_id, map);
      }
      map.set(r.question_id, { selected_choice: r.selected_choice, is_correct: r.is_correct });
    }

    const participants: MonitorParticipantItem[] = attemptRows.map((a) => {
      const examQs = questionsByExam.get(a.exam_id) ?? [];
      const ansMap = ansByAttempt.get(a.id) ?? new Map();
      const isFinished = a.status !== 'in_progress';
      let answeredCount = 0;

      const pills = examQs.map((q, idx) => {
        const ans = ansMap.get(q.id);
        const answered = Boolean(ans?.selected_choice);
        if (answered) answeredCount++;
        return {
          question_id: q.id,
          order_number: idx + 1,
          answered,
          is_correct: isFinished ? (answered ? Boolean(ans?.is_correct) : false) : null,
        };
      });

      return {
        ...a,
        answered_count: answeredCount,
        pills,
      };
    });

    res.json({ participants });
  });

  router.post('/attempts/:attemptId/reset', auth, (req: AuthenticatedRequest, res) => {
    const attemptId = Number(req.params.attemptId);
    const mode = req.body?.mode === 'reset_fresh' ? 'reset_fresh' : 'unlock';
    const row = db.prepare('SELECT id, status FROM attempts WHERE id = ?').get(attemptId) as
      | { id: number; status: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'ไม่พบรายการสอบ' });
      return;
    }

    if (mode === 'reset_fresh') {
      db.prepare('DELETE FROM attempts WHERE id = ?').run(attemptId);
      res.json({ ok: true, mode: 'reset_fresh' });
      return;
    }

    db.prepare(
      `UPDATE attempts
       SET status = 'in_progress', violation_count = 0, submitted_at = NULL
       WHERE id = ?`
    ).run(attemptId);
    db.prepare(
      `INSERT INTO violation_logs (attempt_id, event_type, detail)
       VALUES (?, 'teacher_unlock', ?)`
    ).run(attemptId, `ปลดล็อกทำต่อโดยครู (${req.teacher!.display_name})`);
    res.json({ ok: true, mode: 'unlock' });
  });

  // Attempts & Teacher Review
  router.get('/attempts', auth, (req, res) => {
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
    const classroomId = req.query.classroomId ? Number(req.query.classroomId) : null;
    const examId = req.query.examId ? Number(req.query.examId) : null;

    const conditions: string[] = [];
    const params: number[] = [];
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

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT a.id, a.exam_id, e.title AS exam_title, e.exam_code, e.subject_id, s.name AS subject_name,
                a.classroom_id, c.name AS classroom_name, a.student_no, a.student_code, a.student_name,
                a.status, a.score, a.total_questions, a.violation_count, a.started_at, a.submitted_at, a.device_info
         FROM attempts a
         JOIN exams e ON e.id = a.exam_id
         JOIN subjects s ON s.id = e.subject_id
         JOIN classrooms c ON c.id = a.classroom_id
         ${whereClause}
         ORDER BY c.name ASC, a.student_no ASC, CAST(a.student_code AS INTEGER) ASC, a.student_code ASC`
      )
      .all(...params) as Array<Omit<AttemptSummary, 'percentage'>>;

    const attempts: AttemptSummary[] = rows.map((r) => ({
      ...r,
      percentage: r.total_questions > 0 ? Math.round((r.score / r.total_questions) * 1000) / 10 : 0,
    }));

    res.json({ attempts });
  });

  router.get('/attempts/:attemptId', auth, (req, res) => {
    const attemptId = Number(req.params.attemptId);
    const attempt = db
      .prepare(
        `SELECT a.id, a.exam_id, e.title AS exam_title, e.exam_code, e.subject_id, s.name AS subject_name,
                a.classroom_id, c.name AS classroom_name, a.student_no, a.student_code, a.student_name,
                a.status, a.score, a.total_questions, a.violation_count, a.started_at, a.submitted_at, a.device_info
         FROM attempts a
         JOIN exams e ON e.id = a.exam_id
         JOIN subjects s ON s.id = e.subject_id
         JOIN classrooms c ON c.id = a.classroom_id
         WHERE a.id = ?`
      )
      .get(attemptId) as Omit<AttemptSummary, 'percentage'> | undefined;

    if (!attempt) {
      res.status(404).json({ error: 'ไม่พบประวัติการทำข้อสอบ' });
      return;
    }

    const answers = buildAttemptReview(db, attemptId);
    const violations = db
      .prepare('SELECT id, event_type, detail, created_at FROM violation_logs WHERE attempt_id = ? ORDER BY id ASC')
      .all(attemptId);

    res.json({
      attempt: {
        ...attempt,
        percentage:
          attempt.total_questions > 0 ? Math.round((attempt.score / attempt.total_questions) * 1000) / 10 : 0,
      },
      answers,
      violations,
    });
  });

  router.post('/attempts/:attemptId/unlock', auth, (req: AuthenticatedRequest, res) => {
    const attemptId = Number(req.params.attemptId);
    const row = db.prepare('SELECT id, status FROM attempts WHERE id = ?').get(attemptId) as
      | { id: number; status: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'ไม่พบรายการสอบ' });
      return;
    }
    db.prepare(
      `UPDATE attempts
       SET status = 'in_progress', violation_count = 0, submitted_at = NULL
       WHERE id = ?`
    ).run(attemptId);
    db.prepare(
      `INSERT INTO violation_logs (attempt_id, event_type, detail)
       VALUES (?, 'teacher_unlock', ?)`
    ).run(attemptId, `ปลดล็อกโดยครู (${req.teacher!.display_name})`);
    res.json({ ok: true });
  });

  // Analytics by Subject & Room & Question
  router.get('/analytics', auth, (req, res) => {
    const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
    const classroomId = req.query.classroomId ? Number(req.query.classroomId) : null;
    const examId = req.query.examId ? Number(req.query.examId) : null;

    const conditions: string[] = [];
    const params: number[] = [];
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
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = db
      .prepare(
        `SELECT a.id, a.exam_id, e.subject_id, s.code AS subject_code, s.name AS subject_name,
                a.classroom_id, c.name AS classroom_name, a.status, a.score, a.total_questions, a.violation_count
         FROM attempts a
         JOIN exams e ON e.id = a.exam_id
         JOIN subjects s ON s.id = e.subject_id
         JOIN classrooms c ON c.id = a.classroom_id
         ${whereClause}`
      )
      .all(...params) as Array<{
      id: number;
      exam_id: number;
      subject_id: number;
      subject_code: string;
      subject_name: string;
      classroom_id: number;
      classroom_name: string;
      status: string;
      score: number;
      total_questions: number;
      violation_count: number;
    }>;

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

    // Group by Room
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

    // Group by Subject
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

    // Item analysis (when an examId is selected or across filtered exams)
    let questionAnalysis: AnalyticsResponse['question_analysis'] = [];
    if (examId) {
      const questions = db
        .prepare('SELECT id, order_index, question_text, correct_choice, difficulty FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
        .all(examId) as Array<{
        id: number;
        order_index: number;
        question_text: string;
        correct_choice: ChoiceKey;
        difficulty: QuestionDifficulty;
      }>;

      const attemptIds = completed.map((c) => c.id);
      const ansRows =
        attemptIds.length > 0
          ? (db
              .prepare(
                `SELECT aa.question_id, aa.selected_choice, aa.is_correct
                 FROM attempt_answers aa
                 JOIN attempts a ON a.id = aa.attempt_id
                 WHERE a.exam_id = ? AND a.status != 'in_progress'
                 ${classroomId ? 'AND a.classroom_id = ?' : ''}`
              )
              .all(...(classroomId ? [examId, classroomId] : [examId])) as Array<{
              question_id: number;
              selected_choice: ChoiceKey | null;
              is_correct: number;
            }>)
          : [];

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

    res.json(response);
  });

  router.get('/exams/:id/export', auth, (req, res) => {
    const examId = Number(req.params.id);
    const classroomId = req.query.classroomId ? Number(req.query.classroomId) : null;

    const exam = db.prepare('SELECT exam_code, title FROM exams WHERE id = ?').get(examId) as
      | { exam_code: string; title: string }
      | undefined;
    if (!exam) {
      res.status(404).json({ error: 'ไม่พบชุดข้อสอบ' });
      return;
    }

    const rows = db
      .prepare(
        `SELECT c.name AS classroom_name, a.student_no, a.student_code, a.student_name, a.status,
                a.score, a.total_questions, a.violation_count, a.started_at, a.submitted_at
         FROM attempts a
         JOIN classrooms c ON c.id = a.classroom_id
         WHERE a.exam_id = ? ${classroomId ? 'AND a.classroom_id = ?' : ''}
         ORDER BY c.name ASC, a.student_no ASC, CAST(a.student_code AS INTEGER) ASC, a.student_code ASC`
      )
      .all(...(classroomId ? [examId, classroomId] : [examId])) as Array<{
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
    }>;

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

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="exam-${exam.exam_code}.csv"`);
    res.send(`\uFEFF${lines.join('\r\n')}`);
  });

  return router;
}
