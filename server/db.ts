import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from './auth.js';

export function createDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS teachers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS classrooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      grade_level TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      course_objectives TEXT NOT NULL DEFAULT '',
      difficulty TEXT NOT NULL DEFAULT 'medium',
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      max_violations INTEGER NOT NULL DEFAULT 3,
      shuffle_questions INTEGER NOT NULL DEFAULT 1,
      shuffle_choices INTEGER NOT NULL DEFAULT 1,
      show_score_to_student INTEGER NOT NULL DEFAULT 1,
      show_answers_to_student INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS exam_classrooms (
      exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      classroom_id INTEGER NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
      PRIMARY KEY (exam_id, classroom_id)
    );

    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      order_index INTEGER NOT NULL,
      question_text TEXT NOT NULL,
      choice_a TEXT NOT NULL,
      choice_b TEXT NOT NULL,
      choice_c TEXT NOT NULL,
      choice_d TEXT NOT NULL,
      correct_choice TEXT NOT NULL CHECK (correct_choice IN ('A', 'B', 'C', 'D')),
      explanation TEXT NOT NULL DEFAULT '',
      difficulty TEXT NOT NULL DEFAULT 'medium'
    );

    CREATE TABLE IF NOT EXISTS attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      classroom_id INTEGER NOT NULL REFERENCES classrooms(id) ON DELETE RESTRICT,
      student_no INTEGER NOT NULL DEFAULT 0,
      student_code TEXT NOT NULL,
      student_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'auto_submitted', 'locked')),
      session_nonce TEXT NOT NULL DEFAULT '',
      question_order_json TEXT NOT NULL,
      choice_order_json TEXT NOT NULL,
      score INTEGER NOT NULL DEFAULT 0,
      total_questions INTEGER NOT NULL DEFAULT 0,
      violation_count INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      submitted_at TEXT,
      device_info TEXT NOT NULL DEFAULT '',
      UNIQUE (exam_id, student_code)
    );

    CREATE TABLE IF NOT EXISTS attempt_answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
      question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      selected_choice TEXT CHECK (selected_choice IN ('A', 'B', 'C', 'D')),
      is_correct INTEGER NOT NULL DEFAULT 0,
      answered_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (attempt_id, question_id)
    );

    CREATE TABLE IF NOT EXISTS violation_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  ensureAttemptColumns(db);
  seedInitialData(db);
  return db;
}

function ensureAttemptColumns(db: DatabaseSync): void {
  const cols = db.prepare('PRAGMA table_info(attempts)').all() as Array<{ name: string }>;
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('student_no')) {
    db.exec('ALTER TABLE attempts ADD COLUMN student_no INTEGER NOT NULL DEFAULT 0;');
  }
  if (!names.has('session_nonce')) {
    db.exec("ALTER TABLE attempts ADD COLUMN session_nonce TEXT NOT NULL DEFAULT '';");
  }
}

function seedInitialData(db: DatabaseSync): void {
  const teacherCount = (db.prepare('SELECT COUNT(*) AS count FROM teachers').get() as { count: number }).count;
  if (teacherCount > 0) return;

  const defaultPassHash = hashPassword('teacher1234');
  db.prepare('INSERT INTO teachers (username, password_hash, display_name) VALUES (?, ?, ?)').run(
    'teacher',
    defaultPassHash,
    'คุณครูผู้สอน (Admin)'
  );

  const insertSubject = db.prepare('INSERT INTO subjects (code, name, description) VALUES (?, ?, ?)');
  const sci = insertSubject.run('ว21101', 'วิทยาศาสตร์พื้นฐาน', 'พื้นฐานกระบวนการทางวิทยาศาสตร์ เซลล์ สาร และพลังงาน');
  insertSubject.run('ค21101', 'คณิตศาสตร์พื้นฐาน', 'จำนวนเต็ม เศษส่วน ทศนิยม และสมการเชิงเส้น');

  const insertRoom = db.prepare('INSERT INTO classrooms (name, grade_level) VALUES (?, ?)');
  const r1 = insertRoom.run('ปวช.1/1', 'ปวช.1');
  const r2 = insertRoom.run('ปวช.1/2', 'ปวช.1');
  insertRoom.run('ปวช.2/1', 'ปวช.2');
  insertRoom.run('ปวส.1/1', 'ปวส.1');
  insertRoom.run('ม.1/1', 'ม.1');
  insertRoom.run('ม.1/2', 'ม.1');

  const examRes = db
    .prepare(
      `INSERT INTO exams (
        exam_code, title, subject_id, course_objectives, difficulty,
        duration_minutes, max_violations, shuffle_questions, shuffle_choices,
        show_score_to_student, show_answers_to_student, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      'EXAM01',
      'แบบทดสอบก่อนเรียน: กระบวนการทางวิทยาศาสตร์และเซลล์',
      sci.lastInsertRowid,
      '1. อธิบายขั้นตอนวิธีการทางวิทยาศาสตร์ได้\n2. ระบุส่วนประกอบและหน้าที่ของเซลล์พืชและเซลล์สัตว์ได้',
      'medium',
      20,
      3,
      1,
      1,
      1,
      0,
      1
    );

  const examId = examRes.lastInsertRowid;
  const linkRoom = db.prepare('INSERT INTO exam_classrooms (exam_id, classroom_id) VALUES (?, ?)');
  linkRoom.run(examId, r1.lastInsertRowid);
  linkRoom.run(examId, r2.lastInsertRowid);

  const insertQ = db.prepare(
    `INSERT INTO questions (
      exam_id, order_index, question_text, choice_a, choice_b, choice_c, choice_d,
      correct_choice, explanation, difficulty
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const sampleQuestions = [
    [
      1,
      'ขั้นตอนแรกของวิธีการทางวิทยาศาสตร์คือข้อใด?',
      'การตั้งสมมติฐาน',
      'การสังเกตและระบุปัญหา',
      'การทดลอง',
      'การสรุปผล',
      'B',
      'วิธีการทางวิทยาศาสตร์เริ่มต้นจากการสังเกตสิ่งรอบตัวแล้วตั้งคำถามหรือระบุปัญหา',
      'easy',
    ],
    [
      2,
      'ออร์แกเนลล์ใดทำหน้าที่สร้างพลังงาน (ATP) ให้กับเซลล์มากที่สุด?',
      'ไรโบโซม',
      'ไลโซโซม',
      'ไมโทคอนเดรีย',
      'กอลจิบอดี',
      'C',
      'ไมโทคอนเดรียเป็นแหล่งผลิตพลังงานหลักของเซลล์ผ่านกระบวนการหายใจระดับเซลล์',
      'easy',
    ],
    [
      3,
      'โครงสร้างใดที่พบเฉพาะในเซลล์พืช แต่ไม่พบในเซลล์สัตว์?',
      'เยื่อหุ้มเซลล์และนิวเคลียส',
      'ผนังเซลล์และคลอโรพลาสต์',
      'ไซโทพลาซึมและไรโบโซม',
      'ไมโทคอนเดรียและแวคิวโอล',
      'B',
      'เซลล์พืชมีผนังเซลล์ (Cell Wall) และคลอโรพลาสต์สำหรับสังเคราะห์ด้วยแสงซึ่งไม่พบในเซลล์สัตว์',
      'medium',
    ],
    [
      4,
      'ในการทดลองเรื่องแสงกับการเจริญเติบโตของพืช ตัวแปรต้นคือข้อใด?',
      'ความสูงของต้นพืช',
      'ปริมาณน้ำที่รดเท่ากันทุกวัน',
      'ปริมาณแสงที่จัดให้แตกต่างกันในแต่ละกลุ่ม',
      'ชนิดของดินที่ใช้ปลูก',
      'C',
      'ตัวแปรต้นคือสิ่งที่ผู้ทดลองจงใจจัดให้แตกต่างกันเพื่อศึกษาผลที่เกิดขึ้น',
      'medium',
    ],
    [
      5,
      'หากเยื่อหุ้มเซลล์สูญเสียสมบัติการเป็นเยื่อเลือกผ่าน จะส่งผลอย่างไรต่อเซลล์?',
      'เซลล์จะสังเคราะห์ด้วยแสงได้เร็วขึ้น',
      'สารต่าง ๆ สามารถเข้าออกเซลล์ได้โดยไม่ถูกควบคุมจนอาจเกิดอันตรายต่อเซลล์',
      'นิวเคลียสจะแบ่งตัวได้ทันที',
      'ผนังเซลล์จะเปลี่ยนเป็นคลอโรพลาสต์',
      'B',
      'เยื่อหุ้มเซลล์ทำหน้าที่ควบคุมการผ่านเข้าออกของสาร หากเสียสมบัตินี้สมดุลภายในเซลล์จะเสียไป',
      'hard',
    ],
  ] as const;

  for (const q of sampleQuestions) {
    insertQ.run(examId, ...q);
  }
}
