import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Lock,
  Maximize2,
  Send,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { detectMobileSplitScreen, useAntiCheat } from '../hooks/useAntiCheat.ts';
import type {
  ChoiceKey,
  StartExamResponse,
  StudentExamResult,
  ViolationEventType,
  ViolationResult,
} from '../../../shared/types.ts';

interface ExamRoomPageProps {
  initialSession: StartExamResponse;
  onExit: () => void;
}

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ExamRoomPage({ initialSession, onExit }: ExamRoomPageProps) {
  const [startedFullscreen, setStartedFullscreen] = useState<boolean>(initialSession.status !== 'in_progress');
  const [result, setResult] = useState<StudentExamResult | null>(initialSession.result ?? null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<number, ChoiceKey | null>>(() => {
    const init: Record<number, ChoiceKey | null> = {};
    for (const q of initialSession.questions) {
      init[q.id] = q.selected_choice;
    }
    return init;
  });
  const [remainingSeconds, setRemainingSeconds] = useState(initialSession.remaining_seconds);
  const [violationCount, setViolationCount] = useState(initialSession.violation_count);
  const [submitting, setSubmitting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [preExamSplitBlocked, setPreExamSplitBlocked] = useState<boolean>(() => detectMobileSplitScreen());

  const warningDialogRef = useRef<HTMLDialogElement | null>(null);
  const submitDialogRef = useRef<HTMLDialogElement | null>(null);

  const isExamActive = startedFullscreen && !result && initialSession.status === 'in_progress';

  useEffect(() => {
    if (startedFullscreen) return;
    const onResize = () => setPreExamSplitBlocked(detectMobileSplitScreen());
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
    };
  }, [startedFullscreen]);

  const handleViolationReport = useCallback(
    async (eventType: ViolationEventType, detail: string) => {
      try {
        const res = await apiFetch<ViolationResult>('/api/student/violation', {
          method: 'POST',
          headers: { 'x-attempt-token': initialSession.attempt_token },
          body: JSON.stringify({
            attempt_id: initialSession.attempt_id,
            event_type: eventType,
            detail,
          }),
        });
        setViolationCount(res.violation_count);
        if (res.locked_or_submitted && res.result) {
          warningDialogRef.current?.close();
          setResult(res.result);
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          }
          return;
        }
        if (!warningDialogRef.current?.open) {
          warningDialogRef.current?.showModal();
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('ซ้อน')) {
          setSaveError(err.message);
        }
        if (!warningDialogRef.current?.open) {
          warningDialogRef.current?.showModal();
        }
      }
    },
    [initialSession.attempt_id, initialSession.attempt_token]
  );

  const { isMasked, lastWarning, enterFullscreen, resumeExamView } = useAntiCheat({
    enabled: isExamActive,
    onViolation: handleViolationReport,
  });

  const submitExam = useCallback(
    async (auto = false) => {
      if (submitting || result) return;
      setSubmitting(true);
      try {
        const res = await apiFetch<{ result: StudentExamResult }>('/api/student/submit', {
          method: 'POST',
          headers: { 'x-attempt-token': initialSession.attempt_token },
          body: JSON.stringify({
            attempt_id: initialSession.attempt_id,
            auto,
          }),
        });
        submitDialogRef.current?.close();
        warningDialogRef.current?.close();
        setResult(res.result);
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : 'ส่งข้อสอบไม่สำเร็จ');
      } finally {
        setSubmitting(false);
      }
    },
    [initialSession.attempt_id, initialSession.attempt_token, result, submitting]
  );

  // Countdown timer
  useEffect(() => {
    if (!isExamActive) return;
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          void submitExam(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isExamActive, submitExam]);

  async function handleBeginLockedMode() {
    if (detectMobileSplitScreen()) {
      setPreExamSplitBlocked(true);
      return;
    }
    await enterFullscreen();
    setStartedFullscreen(true);
  }

  async function handleResumeFullscreen() {
    await resumeExamView();
    warningDialogRef.current?.close();
  }

  async function handleSelectChoice(questionId: number, slot: ChoiceKey) {
    if (!isExamActive || isMasked) return;
    setSaveError(null);
    setAnswers((prev) => ({ ...prev, [questionId]: slot }));
    try {
      await apiFetch('/api/student/answer', {
        method: 'POST',
        headers: { 'x-attempt-token': initialSession.attempt_token },
        body: JSON.stringify({
          attempt_id: initialSession.attempt_id,
          question_id: questionId,
          selected_choice: slot,
        }),
      });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'บันทึกคำตอบไม่สำเร็จ กรุณาลองเลือกอีกครั้ง');
    }
  }

  // Result view
  if (result) {
    const isAuto = result.status === 'auto_submitted' || result.status === 'locked';
    return (
      <main className="container" style={{ maxInlineSize: '820px', paddingBlockStart: '2rem' }}>
        <section className="card">
          <div className="row-wrap" style={{ marginBottom: '1rem' }}>
            {isAuto ? (
              <span className="badge badge-red">
                <ShieldAlert size={16} aria-hidden="true" />
                ระบบส่งข้อสอบอัตโนมัติ (หมดเวลา หรือละเมิดกฎครบกำหนด)
              </span>
            ) : (
              <span className="badge badge-green">
                <CheckCircle2 size={16} aria-hidden="true" />
                ส่งข้อสอบเรียบร้อยแล้ว
              </span>
            )}
          </div>

          <h1 style={{ fontSize: '1.55rem', marginBottom: '0.4rem' }}>{initialSession.exam.title}</h1>
          <p style={{ color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
            เลขที่ {initialSession.student.student_no || '-'} • {initialSession.student.student_name} (รหัส{' '}
            {initialSession.student.student_code}) • ห้อง {initialSession.student.classroom_name}
          </p>

          <div className="stat-grid" style={{ marginBottom: '1.5rem' }}>
            <div className="stat-card">
              <div style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>สถานะการส่ง</div>
              <div className="stat-value" style={{ fontSize: '1.2rem' }}>
                {isAuto ? 'ส่งอัตโนมัติ' : 'ส่งปกติ'}
              </div>
            </div>
            <div className="stat-card">
              <div style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>คะแนนที่ได้</div>
              <div className="stat-value">
                {result.show_score_to_student && result.score !== null
                  ? `${result.score} / ${result.total_questions}`
                  : 'ซ่อนคะแนนตามการตั้งค่าครู'}
              </div>
              {result.show_score_to_student && result.percentage !== null && (
                <div style={{ fontSize: '0.9rem', color: 'var(--primary)', fontWeight: 700 }}>
                  ร้อยละ {result.percentage}%
                </div>
              )}
            </div>
            <div className="stat-card">
              <div style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>การละเมิดกฎการสอบ</div>
              <div
                className="stat-value"
                style={{ color: result.violation_count > 0 ? 'var(--danger)' : 'var(--success)' }}
              >
                {result.violation_count} ครั้ง
              </div>
            </div>
          </div>

          {result.show_answers_to_student && result.answers ? (
            <div>
              <h2 style={{ fontSize: '1.2rem', marginBottom: '0.75rem' }}>เฉลยข้อสอบรายข้อ</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                {result.answers.map((item) => (
                  <article
                    key={item.question_id}
                    className="card-plain"
                    style={{
                      borderColor: item.is_correct ? '#99f6e4' : '#fecaca',
                      background: item.is_correct ? '#ecfdf5' : '#fef2f2',
                      boxShadow: 'none',
                    }}
                  >
                    <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                      <strong>ข้อที่ {item.order_number}</strong>
                      <span className={`badge ${item.is_correct ? 'badge-green' : 'badge-red'}`}>
                        {item.is_correct ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                        {item.is_correct ? 'ตอบถูก' : 'ตอบผิด'}
                      </span>
                    </div>
                    <p style={{ fontWeight: 600, marginBlock: '0.35rem' }}>{item.question_text}</p>
                    <div style={{ fontSize: '0.9rem' }}>
                      คำตอบของคุณ: <strong>{item.selected_choice ?? 'ไม่ได้เลือก'}</strong> | เฉลย:{' '}
                      <strong>
                        {item.correct_choice}. {item.choices[item.correct_choice]}
                      </strong>
                    </div>
                    {item.explanation && (
                      <div style={{ fontSize: '0.875rem', color: 'var(--text-muted)', marginTop: '0.35rem' }}>
                        คำอธิบาย: {item.explanation}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </div>
          ) : (
            <div className="alert alert-info">
              <span>ครูผู้สอนตั้งค่าซ่อนเฉลยสำหรับนักเรียน หากต้องการทราบรายละเอียดข้อถูก-ผิด สามารถสอบถามครูผู้สอนได้โดยตรง</span>
            </div>
          )}

          <div style={{ marginTop: '1.5rem' }}>
            <button type="button" className="btn-primary" onClick={onExit}>
              กลับสู่หน้าหลัก
            </button>
          </div>
        </section>
      </main>
    );
  }

  // Pre-exam briefing
  if (!startedFullscreen) {
    return (
      <main className="container" style={{ maxInlineSize: '660px', paddingBlockStart: '2rem' }}>
        <section className="card">
          <span className="badge badge-blue" style={{ marginBottom: '0.75rem' }}>
            พร้อมเข้าสู่โหมดสอบเต็มจอ
          </span>
          <h1 style={{ fontSize: '1.45rem', marginBottom: '0.4rem' }}>{initialSession.exam.title}</h1>
          <p style={{ color: 'var(--text-muted)' }}>
            เลขที่ <strong>{initialSession.student.student_no || '-'}</strong> •{' '}
            <strong>{initialSession.student.student_name}</strong> ({initialSession.student.student_code}) • ห้อง{' '}
            <strong>{initialSession.student.classroom_name}</strong>
          </p>

          {preExamSplitBlocked && (
            <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
              <ShieldAlert size={20} style={{ flexShrink: 0 }} aria-hidden="true" />
              <div>
                <strong>ตรวจพบโหมดแบ่งครึ่งหน้าจอ / หน้าต่างลอยบนมือถือ:</strong> กรุณาปิดหน้าต่างแอปหรือเว็บ AI
                ที่เปิดซ้อนอยู่ และขยายหน้าเบราว์เซอร์ให้เต็มจอก่อนเริ่มสอบ
              </div>
            </div>
          )}

          <div className="alert alert-warning" style={{ marginBlock: '1rem' }}>
            <Lock size={20} style={{ flexShrink: 0 }} aria-hidden="true" />
            <div>
              <strong>ข้อปฏิบัติขณะสอบ:</strong>
              <ul style={{ margin: '0.35rem 0 0 1.1rem', padding: 0 }}>
                <li>ระบบจะล็อกหน้าจอเต็มจอทันที และบันทึกคำตอบอัตโนมัติทุกครั้งที่กดเลือก</li>
                <li>ห้ามสลับแท็บ สลับแอป พับหน้าจอ หรือย่อ/แบ่งครึ่งหน้าจอบนมือถือและคอม</li>
                <li>ห้ามกดค้างเลือกข้อความ คัดลอก คลิกขวา เปิด DevTools หรือเปิดแท็บซ้อน</li>
                <li>
                  หากละเมิดครบ <strong>{initialSession.exam.max_violations} ครั้ง</strong> ระบบจะล็อกและส่งข้อสอบอัตโนมัติทันที
                </li>
              </ul>
            </div>
          </div>

          <button
            type="button"
            className="btn-primary"
            style={{ width: '100%' }}
            disabled={preExamSplitBlocked}
            onClick={handleBeginLockedMode}
          >
            <Maximize2 size={18} aria-hidden="true" />
            <span>
              {preExamSplitBlocked
                ? 'กรุณาปิดหน้าต่างแบ่งครึ่งจอก่อนเริ่มสอบ'
                : 'เข้าสู่โหมดเต็มจอและเริ่มทำข้อสอบทันที'}
            </span>
          </button>
        </section>
      </main>
    );
  }

  const questions = initialSession.questions;
  const currentQ = questions[currentIdx];
  const answeredCount = questions.filter((q) => Boolean(answers[q.id])).length;
  const progressPct = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;
  const watermarkLabel = `เลขที่ ${initialSession.student.student_no || '-'} • ${initialSession.student.student_code} • ${
    initialSession.student.student_name
  } (${initialSession.student.classroom_name})`;

  return (
    <div
      className="exam-fullscreen-shell exam-shield notranslate"
      translate="no"
      spellCheck={false}
      {...({ writingSuggestions: 'false' } as Record<string, string>)}
    >
      <header className="topbar">
        <div className="topbar-inner">
          <div>
            <div style={{ fontWeight: 700, fontSize: '1rem' }}>{initialSession.exam.title}</div>
            <div style={{ fontSize: '0.825rem', opacity: 0.9 }}>
              เลขที่ {initialSession.student.student_no || '-'} • {initialSession.student.student_name} • ห้อง{' '}
              {initialSession.student.classroom_name}
            </div>
          </div>

          <div className="row-wrap">
            <span className={`badge ${violationCount > 0 ? 'badge-red' : 'badge-green'}`}>
              <ShieldAlert size={15} aria-hidden="true" />
              ละเมิด {violationCount}/{initialSession.exam.max_violations}
            </span>
            <span className={`badge ${remainingSeconds <= 60 ? 'badge-red' : 'badge-amber'}`}>
              <Clock size={15} aria-hidden="true" />
              {formatSeconds(remainingSeconds)}
            </span>
            <button
              type="button"
              className="btn-success btn-sm"
              onClick={() => submitDialogRef.current?.showModal()}
              disabled={submitting}
            >
              <Send size={15} aria-hidden="true" />
              <span>
                ส่งข้อสอบ ({answeredCount}/{questions.length})
              </span>
            </button>
          </div>
        </div>
      </header>

      <main
        className={`container ${isMasked ? 'exam-blurred' : ''}`}
        style={{ flex: 1, width: '100%', maxInlineSize: '960px' }}
      >
        {saveError && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
            <span>{saveError}</span>
          </div>
        )}

        {/* Prominent Circular Progress Indicator Panel */}
        <section className="q-circle-panel" aria-label="แถบวงกลมแสดงความคืบหน้าข้อสอบ">
          <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '0.65rem' }}>
            <div className="row-wrap" style={{ gap: '0.75rem' }}>
              <div className="progress-ring-wrapper">
                <progress
                  className="progress-ring"
                  value={progressPct}
                  max={100}
                  aria-label="ความคืบหน้าการทำข้อสอบ"
                  aria-valuetext={`ทำแล้ว ${answeredCount} จาก ${questions.length} ข้อ`}
                  style={{ '--value': progressPct } as React.CSSProperties}
                />
                <div className="progress-ring-content" aria-hidden="true">
                  {answeredCount}/{questions.length}
                </div>
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                  กำลังทำข้อที่ {currentIdx + 1} / {questions.length}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  วงสีเขียว = ทำแล้ว • วงสีน้ำเงินมีขอบ = ข้อปัจจุบัน • วงสีขาว = ยังไม่ตอบ
                </div>
              </div>
            </div>
          </div>

          <div className="q-circle-strip">
            {questions.map((q, idx) => {
              const isAnswered = Boolean(answers[q.id]);
              const isCurrent = idx === currentIdx;
              return (
                <button
                  key={q.id}
                  type="button"
                  className={`q-circle ${isAnswered ? 'done' : ''} ${isCurrent ? 'active' : ''}`}
                  onClick={() => setCurrentIdx(idx)}
                  aria-current={isCurrent ? 'step' : undefined}
                  aria-label={`ข้อที่ ${idx + 1}${isAnswered ? ' ตอบแล้ว' : ' ยังไม่ตอบ'}`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        </section>

        {/* Active Question Card with Subtle Watermark */}
        <article className="card exam-question-card" style={{ marginBottom: '1rem' }}>
          <div className="exam-watermark" aria-hidden="true">
            <span>{watermarkLabel}</span>
            <span>{watermarkLabel}</span>
            <span>{watermarkLabel}</span>
            <span>{watermarkLabel}</span>
          </div>

          <div className="exam-question-content">
            <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '0.75rem' }}>
              <span className="badge badge-blue">
                ข้อที่ {currentIdx + 1} จาก {questions.length}
              </span>
              <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                ตอบแล้ว {answeredCount} / {questions.length} ข้อ
              </span>
            </div>

            <h2 style={{ fontSize: 'clamp(1.1rem, 2.4vw, 1.35rem)', marginBottom: '1.15rem' }}>
              {currentQ.question_text}
            </h2>

            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="visually-hidden">ตัวเลือกคำตอบข้อที่ {currentIdx + 1}</legend>
              <div className="choice-list">
                {currentQ.choices.map((ch) => {
                  const isSelected = answers[currentQ.id] === ch.slot;
                  const inputId = `q-${currentQ.id}-slot-${ch.slot}`;
                  return (
                    <label key={ch.slot} htmlFor={inputId} className={`choice-card ${isSelected ? 'selected' : ''}`}>
                      <input
                        id={inputId}
                        type="radio"
                        name={`question-${currentQ.id}`}
                        value={ch.slot}
                        checked={isSelected}
                        onChange={() => void handleSelectChoice(currentQ.id, ch.slot)}
                        className="visually-hidden"
                      />
                      <span className="choice-slot" aria-hidden="true">
                        {ch.slot}
                      </span>
                      <span style={{ flex: 1 }}>{ch.text}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="row-wrap" style={{ justifyContent: 'space-between', marginTop: '1.35rem' }}>
              <button
                type="button"
                className="btn-secondary"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              >
                ข้อก่อนหน้า
              </button>
              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                >
                  ข้อถัดไป
                </button>
              ) : (
                <button type="button" className="btn-success" onClick={() => submitDialogRef.current?.showModal()}>
                  ตรวจทานและส่งข้อสอบ
                </button>
              )}
            </div>
          </div>
        </article>
      </main>

      {/* Anti-cheat warning modal */}
      <dialog
        ref={warningDialogRef}
        aria-labelledby="anticheat-title"
        closedby="none"
        onCancel={(e) => {
          e.preventDefault();
        }}
      >
        <div className="row-wrap" style={{ color: 'var(--danger)', marginBottom: '0.5rem' }}>
          <AlertTriangle size={24} aria-hidden="true" />
          <h1 id="anticheat-title" style={{ fontSize: '1.25rem', margin: 0 }}>
            ตรวจพบพฤติกรรมเสี่ยงต่อการทุจริต
          </h1>
        </div>
        <p style={{ marginBlock: '0.75rem' }}>{lastWarning ?? 'กรุณาทำข้อสอบในโหมดเต็มจอและห้ามสลับหน้าจอ'}</p>
        <p style={{ fontWeight: 700, color: 'var(--danger)' }}>
          บันทึกการละเมิดแล้ว: {violationCount} / {initialSession.exam.max_violations} ครั้ง
        </p>
        <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)' }}>
          หากครบ {initialSession.exam.max_violations} ครั้ง ระบบจะล็อกและส่งข้อสอบอัตโนมัติทันที
        </p>
        <div style={{ marginTop: '1rem' }}>
          <button type="button" className="btn-primary" style={{ width: '100%' }} onClick={handleResumeFullscreen} autoFocus>
            <Maximize2 size={18} aria-hidden="true" />
            <span>กลับเข้าสู่โหมดเต็มจอและทำข้อสอบต่อ</span>
          </button>
        </div>
      </dialog>

      {/* Submit confirmation modal */}
      <dialog ref={submitDialogRef} aria-labelledby="submit-confirm-title">
        <h1 id="submit-confirm-title" style={{ fontSize: '1.25rem' }}>
          ยืนยันการส่งข้อสอบ?
        </h1>
        <p>
          คุณตอบคำถามแล้ว <strong>{answeredCount}</strong> จากทั้งหมด <strong>{questions.length}</strong> ข้อ
          {answeredCount < questions.length && ' (ยังมีข้อที่ยังไม่ได้เลือกคำตอบ)'}
        </p>
        <div className="row-wrap" style={{ justifyContent: 'flex-end', marginTop: '1.25rem' }}>
          <form method="dialog">
            <button type="submit" className="btn-secondary" autoFocus>
              กลับไปทำต่อ
            </button>
          </form>
          <button type="button" className="btn-primary" disabled={submitting} onClick={() => void submitExam(false)}>
            {submitting ? 'กำลังส่ง...' : 'ยืนยันส่งข้อสอบ'}
          </button>
        </div>
      </dialog>
    </div>
  );
}
