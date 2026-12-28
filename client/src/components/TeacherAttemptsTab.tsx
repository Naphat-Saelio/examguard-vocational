import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, RefreshCw, RotateCcw, ShieldAlert, Unlock, XCircle } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  AttemptDetailResponse,
  Classroom,
  Exam,
  MonitorParticipantItem,
  Subject,
} from '../../../shared/types.ts';

interface TeacherAttemptsTabProps {
  subjects: Subject[];
  classrooms: Classroom[];
  exams: Exam[];
}

export function TeacherAttemptsTab({ subjects, classrooms, exams }: TeacherAttemptsTabProps) {
  const [subjectId, setSubjectId] = useState('');
  const [classroomId, setClassroomId] = useState('');
  const [examId, setExamId] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [participants, setParticipants] = useState<MonitorParticipantItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [detail, setDetail] = useState<AttemptDetailResponse | null>(null);
  const [focusedQuestionId, setFocusedQuestionId] = useState<number | null>(null);
  const [resetTarget, setResetTarget] = useState<MonitorParticipantItem | null>(null);
  const [resetting, setResetting] = useState(false);

  const detailDialogRef = useRef<HTMLDialogElement | null>(null);
  const resetDialogRef = useRef<HTMLDialogElement | null>(null);

  const loadMonitor = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const params = new URLSearchParams();
        if (subjectId) params.set('subjectId', subjectId);
        if (classroomId) params.set('classroomId', classroomId);
        if (examId) params.set('examId', examId);
        const res = await apiFetch<{ participants: MonitorParticipantItem[] }>(
          `/api/teacher/monitor?${params.toString()}`
        );
        setParticipants(res.participants);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [subjectId, classroomId, examId]
  );

  useEffect(() => {
    void loadMonitor(false);
  }, [loadMonitor]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      void loadMonitor(true);
    }, 5000);
    return () => window.clearInterval(id);
  }, [autoRefresh, loadMonitor]);

  async function handleInspectPill(attemptId: number, questionId: number | null) {
    const res = await apiFetch<AttemptDetailResponse>(`/api/teacher/attempts/${attemptId}`);
    setDetail(res);
    setFocusedQuestionId(questionId);
    detailDialogRef.current?.showModal();
  }

  async function handleResetConfirm(mode: 'unlock' | 'reset_fresh') {
    if (!resetTarget) return;
    setResetting(true);
    try {
      await apiFetch(`/api/teacher/attempts/${resetTarget.id}/reset`, {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
      resetDialogRef.current?.close();
      setResetTarget(null);
      await loadMonitor(false);
    } finally {
      setResetting(false);
    }
  }

  const selectedExam = exams.find((e) => String(e.id) === examId);
  const headerLabel = selectedExam ? selectedExam.title : 'การสอบทั้งหมด';

  const focusedAnswer =
    detail && focusedQuestionId
      ? detail.answers.find((a) => a.question_id === focusedQuestionId) ?? null
      : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <section className="card">
        <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '0.9rem' }}>
          <h2 style={{ fontSize: '1.2rem', margin: 0 }}>
            Monitor ผู้เข้าทำ {headerLabel} ({participants.length} คน)
          </h2>

          <div className="row-wrap">
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                fontSize: '0.88rem',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                style={{ width: '17px', height: '17px', minHeight: 'auto' }}
              />
              <span>อัปเดตอัตโนมัติ (5 วิ)</span>
            </label>
            <button type="button" className="btn-secondary btn-sm" onClick={() => void loadMonitor(false)}>
              <RefreshCw size={15} aria-hidden="true" />
              <span>รีเฟรช</span>
            </button>
          </div>
        </div>

        <div className="grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', marginBottom: '1rem' }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="mon-subject">รายวิชา</label>
            <select
              id="mon-subject"
              value={subjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setExamId('');
              }}
            >
              <option value="">ทุกวิชา</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="mon-room">ห้องเรียน</label>
            <select id="mon-room" value={classroomId} onChange={(e) => setClassroomId(e.target.value)}>
              <option value="">ทุกห้อง</option>
              {classrooms.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="mon-exam">ชุดข้อสอบ</label>
            <select id="mon-exam" value={examId} onChange={(e) => setExamId(e.target.value)}>
              <option value="">ทุกชุดข้อสอบ</option>
              {exams
                .filter((ex) => !subjectId || String(ex.subject_id) === subjectId)
                .map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    [{ex.exam_code}] {ex.title}
                  </option>
                ))}
            </select>
          </div>
        </div>

        {loading && participants.length === 0 ? (
          <p>กำลังโหลดข้อมูล Monitor...</p>
        ) : participants.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', margin: 0 }}>ยังไม่มีผู้เข้าทำข้อสอบตามเงื่อนไขที่เลือก</p>
        ) : (
          <div className="table-wrapper" tabIndex={0} role="region" aria-label="ตาราง Monitor ผู้เข้าทำข้อสอบ">
            <table className="data-table">
              <thead>
                <tr>
                  <th>ชั้น/เลขที่</th>
                  <th>ชื่อ-นามสกุล</th>
                  <th>รายข้อ (คลิกดูเฉลย)</th>
                  <th>กันโกง</th>
                  <th>สถานะ</th>
                  <th>คะแนน</th>
                  <th>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {participants.map((p) => {
                  const isInProgress = p.status === 'in_progress';
                  return (
                    <tr key={p.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <strong>
                          {p.classroom_name} #{p.student_no > 0 ? p.student_no : p.student_code}
                        </strong>
                      </td>
                      <td>
                        <strong>{p.student_name}</strong>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          {p.student_code} • [{p.exam_code}]
                        </div>
                      </td>
                      <td>
                        <div className="monitor-pills">
                          {p.pills.map((pill) => {
                            const cls =
                              pill.is_correct === true
                                ? 'correct'
                                : pill.is_correct === false
                                  ? 'wrong'
                                  : pill.answered
                                    ? 'answered'
                                    : 'empty';
                            const title =
                              pill.is_correct === true
                                ? `ข้อ ${pill.order_number}: ตอบถูก (คลิกดูเฉลย)`
                                : pill.is_correct === false
                                  ? `ข้อ ${pill.order_number}: ตอบผิด (คลิกดูเฉลย)`
                                  : pill.answered
                                    ? `ข้อ ${pill.order_number}: ตอบแล้ว (กำลังทำ)`
                                    : `ข้อ ${pill.order_number}: ยังไม่ตอบ`;
                            return (
                              <button
                                key={pill.question_id}
                                type="button"
                                className={`monitor-pill ${cls}`}
                                title={title}
                                aria-label={title}
                                onClick={() => void handleInspectPill(p.id, pill.question_id)}
                              >
                                <span className="pill-dot" aria-hidden="true" />
                                <span>{pill.order_number}</span>
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          style={{
                            borderColor: p.violation_count > 0 ? '#fca5a5' : 'var(--border)',
                            color: p.violation_count > 0 ? 'var(--danger)' : 'var(--text-muted)',
                            background: p.violation_count > 0 ? '#fef2f2' : 'transparent',
                          }}
                          onClick={() => void handleInspectPill(p.id, null)}
                        >
                          {p.violation_count} ครั้ง
                        </button>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <span
                          className={`badge ${
                            p.status === 'submitted'
                              ? 'badge-green'
                              : isInProgress
                                ? 'badge-blue'
                                : 'badge-red'
                          }`}
                        >
                          {p.status === 'submitted'
                            ? 'ส่งแล้ว'
                            : isInProgress
                              ? `กำลังทำ (${p.answered_count}/${p.total_questions})`
                              : p.status === 'auto_submitted'
                                ? 'ส่งอัตโนมัติ'
                                : 'ถูกล็อก'}
                        </span>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <strong>
                          {isInProgress ? `-/${p.total_questions}` : `${p.score}/${p.total_questions}`}
                        </strong>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => {
                            setResetTarget(p);
                            resetDialogRef.current?.showModal();
                          }}
                        >
                          <RotateCcw size={14} aria-hidden="true" />
                          <span>รีเซ็ต</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Quick Per-Question & Attempt Review Modal */}
      <dialog ref={detailDialogRef} aria-labelledby="attempt-detail-title" style={{ maxInlineSize: 'min(95vw, 820px)' }}>
        {detail && (
          <>
            <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '0.75rem' }}>
              <div>
                <h1 id="attempt-detail-title" style={{ fontSize: '1.2rem', margin: 0 }}>
                  {detail.attempt.classroom_name} #{detail.attempt.student_no > 0 ? detail.attempt.student_no : '-'} •{' '}
                  {detail.attempt.student_name} ({detail.attempt.student_code})
                </h1>
                <div style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                  {detail.attempt.exam_title} •{' '}
                  {detail.attempt.status === 'in_progress'
                    ? 'กำลังทำข้อสอบ'
                    : `คะแนน ${detail.attempt.score}/${detail.attempt.total_questions} (${detail.attempt.percentage}%)`}
                </div>
              </div>
              <form method="dialog">
                <button type="submit" className="btn-secondary btn-sm">
                  ปิด
                </button>
              </form>
            </div>

            <div style={{ maxBlockSize: '68dvh', overflow: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {detail.violations.length > 0 && (
                <section className="alert alert-error" style={{ flexDirection: 'column' }}>
                  <div className="row-wrap" style={{ fontWeight: 700 }}>
                    <ShieldAlert size={18} aria-hidden="true" />
                    <span>ประวัติการละเมิดกฎ ({detail.violations.length} เหตุการณ์)</span>
                  </div>
                  <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.86rem' }}>
                    {detail.violations.map((v) => (
                      <li key={v.id}>
                        <strong>[{v.event_type}]</strong> {v.detail} — <small>{v.created_at}</small>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {focusedAnswer ? (
                <section>
                  <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '0.6rem' }}>
                    <h2 style={{ fontSize: '1.05rem', margin: 0 }}>รายละเอียดข้อที่เลือกดู</h2>
                    <button type="button" className="btn-secondary btn-sm" onClick={() => setFocusedQuestionId(null)}>
                      ดูทั้งหมดทุกข้อ
                    </button>
                  </div>
                  <article
                    style={{
                      border: `1.5px solid ${focusedAnswer.is_correct ? '#86efac' : '#fca5a5'}`,
                      background: focusedAnswer.is_correct ? '#f0fdf4' : '#fef2f2',
                      borderRadius: '10px',
                      padding: '1rem',
                    }}
                  >
                    <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '0.45rem' }}>
                      <strong>คำถาม</strong>
                      <span className={`badge ${focusedAnswer.is_correct ? 'badge-green' : 'badge-red'}`}>
                        {focusedAnswer.is_correct ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                        {focusedAnswer.is_correct ? 'ตอบถูก' : 'ตอบผิด'}
                      </span>
                    </div>
                    <p style={{ fontWeight: 700, marginTop: 0 }}>{focusedAnswer.question_text}</p>
                    <ul style={{ margin: '0.5rem 0', paddingLeft: '1.2rem' }}>
                      {(['A', 'B', 'C', 'D'] as const).map((k) => {
                        const isCorrect = focusedAnswer.correct_choice === k;
                        const isSelected = focusedAnswer.selected_choice === k;
                        return (
                          <li
                            key={k}
                            style={{
                              fontWeight: isCorrect || isSelected ? 700 : 400,
                              color: isCorrect ? 'var(--success)' : isSelected ? 'var(--danger)' : undefined,
                            }}
                          >
                            {k}. {focusedAnswer.choices[k]}
                            {isCorrect ? ' ✓ (เฉลย)' : ''}
                            {isSelected ? ' ← นักศึกษาเลือกข้อนี้' : ''}
                          </li>
                        );
                      })}
                    </ul>
                    {focusedAnswer.explanation && (
                      <div style={{ fontSize: '0.88rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>
                        <strong>คำอธิบาย:</strong> {focusedAnswer.explanation}
                      </div>
                    )}
                  </article>
                </section>
              ) : (
                <section style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  <h2 style={{ fontSize: '1.05rem', margin: 0 }}>คำตอบรายข้อเทียบเฉลย</h2>
                  {detail.answers.map((item) => (
                    <article
                      key={item.question_id}
                      style={{
                        border: `1px solid ${item.is_correct ? '#86efac' : '#fecaca'}`,
                        background: item.is_correct ? '#f0fdf4' : '#fef2f2',
                        borderRadius: '10px',
                        padding: '0.8rem',
                      }}
                    >
                      <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '0.3rem' }}>
                        <strong>ข้อที่ {item.order_number}</strong>
                        <span className={`badge ${item.is_correct ? 'badge-green' : 'badge-red'}`}>
                          {item.is_correct ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                          {item.is_correct ? 'ถูก' : 'ผิด'}
                        </span>
                      </div>
                      <div style={{ fontWeight: 600, marginBottom: '0.3rem' }}>{item.question_text}</div>
                      <div style={{ fontSize: '0.88rem' }}>
                        นักศึกษาตอบ:{' '}
                        <strong>
                          {item.selected_choice
                            ? `${item.selected_choice}. ${item.choices[item.selected_choice]}`
                            : 'ไม่ได้ตอบ'}
                        </strong>
                      </div>
                      <div style={{ fontSize: '0.88rem', color: 'var(--success)' }}>
                        เฉลย:{' '}
                        <strong>
                          {item.correct_choice}. {item.choices[item.correct_choice]}
                        </strong>
                      </div>
                    </article>
                  ))}
                </section>
              )}
            </div>
          </>
        )}
      </dialog>

      {/* Reset / Unlock Confirmation Modal */}
      <dialog ref={resetDialogRef} aria-labelledby="reset-dialog-title">
        {resetTarget && (
          <>
            <h1 id="reset-dialog-title" style={{ fontSize: '1.2rem' }}>
              จัดการสิทธิ์สอบ: {resetTarget.student_name}
            </h1>
            <p style={{ color: 'var(--text-muted)', marginTop: 0 }}>
              {resetTarget.classroom_name} #{resetTarget.student_no > 0 ? resetTarget.student_no : resetTarget.student_code}{' '}
              • [{resetTarget.exam_code}]
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginBlock: '1rem' }}>
              <button
                type="button"
                className="btn-primary"
                disabled={resetting}
                onClick={() => void handleResetConfirm('unlock')}
              >
                <Unlock size={16} aria-hidden="true" />
                <span>ปลดล็อกทำต่อ (เก็บคำตอบเดิม รีเซ็ตจำนวนครั้งละเมิดเป็น 0)</span>
              </button>
              <button
                type="button"
                className="btn-danger"
                disabled={resetting}
                onClick={() => void handleResetConfirm('reset_fresh')}
              >
                <RotateCcw size={16} aria-hidden="true" />
                <span>รีเซ็ตเริ่มสอบใหม่ทั้งหมด (ลบคำตอบเดิมให้นักเรียนเข้าสอบใหม่)</span>
              </button>
            </div>
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <form method="dialog">
                <button type="submit" className="btn-secondary btn-sm">
                  ยกเลิก
                </button>
              </form>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
