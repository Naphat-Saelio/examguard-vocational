import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../server/app.js';

function createMinimalPdfBuffer(text: string): Buffer {
  const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const stream = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

describe('ExamGuard API end-to-end integration', () => {
  it('supports vocational syllabus parsing, difficulty breakdown AI, live monitor pills, reset modes, session lock, and numeric CSV export', async () => {
    const { app, db } = createApp(':memory:');
    try {
      const unauthRes = await request(app).get('/api/teacher/analytics');
      expect(unauthRes.status).toBe(401);

      const agent = request.agent(app);
      const loginRes = await agent
        .post('/api/teacher/login')
        .send({ username: 'teacher', password: 'teacher1234' });
      expect(loginRes.status).toBe(200);

      // 1. Test PDF upload via /parse-syllabus
      const pdfBuf = createMinimalPdfBuffer('Course Description: Big Data and SQL Quality Checks');
      const pdfRes = await agent
        .post('/api/teacher/parse-syllabus')
        .attach('file', pdfBuf, 'syllabus.pdf');
      expect(pdfRes.status).toBe(200);
      expect(pdfRes.body.total_pages).toBe(1);
      expect(pdfRes.body.raw_text).toContain('Big Data');

      // 2. Test Thai vocational syllabus text parsing (31900-1002 style)
      const vocationalSample = [
        'หลักสูตรรายวิชา',
        'ประกาศนียบัตรวิชาชีพชั้นสูง (ปวส.)',
        'รหัส 31900-1002 ชื่อวิชา การจัดการข้อมูลขนาดใหญ่เบื้องต้น',
        'ผลลัพธ์การเรียนรู้ระดับรายวิชา',
        'ตรวจสอบคุณภาพและออกแบบความปลอดภัยในการใช้ข้อมูล',
        'จุดประสงค์รายวิชา เพื่อให้',
        '1. เข้าใจหลักการตรวจสอบคุณภาพข้อมูล',
        '2. มีทักษะออกแบบความปลอดภัยของข้อมูล',
        'สมรรถนะรายวิชา',
        '1. ประมวลความรู้เกี่ยวกับการจัดการข้อมูลขนาดใหญ่เบื้องต้น',
        '2. เลือกข้อมูลที่ไม่มีโครงสร้างตามเงื่อนไข',
        'คำอธิบายรายวิชา',
        'ศึกษาและปฏิบัติเกี่ยวกับการจัดการข้อมูลขนาดใหญ่เบื้องต้น ระบบฐานข้อมูล และ SQL',
      ].join('\n');

      const parsedRes = await agent
        .post('/api/teacher/parse-syllabus')
        .send({ raw_text: vocationalSample });
      expect(parsedRes.status).toBe(200);
      expect(parsedRes.body.parsed.subject_code).toBe('31900-1002');
      expect(parsedRes.body.parsed.subject_name).toBe('การจัดการข้อมูลขนาดใหญ่เบื้องต้น');
      expect(parsedRes.body.parsed.learning_outcomes).toContain('ตรวจสอบคุณภาพ');
      expect(parsedRes.body.parsed.objectives).toContain('เข้าใจหลักการตรวจสอบคุณภาพข้อมูล');
      expect(parsedRes.body.parsed.competencies).toContain('เลือกข้อมูลที่ไม่มีโครงสร้าง');
      expect(parsedRes.body.parsed.course_description).toContain('SQL');

      // Reject non-PDF with .pdf extension
      const badPdfRes = await agent
        .post('/api/teacher/parse-syllabus')
        .attach('file', Buffer.from('not a pdf'), 'fake.pdf');
      expect(badPdfRes.status).toBe(400);

      // 3. Create Subject & Classroom
      const subRes = await agent
        .post('/api/teacher/subjects')
        .send({ code: '31900-1002', name: 'การจัดการข้อมูลขนาดใหญ่เบื้องต้น', description: 'หลักสูตร ปวส.' });
      expect(subRes.status).toBe(201);
      const subjectId = subRes.body.subject.id as number;

      const roomRes = await agent
        .post('/api/teacher/classrooms')
        .send({ name: 'ทส.1/2', grade_level: 'ปวส.1' });
      expect(roomRes.status).toBe(201);
      const roomId = roomRes.body.classroom.id as number;

      // Verify network-info endpoint for QR LAN IP discovery
      const netRes = await agent.get('/api/teacher/network-info');
      expect(netRes.status).toBe(200);
      expect(Array.isArray(netRes.body.origins)).toBe(true);
      expect(netRes.body.origins.length).toBeGreaterThanOrEqual(1);

      // 4. AI Generate with Difficulty Breakdown (2 easy + 2 medium + 1 hard + 2 applied = 7)
      const combinedVocational = [
        parsedRes.body.parsed.objectives,
        parsedRes.body.parsed.competencies,
        parsedRes.body.parsed.course_description,
      ].join('\n');
      const aiRes = await agent.post('/api/teacher/ai-generate').send({
        subject_id: subjectId,
        title: 'การจัดการข้อมูลขนาดใหญ่และความปลอดภัย',
        course_objectives: combinedVocational,
        count: 7,
        difficulty: 'mixed',
        difficulty_breakdown: { easy: 2, medium: 2, hard: 1, applied: 2 },
        applied_mode: true,
      });
      expect(aiRes.status).toBe(200);
      expect(aiRes.body.questions).toHaveLength(7);
      const combinedQuestionText = aiRes.body.questions
        .map((q: { question_text: string; choice_a: string }) => `${q.question_text} ${q.choice_a}`)
        .join('\n');
      expect(combinedQuestionText).toMatch(/SQL|SELECT|GROUP BY|JOIN/i);
      const diffs = aiRes.body.questions.map((q: { difficulty: string }) => q.difficulty);
      expect(diffs.filter((d: string) => d === 'easy')).toHaveLength(2);
      expect(diffs.filter((d: string) => d === 'medium')).toHaveLength(2);
      expect(diffs.filter((d: string) => d === 'hard')).toHaveLength(1);
      expect(diffs.filter((d: string) => d === 'applied')).toHaveLength(2);
      for (const q of aiRes.body.questions) {
        const lens = [q.choice_a.length, q.choice_b.length, q.choice_c.length, q.choice_d.length];
        expect(Math.max(...lens) / Math.min(...lens)).toBeLessThanOrEqual(1.65);
      }

      // 5. Save exam
      const createExamRes = await agent.post('/api/teacher/exams').send({
        exam_code: 'BIG319',
        title: 'ทดสอบ Pre/Post การจัดการข้อมูลขนาดใหญ่',
        subject_id: subjectId,
        course_objectives: parsedRes.body.parsed.objectives,
        difficulty: 'mixed',
        duration_minutes: 15,
        max_violations: 2,
        shuffle_questions: true,
        shuffle_choices: true,
        show_score_to_student: true,
        show_answers_to_student: false,
        classroom_ids: [roomId],
        questions: aiRes.body.questions,
      });
      expect(createExamRes.status).toBe(201);
      const examId = createExamRes.body.id as number;

      // 6. Start students out of order: seat 10, seat 2, seat 1
      const s10 = await request(app).post('/api/student/start').send({
        exam_code: 'BIG319',
        classroom_id: roomId,
        student_no: 10,
        student_code: '672010010',
        student_name: 'นายสิบ เลขที่สิบ',
      });
      expect(s10.status).toBe(200);

      // Single active session lock check
      const s10Tab2 = await request(app).post('/api/student/start').send({
        exam_code: 'BIG319',
        classroom_id: roomId,
        student_no: 10,
        student_code: '672010010',
        student_name: 'นายสิบ เลขที่สิบ',
      });
      expect(s10Tab2.status).toBe(200);
      const staleAns = await request(app)
        .post('/api/student/answer')
        .set('x-attempt-token', s10.body.attempt_token)
        .send({ attempt_id: s10.body.attempt_id, question_id: s10.body.questions[0].id, selected_choice: 'A' });
      expect(staleAns.status).toBe(409);

      const s2 = await request(app).post('/api/student/start').send({
        exam_code: 'BIG319',
        classroom_id: roomId,
        student_no: 2,
        student_code: '672010002',
        student_name: 'นายสอง เลขที่สอง',
      });
      const s1 = await request(app).post('/api/student/start').send({
        exam_code: 'BIG319',
        classroom_id: roomId,
        student_no: 1,
        student_code: '672010001',
        student_name: 'นายหนึ่ง เลขที่หนึ่ง',
      });

      // Seat 2 answers Q1 only (in_progress) while Seat 10 submits
      await request(app)
        .post('/api/student/answer')
        .set('x-attempt-token', s2.body.attempt_token)
        .send({ attempt_id: s2.body.attempt_id, question_id: s2.body.questions[0].id, selected_choice: 'B' });

      await request(app)
        .post('/api/student/submit')
        .set('x-attempt-token', s10Tab2.body.attempt_token)
        .send({ attempt_id: s10Tab2.body.attempt_id });

      // 7. Monitor API check: sorted 1 -> 2 -> 10; Seat 2 shows answered=true & is_correct=null; Seat 10 shows boolean is_correct
      const monRes = await agent.get(`/api/teacher/monitor?examId=${examId}`);
      expect(monRes.status).toBe(200);
      expect(monRes.body.participants).toHaveLength(3);
      expect(monRes.body.participants.map((p: { student_no: number }) => p.student_no)).toEqual([1, 2, 10]);

      const monSeat2 = monRes.body.participants[1];
      expect(monSeat2.status).toBe('in_progress');
      expect(monSeat2.answered_count).toBe(1);
      expect(monSeat2.pills).toHaveLength(7);
      expect(monSeat2.pills.some((p: { answered: boolean; is_correct: boolean | null }) => p.answered && p.is_correct === null)).toBe(true);

      const monSeat10 = monRes.body.participants[2];
      expect(monSeat10.status).toBe('submitted');
      expect(monSeat10.pills.every((p: { is_correct: boolean | null }) => typeof p.is_correct === 'boolean')).toBe(true);

      // 8. Test Reset modes: reset_fresh deletes attempt so student 1 can retake fresh
      const resetFreshRes = await agent
        .post(`/api/teacher/attempts/${s1.body.attempt_id}/reset`)
        .send({ mode: 'reset_fresh' });
      expect(resetFreshRes.status).toBe(200);

      const monAfterReset = await agent.get(`/api/teacher/monitor?examId=${examId}`);
      expect(monAfterReset.body.participants).toHaveLength(2);

      // Submit seat 2 as well, then test CSV export numeric sorting (2 before 10)
      await request(app)
        .post('/api/student/submit')
        .set('x-attempt-token', s2.body.attempt_token)
        .send({ attempt_id: s2.body.attempt_id });

      const csvRes = await agent.get(`/api/teacher/exams/${examId}/export`);
      expect(csvRes.status).toBe(200);
      const dataLines = csvRes.text.replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1);
      expect(dataLines).toHaveLength(2);
      expect(dataLines[0]).toContain('"2","672010002"');
      expect(dataLines[1]).toContain('"10","672010010"');
    } finally {
      db.close();
    }
  });
});
