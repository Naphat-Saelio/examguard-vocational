import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BookOpen, GraduationCap, Lock, ShieldCheck, ArrowRight, UserCheck } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { ExamLookupResponse, StartExamResponse } from '../../../shared/types.ts';

interface HomePageProps {
  onStartExam: (session: StartExamResponse) => void;
  onGoTeacher: () => void;
}

export function HomePage({ onStartExam, onGoTeacher }: HomePageProps) {
  const [examCode, setExamCode] = useState('EXAM01');
  const [examInfo, setExamInfo] = useState<ExamLookupResponse | null>(null);
  const [classroomId, setClassroomId] = useState<string>('');
  const [studentNo, setStudentNo] = useState('');
  const [studentCode, setStudentCode] = useState('');
  const [studentName, setStudentName] = useState('');
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [loadingStart, setLoadingStart] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lookupByCode = useCallback(async (rawCode: string) => {
    const clean = rawCode.trim().toUpperCase();
    if (!clean) return;
    setError(null);
    setLoadingLookup(true);
    try {
      const data = await apiFetch<{ exam: ExamLookupResponse }>(
        `/api/student/exam-lookup?code=${encodeURIComponent(clean)}`
      );
      setExamInfo(data.exam);
      if (data.exam.classrooms.length > 0) {
        setClassroomId(String(data.exam.classrooms[0].id));
      } else {
        setClassroomId('');
      }
    } catch (err) {
      setExamInfo(null);
      setError(err instanceof Error ? err.message : 'ไม่พบชุดข้อสอบ');
    } finally {
      setLoadingLookup(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramCode = params.get('code')?.trim().toUpperCase();
    const pathMatch = window.location.pathname.match(/^\/exam\/([A-Za-z0-9_-]+)/);
    const initialCode = paramCode || pathMatch?.[1]?.toUpperCase() || '';
    if (initialCode) {
      setExamCode(initialCode);
      void lookupByCode(initialCode);
    }
  }, [lookupByCode]);

  async function handleLookup(e: FormEvent) {
    e.preventDefault();
    await lookupByCode(examCode);
  }

  async function handleJoinExam(e: FormEvent) {
    e.preventDefault();
    if (!examInfo) return;
    setError(null);
    setLoadingStart(true);
    try {
      const session = await apiFetch<StartExamResponse>('/api/student/start', {
        method: 'POST',
        body: JSON.stringify({
          exam_code: examInfo.exam_code,
          classroom_id: Number(classroomId),
          student_no: Number(studentNo),
          student_code: studentCode.trim(),
          student_name: studentName.trim(),
          device_info: navigator.userAgent,
        }),
      });
      onStartExam(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถเริ่มสอบได้');
    } finally {
      setLoadingStart(false);
    }
  }

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <ShieldCheck size={24} aria-hidden="true" />
            <span>ExamGuard อาชีวศึกษา</span>
          </div>
          <button type="button" className="btn-secondary" onClick={onGoTeacher}>
            <GraduationCap size={18} aria-hidden="true" />
            <span>สำหรับครูผู้สอน</span>
          </button>
        </div>
      </header>

      <main className="container" style={{ maxInlineSize: '780px', paddingBlockStart: '1.75rem' }}>
        <section className="card">
          <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '0.6rem' }}>
            <span className="badge badge-blue">ระบบสอบปรนัย 4 ตัวเลือก</span>
            <span className="badge badge-green">ล็อกเต็มจอมือถือ &amp; คอมพิวเตอร์</span>
          </div>
          <h1 style={{ fontSize: 'clamp(1.35rem, 3vw, 1.8rem)', marginBottom: '0.45rem' }}>
            ลงชื่อเข้าห้องสอบออนไลน์
          </h1>
          <p style={{ color: 'var(--text-muted)', marginTop: 0 }}>
            กรอกรหัสชุดข้อสอบที่ได้รับจากครูผู้สอน เลือกห้องเรียน กรอกเลขที่ รหัสนักศึกษา และชื่อ-นามสกุล
          </p>

          {error && (
            <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleLookup}>
            <div className="field">
              <label htmlFor="exam-code">รหัสชุดข้อสอบ (Exam Code)</label>
              <div className="row-wrap">
                <input
                  id="exam-code"
                  name="exam_code"
                  type="text"
                  value={examCode}
                  onChange={(e) => setExamCode(e.target.value.toUpperCase())}
                  placeholder="เช่น EXAM01"
                  required
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  style={{ flex: '1 1 200px', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.06em' }}
                />
                <button type="submit" className="btn-primary" disabled={loadingLookup}>
                  <BookOpen size={18} aria-hidden="true" />
                  <span>{loadingLookup ? 'กำลังค้นหา...' : 'ตรวจสอบรหัสสอบ'}</span>
                </button>
              </div>
            </div>
          </form>

          {examInfo && (
            <div
              style={{
                borderTop: '1px solid var(--border)',
                marginTop: '1.25rem',
                paddingTop: '1.25rem',
              }}
            >
              <div className="alert alert-info" style={{ marginBottom: '1rem' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>
                    {examInfo.subject_code} {examInfo.subject_name} — {examInfo.title}
                  </div>
                  <div style={{ marginTop: '0.25rem', fontSize: '0.9rem' }}>
                    จำนวน {examInfo.question_count} ข้อ • เวลา {examInfo.duration_minutes} นาที • ล็อกอัตโนมัติเมื่อละเมิด{' '}
                    {examInfo.max_violations} ครั้ง
                  </div>
                  {examInfo.course_objectives && (
                    <div style={{ marginTop: '0.4rem', fontSize: '0.85rem', whiteSpace: 'pre-line' }}>
                      <strong>คำอธิบายรายวิชา/จุดประสงค์:</strong> {examInfo.course_objectives}
                    </div>
                  )}
                </div>
              </div>

              <form onSubmit={handleJoinExam}>
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="classroom-select">ห้องเรียน / กลุ่มเรียน</label>
                    <select
                      id="classroom-select"
                      name="classroom_id"
                      value={classroomId}
                      onChange={(e) => setClassroomId(e.target.value)}
                      required
                    >
                      {examInfo.classrooms.map((room) => (
                        <option key={room.id} value={room.id}>
                          {room.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor="student-no">เลขที่ (1, 2, 3...)</label>
                    <input
                      id="student-no"
                      name="student_no"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={999}
                      value={studentNo}
                      onChange={(e) => setStudentNo(e.target.value)}
                      placeholder="เช่น 1 หรือ 15"
                      required
                    />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="student-code">รหัสนักศึกษา / รหัสประจำตัว</label>
                    <input
                      id="student-code"
                      name="student_code"
                      type="text"
                      value={studentCode}
                      onChange={(e) => setStudentCode(e.target.value)}
                      placeholder="เช่น 6720101001"
                      required
                      autoCorrect="off"
                      spellCheck={false}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="student-name">ชื่อ-นามสกุล</label>
                    <input
                      id="student-name"
                      name="student_name"
                      type="text"
                      value={studentName}
                      onChange={(e) => setStudentName(e.target.value)}
                      placeholder="เช่น นายสมชาย ช่างกล"
                      required
                    />
                  </div>
                </div>

                <div className="alert alert-warning" style={{ marginBottom: '1rem' }}>
                  <Lock size={18} style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
                  <div>
                    <strong>มาตรการป้องกันการโกง (มือถือ &amp; คอม):</strong> ระบบบังคับโหมดเต็มจอ
                    ปิดกั้นการแบ่งครึ่งจอ/หน้าต่างลอย AI, ห้ามกดค้างเลือกข้อความหรือสลับแท็บ, ล็อกให้ทำได้เครื่องเดียว/แท็บเดียว,
                    และติดลายน้ำรหัสนักศึกษาบนข้อสอบ
                  </div>
                </div>

                <button type="submit" className="btn-primary" disabled={loadingStart} style={{ width: '100%' }}>
                  <UserCheck size={18} aria-hidden="true" />
                  <span>{loadingStart ? 'กำลังเตรียมข้อสอบ...' : 'ยืนยันตัวตนและเข้าสู่ห้องสอบ'}</span>
                  <ArrowRight size={18} aria-hidden="true" />
                </button>
              </form>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
