import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  Sparkles,
  Plus,
  Trash2,
  Download,
  Eye,
  Save,
  CheckCircle2,
  FileUp,
  Scale,
  ClipboardPaste,
  BookPlus,
  QrCode,
  Copy,
  KeyRound,
  Printer,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  AIProvider,
  AISettingsPublic,
  ChoiceKey,
  Classroom,
  DifficultyLevel,
  Exam,
  ParsedVocationalSyllabus,
  QuestionDifficulty,
  QuestionTeacher,
  Subject,
} from '../../../shared/types.ts';

interface TeacherExamBuilderTabProps {
  subjects: Subject[];
  classrooms: Classroom[];
  exams: Exam[];
  onRefresh: () => Promise<void>;
}

const EMPTY_QUESTION = (idx: number): QuestionTeacher => ({
  order_index: idx,
  question_text: '',
  choice_a: '',
  choice_b: '',
  choice_c: '',
  choice_d: '',
  correct_choice: 'A',
  explanation: '',
  difficulty: 'medium',
});

export function TeacherExamBuilderTab({ subjects, classrooms, exams, onRefresh }: TeacherExamBuilderTabProps) {
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState<string>(subjects[0] ? String(subjects[0].id) : '');
  const [examCode, setExamCode] = useState('');

  // Structured Vocational Syllabus Fields
  const [detectedCode, setDetectedCode] = useState('');
  const [detectedName, setDetectedName] = useState('');
  const [learningOutcomes, setLearningOutcomes] = useState('');
  const [objectives, setObjectives] = useState('');
  const [competencies, setCompetencies] = useState('');
  const [courseDescription, setCourseDescription] = useState('');

  // Difficulty Breakdown Counts + Applied Mode
  const [easyCount, setEasyCount] = useState(2);
  const [mediumCount, setMediumCount] = useState(2);
  const [hardCount, setHardCount] = useState(1);
  const [appliedCount, setAppliedCount] = useState(2);
  const [appliedMode, setAppliedMode] = useState(false);

  const [extraPrompt, setExtraPrompt] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [maxViolations, setMaxViolations] = useState(3);
  const [selectedRooms, setSelectedRooms] = useState<number[]>(() => classrooms.map((c) => c.id));
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleChoices, setShuffleChoices] = useState(true);
  const [showScore, setShowScore] = useState(true);
  const [showAnswers, setShowAnswers] = useState(false);

  const [questions, setQuestions] = useState<QuestionTeacher[]>([]);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [syllabusStatus, setSyllabusStatus] = useState<string | null>(null);
  const [parsingSyllabus, setParsingSyllabus] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [lastCreatedExam, setLastCreatedExam] = useState<{ exam_code: string; title: string } | null>(null);

  // Quick AI Key Setup state
  const [aiStatus, setAiStatus] = useState<AISettingsPublic | null>(null);
  const [showQuickKey, setShowQuickKey] = useState(false);
  const [quickProvider, setQuickProvider] = useState<AIProvider>('gemini');
  const [quickModel, setQuickModel] = useState('gemini-3.5-flash-lite');
  const [quickApiKey, setQuickApiKey] = useState('');
  const [savingKey, setSavingKey] = useState(false);

  // QR Code Modal state
  const [qrTarget, setQrTarget] = useState<{ exam_code: string; title: string } | null>(null);
  const [networkOrigins, setNetworkOrigins] = useState<string[]>([]);
  const [qrBaseUrl, setQrBaseUrl] = useState<string>(() => window.location.origin);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);

  const [keyExam, setKeyExam] = useState<{ exam: Exam; questions: QuestionTeacher[] } | null>(null);
  const keyDialogRef = useRef<HTMLDialogElement | null>(null);
  const pasteDialogRef = useRef<HTMLDialogElement | null>(null);
  const qrDialogRef = useRef<HTMLDialogElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void apiFetch<{ settings: AISettingsPublic }>('/api/teacher/ai-settings')
      .then((res) => {
        setAiStatus(res.settings);
        if (res.settings.provider !== 'demo') {
          setQuickProvider(res.settings.provider);
          setQuickModel(res.settings.model);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!qrTarget) return;
    const cleanBase = qrBaseUrl.replace(/\/+$/, '');
    const fullUrl = `${cleanBase}/?code=${encodeURIComponent(qrTarget.exam_code)}`;
    void QRCode.toDataURL(fullUrl, { width: 320, margin: 2, color: { dark: '#142c4c', light: '#ffffff' } }).then(
      setQrDataUrl
    );
  }, [qrTarget, qrBaseUrl]);

  useEffect(() => {
    if (!subjectId && subjects.length > 0) {
      setSubjectId(String(subjects[0].id));
    }
  }, [subjectId, subjects]);

  useEffect(() => {
    if (selectedRooms.length === 0 && classrooms.length > 0) {
      setSelectedRooms(classrooms.map((c) => c.id));
    }
  }, [classrooms, selectedRooms.length]);

  const totalRequestedCount =
    Math.max(0, easyCount) + Math.max(0, mediumCount) + Math.max(0, hardCount) + Math.max(0, appliedCount);

  function combineVocationalText(): string {
    return [
      learningOutcomes.trim() ? `ผลลัพธ์การเรียนรู้ระดับรายวิชา:\n${learningOutcomes.trim()}` : '',
      objectives.trim() ? `จุดประสงค์รายวิชา:\n${objectives.trim()}` : '',
      competencies.trim() ? `สมรรถนะรายวิชา:\n${competencies.trim()}` : '',
      courseDescription.trim() ? `คำอธิบายรายวิชา:\n${courseDescription.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  function applyParsedSyllabus(parsed: ParsedVocationalSyllabus, rawText: string, sourceLabel: string) {
    if (parsed.subject_code) setDetectedCode(parsed.subject_code);
    if (parsed.subject_name) {
      setDetectedName(parsed.subject_name);
      if (!title.trim()) {
        setTitle(`แบบทดสอบ: ${parsed.subject_name}`);
      }
      const match = subjects.find(
        (s) =>
          (parsed.subject_code && s.code.trim() === parsed.subject_code.trim()) ||
          s.name.trim() === parsed.subject_name.trim()
      );
      if (match) setSubjectId(String(match.id));
    }

    const hasStructured =
      Boolean(parsed.learning_outcomes) ||
      Boolean(parsed.objectives) ||
      Boolean(parsed.competencies) ||
      Boolean(parsed.course_description);

    if (hasStructured) {
      if (parsed.learning_outcomes) setLearningOutcomes(parsed.learning_outcomes);
      if (parsed.objectives) setObjectives(parsed.objectives);
      if (parsed.competencies) setCompetencies(parsed.competencies);
      if (parsed.course_description) setCourseDescription(parsed.course_description);
    } else {
      setCourseDescription(rawText);
    }

    setSyllabusStatus(`อ่านข้อมูลหลักสูตรจาก "${sourceLabel}" และแยกหัวข้อเรียบร้อย — สามารถตรวจสอบแก้ไขได้ด้านล่าง`);
  }

  async function handleSyllabusUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSyllabusStatus(null);
    setParsingSyllabus(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiFetch<{
        filename: string;
        total_pages: number;
        raw_text: string;
        parsed: ParsedVocationalSyllabus;
      }>('/api/teacher/parse-syllabus', {
        method: 'POST',
        body: formData,
      });
      applyParsedSyllabus(res.parsed, res.raw_text, `${res.filename} (${res.total_pages} หน้า)`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์หลักสูตรได้');
    } finally {
      setParsingSyllabus(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleParsePastedText() {
    if (!pasteText.trim()) return;
    setError(null);
    setSyllabusStatus(null);
    setParsingSyllabus(true);
    try {
      const res = await apiFetch<{
        filename: string;
        raw_text: string;
        parsed: ParsedVocationalSyllabus;
      }>('/api/teacher/parse-syllabus', {
        method: 'POST',
        body: JSON.stringify({ raw_text: pasteText }),
      });
      applyParsedSyllabus(res.parsed, res.raw_text, 'ข้อความที่วาง');
      pasteDialogRef.current?.close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'แยกหัวข้อหลักสูตรไม่สำเร็จ');
    } finally {
      setParsingSyllabus(false);
    }
  }

  async function handleCreateSubjectFromDetected() {
    if (!detectedCode.trim() || !detectedName.trim()) return;
    setError(null);
    try {
      const existing = subjects.find((s) => s.code.trim() === detectedCode.trim());
      if (existing) {
        setSubjectId(String(existing.id));
        setSyllabusStatus(`เลือกรายวิชา "${existing.code} ${existing.name}" ที่มีอยู่แล้ว`);
        return;
      }
      const res = await apiFetch<{ subject: Subject }>('/api/teacher/subjects', {
        method: 'POST',
        body: JSON.stringify({
          code: detectedCode.trim(),
          name: detectedName.trim(),
          description: courseDescription.trim().slice(0, 300),
        }),
      });
      await onRefresh();
      setSubjectId(String(res.subject.id));
      setSyllabusStatus(`เพิ่มและเลือกรายวิชา "${res.subject.code} ${res.subject.name}" สำเร็จ`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'สร้างรายวิชาไม่สำเร็จ');
    }
  }

  function isChoicesUnbalanced(q: QuestionTeacher): boolean {
    const lens = [q.choice_a, q.choice_b, q.choice_c, q.choice_d].map((c) => c.trim().length);
    const min = Math.min(...lens);
    const max = Math.max(...lens);
    return max > 18 && min > 0 && max / min > 1.65;
  }

  function toggleRoom(id: number) {
    setSelectedRooms((prev) => (prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id]));
  }

  async function handleAIGenerate() {
    setError(null);
    setAiNotice(null);
    if (!title.trim()) {
      setError('กรุณากรอกหัวเรื่องของข้อสอบก่อนสั่ง AI เจนข้อสอบ');
      return;
    }
    if (totalRequestedCount <= 0 || totalRequestedCount > 50) {
      setError('ผลรวมจำนวนข้อสอบต้องอยู่ระหว่าง 1 ถึง 50 ข้อ');
      return;
    }
    setGenerating(true);
    try {
      const breakdown = {
        easy: Math.max(0, easyCount),
        medium: Math.max(0, mediumCount),
        hard: Math.max(0, hardCount),
        applied: Math.max(0, appliedCount),
      };
      const res = await apiFetch<{ mode: string; warning?: string; questions: QuestionTeacher[] }>(
        '/api/teacher/ai-generate',
        {
          method: 'POST',
          body: JSON.stringify({
            subject_id: Number(subjectId),
            title: title.trim(),
            course_objectives: combineVocationalText(),
            count: totalRequestedCount,
            difficulty: 'mixed',
            difficulty_breakdown: breakdown,
            applied_mode: appliedMode,
            extra_prompt: extraPrompt.trim(),
          }),
        }
      );
      setQuestions(res.questions);
      const actual = {
        easy: res.questions.filter((q) => q.difficulty === 'easy').length,
        medium: res.questions.filter((q) => q.difficulty === 'medium').length,
        hard: res.questions.filter((q) => q.difficulty === 'hard').length,
        applied: res.questions.filter((q) => q.difficulty === 'applied').length,
      };
      setAiNotice(
        res.warning ??
          `สร้างข้อสอบ ${res.questions.length} ข้อสำเร็จ (ง่าย ${actual.easy}, ปานกลาง ${actual.medium}, ยาก ${actual.hard}, ประยุกต์ ${actual.applied}) [${
            res.mode === 'demo' ? 'Demo Template' : `AI: ${res.mode}`
          }]`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถสร้างข้อสอบด้วย AI ได้');
    } finally {
      setGenerating(false);
    }
  }

  function updateQuestion(idx: number, patch: Partial<QuestionTeacher>) {
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));
  }

  function inferOverallDifficulty(): DifficultyLevel {
    const activeTiers = [easyCount > 0, mediumCount > 0, hardCount > 0 || appliedCount > 0].filter(Boolean).length;
    if (activeTiers > 1) return 'mixed';
    if (easyCount > 0) return 'easy';
    if (hardCount > 0 || appliedCount > 0) return 'hard';
    return 'medium';
  }

  async function handleSaveExam(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (questions.length === 0) {
      setError('กรุณาสร้างหรือเพิ่มคำถามอย่างน้อย 1 ข้อ');
      return;
    }
    if (selectedRooms.length === 0) {
      setError('กรุณาเลือกห้องเรียนที่อนุญาตให้เข้าสอบอย่างน้อย 1 ห้อง');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ id: number; exam_code: string }>('/api/teacher/exams', {
        method: 'POST',
        body: JSON.stringify({
          exam_code: examCode.trim().toUpperCase() || undefined,
          title: title.trim(),
          subject_id: Number(subjectId),
          course_objectives: combineVocationalText(),
          difficulty: inferOverallDifficulty(),
          duration_minutes: durationMinutes,
          max_violations: maxViolations,
          shuffle_questions: shuffleQuestions,
          shuffle_choices: shuffleChoices,
          show_score_to_student: showScore,
          show_answers_to_student: showAnswers,
          classroom_ids: selectedRooms,
          questions,
        }),
      });
      setSuccessMsg(`บันทึกชุดข้อสอบสำเร็จ! รหัสเข้าสอบคือ "${res.exam_code}"`);
      setLastCreatedExam({ exam_code: res.exam_code, title: title.trim() });
      setTitle('');
      setExamCode('');
      setLearningOutcomes('');
      setObjectives('');
      setCompetencies('');
      setCourseDescription('');
      setDetectedCode('');
      setDetectedName('');
      setQuestions([]);
      setAiNotice(null);
      setSyllabusStatus(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'บันทึกชุดข้อสอบไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleExam(exam: Exam, field: 'is_active' | 'show_score_to_student' | 'show_answers_to_student') {
    await apiFetch(`/api/teacher/exams/${exam.id}/toggle`, {
      method: 'PATCH',
      body: JSON.stringify({ [field]: !exam[field] }),
    });
    await onRefresh();
  }

  async function handleViewKey(examId: number) {
    const data = await apiFetch<{ exam: Exam; questions: QuestionTeacher[] }>(`/api/teacher/exams/${examId}`);
    setKeyExam(data);
    keyDialogRef.current?.showModal();
  }

  async function handleDeleteExam(examId: number) {
    if (!window.confirm('ต้องการลบชุดข้อสอบและประวัติการสอบของชุดนี้ทั้งหมดหรือไม่?')) return;
    await apiFetch(`/api/teacher/exams/${examId}`, { method: 'DELETE' });
    await onRefresh();
  }

  async function handleOpenQrModal(examInfo: { exam_code: string; title: string }) {
    setQrTarget(examInfo);
    setCopiedLink(false);
    const isLocalHost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    setQrBaseUrl(window.location.origin);
    qrDialogRef.current?.showModal();

    if (!isLocalHost) {
      setNetworkOrigins([]);
      return;
    }

    try {
      const net = await apiFetch<{ origins: string[] }>('/api/teacher/network-info');
      const isVirtualAdapter = (origin: string) =>
        origin.includes('192.168.56.') || origin.includes('172.17.') || origin.includes('172.18.') || origin.includes('169.254.');
      const sorted = [...net.origins].sort((a, b) => Number(isVirtualAdapter(a)) - Number(isVirtualAdapter(b)));
      setNetworkOrigins(sorted);
      const preferredLan = sorted.find((o) => !o.includes('localhost') && !o.includes('127.0.0.1') && !isVirtualAdapter(o));
      if (preferredLan) setQrBaseUrl(preferredLan);
    } catch {
      setNetworkOrigins([window.location.origin]);
    }
  }

  async function handleSaveQuickKey() {
    if (!quickApiKey.trim()) {
      setError('กรุณาวาง API Key ก่อนบันทึก');
      return;
    }
    setError(null);
    setSavingKey(true);
    try {
      const res = await apiFetch<{ settings: AISettingsPublic }>('/api/teacher/ai-settings', {
        method: 'PUT',
        body: JSON.stringify({
          provider: quickProvider,
          model: quickModel.trim() || (quickProvider === 'openai' ? 'gpt-4o-mini' : 'gemini-3.5-flash-lite'),
          base_url: quickProvider === 'openai' ? 'https://api.openai.com/v1' : '',
          api_key: quickApiKey.trim(),
        }),
      });
      setAiStatus(res.settings);
      setQuickApiKey('');
      setShowQuickKey(false);
      setAiNotice(`เชื่อมต่อ ${res.settings.provider.toUpperCase()} (${res.settings.model}) เรียบร้อย พร้อมเจนข้อสอบสดทันที!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'บันทึก API Key ไม่สำเร็จ');
    } finally {
      setSavingKey(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Existing Exams Table */}
      <section className="card">
        <h2 style={{ fontSize: '1.2rem', marginBottom: '0.85rem' }}>รายการชุดข้อสอบทั้งหมด ({exams.length})</h2>
        <div className="table-wrapper" tabIndex={0} role="region" aria-label="ตารางรายการชุดข้อสอบ">
          <table className="data-table">
            <thead>
              <tr>
                <th>รหัสสอบ</th>
                <th>วิชา / ชื่อชุดข้อสอบ</th>
                <th>ห้องเรียนที่สอบได้</th>
                <th>ข้อ / เวลา</th>
                <th>ผู้ทำ</th>
                <th>การตั้งค่าสิทธิ์</th>
                <th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {exams.map((ex) => (
                <tr key={ex.id}>
                  <td>
                    <span className="badge badge-blue" style={{ fontFamily: 'monospace', fontSize: '0.9rem' }}>
                      {ex.exam_code}
                    </span>
                  </td>
                  <td>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      {ex.subject_code} {ex.subject_name}
                    </div>
                    <strong>{ex.title}</strong>
                  </td>
                  <td>{ex.classroom_names?.join(', ') || '-'}</td>
                  <td>
                    {ex.question_count ?? 0} ข้อ / {ex.duration_minutes} นาที
                  </td>
                  <td>{ex.attempt_count ?? 0} คน</td>
                  <td>
                    <div className="row-wrap">
                      <button
                        type="button"
                        className={`btn-sm ${ex.is_active ? 'btn-success' : 'btn-secondary'}`}
                        onClick={() => void handleToggleExam(ex, 'is_active')}
                      >
                        {ex.is_active ? 'เปิดสอบอยู่' : 'ปิดรับสอบ'}
                      </button>
                      <button
                        type="button"
                        className={`btn-sm ${ex.show_answers_to_student ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => void handleToggleExam(ex, 'show_answers_to_student')}
                      >
                        {ex.show_answers_to_student ? 'นักเรียนเห็นเฉลย' : 'ซ่อนเฉลยนักเรียน'}
                      </button>
                    </div>
                  </td>
                  <td>
                    <div className="row-wrap">
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        onClick={() => void handleOpenQrModal({ exam_code: ex.exam_code, title: ex.title })}
                      >
                        <QrCode size={15} aria-hidden="true" />
                        <span>QR เข้าสอบ</span>
                      </button>
                      <button type="button" className="btn-secondary btn-sm" onClick={() => void handleViewKey(ex.id)}>
                        <Eye size={15} aria-hidden="true" />
                        <span>ดูเฉลย</span>
                      </button>
                      <a
                        className="btn-secondary btn-sm"
                        style={{
                          textDecoration: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          padding: '0.35rem 0.75rem',
                          borderRadius: '8px',
                          border: '1px solid var(--border)',
                        }}
                        href={`/api/teacher/exams/${ex.id}/export`}
                      >
                        <Download size={15} aria-hidden="true" />
                        <span>CSV</span>
                      </a>
                      <button
                        type="button"
                        className="btn-danger btn-sm"
                        onClick={() => void handleDeleteExam(ex.id)}
                        aria-label={`ลบชุดสอบ ${ex.title}`}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* AI Exam Generator & Vocational Syllabus Builder */}
      <section className="card">
        <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '0.85rem' }}>
          <div className="row-wrap" style={{ color: 'var(--primary)' }}>
            <Sparkles size={22} aria-hidden="true" />
            <h2 style={{ fontSize: '1.25rem', margin: 0 }}>สร้างชุดข้อสอบอาชีวศึกษา + AI เจนข้อสอบแยกความยาก</h2>
          </div>

          <div className="row-wrap">
            <input
              ref={fileInputRef}
              id="syllabus-file-upload"
              type="file"
              accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              onChange={(e) => void handleSyllabusUpload(e)}
              className="visually-hidden"
            />
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={parsingSyllabus}
              onClick={() => fileInputRef.current?.click()}
            >
              <FileUp size={15} aria-hidden="true" />
              <span>{parsingSyllabus ? 'กำลังอ่านไฟล์...' : 'แนบไฟล์หลักสูตร (.pdf / .docx / .txt)'}</span>
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => pasteDialogRef.current?.showModal()}
            >
              <ClipboardPaste size={15} aria-hidden="true" />
              <span>วางข้อความหลักสูตร</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
            <span>{error}</span>
          </div>
        )}
        {successMsg && (
          <div className="alert alert-success" role="status" style={{ marginBottom: '1rem', justifyContent: 'space-between' }}>
            <div className="row-wrap">
              <CheckCircle2 size={18} aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
            {lastCreatedExam && (
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => void handleOpenQrModal(lastCreatedExam)}
              >
                <QrCode size={15} aria-hidden="true" />
                <span>เปิด QR Code ให้เด็กสแกน</span>
              </button>
            )}
          </div>
        )}

        {/* Quick AI Status & API Key Setup Bar */}
        <div
          className={`alert ${aiStatus === null || (aiStatus.has_api_key && aiStatus.provider !== 'demo') ? 'alert-info' : 'alert-warning'}`}
          style={{ marginBottom: '1rem', flexDirection: 'column', gap: '0.65rem' }}
        >
          <div className="row-wrap" style={{ justifyContent: 'space-between', width: '100%' }}>
            <div>
              <strong>
                {aiStatus === null
                  ? 'กำลังตรวจสอบสถานะ AI...'
                  : aiStatus.has_api_key && aiStatus.provider !== 'demo'
                    ? `AI พร้อมใช้งาน: ${aiStatus.provider.toUpperCase()} (${aiStatus.model})`
                    : 'โหมดคลังข้อสอบออฟไลน์ (ดึงโจทย์ตรงตามคำสำคัญในคำอธิบายรายวิชา เช่น SQL/Data Quality/Security)'}
              </strong>
              {aiStatus !== null && (!aiStatus.has_api_key || aiStatus.provider === 'demo') && (
                <div style={{ fontSize: '0.84rem' }}>
                  หากต้องการให้ AI แต่งโจทย์ใหม่ไม่ซ้ำแบบเฉพาะเจาะจงทุกวิชา สามารถใส่ Gemini หรือ OpenAI API Key ได้เลย
                </div>
              )}
            </div>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setShowQuickKey((v) => !v)}
            >
              <KeyRound size={15} aria-hidden="true" />
              <span>{showQuickKey ? 'ซ่อนตั้งค่า Key' : 'ใส่ API Key ด่วน'}</span>
            </button>
          </div>

          {showQuickKey && (
            <div className="row-wrap" style={{ width: '100%', paddingTop: '0.35rem', borderTop: '1px solid rgba(0,0,0,0.08)' }}>
              <select
                aria-label="ผู้ให้บริการ AI"
                value={quickProvider}
                onChange={(e) => {
                  const val = e.target.value as AIProvider;
                  setQuickProvider(val);
                  setQuickModel(val === 'openai' ? 'gpt-4o-mini' : 'gemini-3.5-flash-lite');
                }}
                style={{ width: 'auto', minBlockSize: '38px' }}
              >
                <option value="gemini">Google Gemini</option>
                <option value="openai">OpenAI / Compatible</option>
              </select>
              <input
                aria-label="ชื่อโมเดล AI"
                type="text"
                value={quickModel}
                onChange={(e) => setQuickModel(e.target.value)}
                placeholder="gemini-3.5-flash-lite"
                style={{ width: '180px', minBlockSize: '38px' }}
              />
              <input
                aria-label="API Key"
                type="password"
                value={quickApiKey}
                onChange={(e) => setQuickApiKey(e.target.value)}
                placeholder="วาง Gemini หรือ OpenAI API Key..."
                style={{ flex: '1 1 220px', minBlockSize: '38px' }}
              />
              <button type="button" className="btn-primary btn-sm" disabled={savingKey} onClick={() => void handleSaveQuickKey()}>
                {savingKey ? 'กำลังบันทึก...' : 'บันทึก Key'}
              </button>
            </div>
          )}
        </div>
        {syllabusStatus && (
          <div className="alert alert-success" style={{ marginBottom: '1rem', justifyContent: 'space-between' }}>
            <div className="row-wrap">
              <CheckCircle2 size={18} aria-hidden="true" />
              <span>{syllabusStatus}</span>
            </div>
            {detectedCode && detectedName && (
              <button type="button" className="btn-primary btn-sm" onClick={() => void handleCreateSubjectFromDetected()}>
                <BookPlus size={15} aria-hidden="true" />
                <span>ใช้/เพิ่มวิชา {detectedCode} {detectedName}</span>
              </button>
            )}
          </div>
        )}

        <form onSubmit={handleSaveExam}>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="new-exam-subject">รายวิชา *</label>
              <select
                id="new-exam-subject"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                required
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="new-exam-code">รหัสเข้าสอบ (เว้นว่างให้ระบบสุ่มอัตโนมัติ)</label>
              <input
                id="new-exam-code"
                type="text"
                value={examCode}
                onChange={(e) => setExamCode(e.target.value.toUpperCase())}
                placeholder="เช่น BIGDATA01"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="new-exam-title">หัวเรื่อง / ชื่อชุดข้อสอบ *</label>
            <input
              id="new-exam-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="เช่น แบบทดสอบก่อนเรียน: การจัดการข้อมูลขนาดใหญ่เบื้องต้น"
              required
            />
          </div>

          {/* Structured Vocational Syllabus Inputs */}
          <fieldset
            style={{
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              padding: '1rem',
              marginBottom: '1rem',
              background: 'var(--surface-muted)',
            }}
          >
            <legend style={{ fontWeight: 700, paddingInline: '0.5rem' }}>
              ข้อมูลหลักสูตรรายวิชาอาชีวะ (ดึงอัตโนมัติจากไฟล์ หรือกรอกเอง)
            </legend>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="voc-outcomes">ผลลัพธ์การเรียนรู้ระดับรายวิชา</label>
                <textarea
                  id="voc-outcomes"
                  rows={2}
                  value={learningOutcomes}
                  onChange={(e) => setLearningOutcomes(e.target.value)}
                  placeholder="เช่น ตรวจสอบคุณภาพและออกแบบความปลอดภัยในการใช้ข้อมูล..."
                />
              </div>
              <div className="field">
                <label htmlFor="voc-objectives">จุดประสงค์รายวิชา</label>
                <textarea
                  id="voc-objectives"
                  rows={2}
                  value={objectives}
                  onChange={(e) => setObjectives(e.target.value)}
                  placeholder="1. เข้าใจหลักการ...&#10;2. มีทักษะในการ..."
                />
              </div>
            </div>
            <div className="grid-2">
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="voc-competencies">สมรรถนะรายวิชา</label>
                <textarea
                  id="voc-competencies"
                  rows={2}
                  value={competencies}
                  onChange={(e) => setCompetencies(e.target.value)}
                  placeholder="1. ประมวลความรู้เกี่ยวกับ...&#10;2. ประยุกต์ใช้เครื่องมือ..."
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="voc-desc">คำอธิบายรายวิชา</label>
                <textarea
                  id="voc-desc"
                  rows={2}
                  value={courseDescription}
                  onChange={(e) => setCourseDescription(e.target.value)}
                  placeholder="ศึกษาและปฏิบัติเกี่ยวกับ..."
                />
              </div>
            </div>
          </fieldset>

          {/* Difficulty Breakdown Inputs */}
          <fieldset
            style={{
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              padding: '1rem',
              marginBottom: '1rem',
            }}
          >
            <legend style={{ fontWeight: 700, paddingInline: '0.5rem' }}>
              กำหนดจำนวนข้อสอบแยกตามระดับ (รวมทั้งหมด {totalRequestedCount} ข้อ)
            </legend>
            <div className="grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
              <div className="field" style={{ marginBottom: '0.5rem' }}>
                <label htmlFor="cnt-easy">ง่าย (ข้อ)</label>
                <input
                  id="cnt-easy"
                  type="number"
                  min={0}
                  max={50}
                  value={easyCount}
                  onChange={(e) => setEasyCount(Number(e.target.value))}
                />
              </div>
              <div className="field" style={{ marginBottom: '0.5rem' }}>
                <label htmlFor="cnt-medium">ปานกลาง (ข้อ)</label>
                <input
                  id="cnt-medium"
                  type="number"
                  min={0}
                  max={50}
                  value={mediumCount}
                  onChange={(e) => setMediumCount(Number(e.target.value))}
                />
              </div>
              <div className="field" style={{ marginBottom: '0.5rem' }}>
                <label htmlFor="cnt-hard">ยาก (ข้อ)</label>
                <input
                  id="cnt-hard"
                  type="number"
                  min={0}
                  max={50}
                  value={hardCount}
                  onChange={(e) => setHardCount(Number(e.target.value))}
                />
              </div>
              <div className="field" style={{ marginBottom: '0.5rem' }}>
                <label htmlFor="cnt-applied">ประยุกต์ปฏิบัติงาน (ข้อ)</label>
                <input
                  id="cnt-applied"
                  type="number"
                  min={0}
                  max={50}
                  value={appliedCount}
                  onChange={(e) => setAppliedCount(Number(e.target.value))}
                />
              </div>
            </div>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', marginTop: '0.35rem' }}>
              <input
                type="checkbox"
                checked={appliedMode}
                onChange={(e) => setAppliedMode(e.target.checked)}
                style={{ width: '18px', height: '18px', minHeight: 'auto' }}
              />
              <span>เน้นโจทย์สถานการณ์งานอาชีวะ (Case Study / หน้างานจริง) กับทุกข้อที่สร้าง</span>
            </label>
          </fieldset>

          <div className="grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
            <div className="field">
              <label htmlFor="new-exam-duration">เวลาทำข้อสอบ (นาที)</label>
              <input
                id="new-exam-duration"
                type="number"
                min={1}
                max={300}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="new-exam-maxv">ล็อกเมื่อโกงครบ (ครั้ง)</label>
              <input
                id="new-exam-maxv"
                type="number"
                min={1}
                max={20}
                value={maxViolations}
                onChange={(e) => setMaxViolations(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="ai-extra">คำแนะนำเพิ่มเติมสำหรับ AI (ไม่บังคับ)</label>
              <input
                id="ai-extra"
                type="text"
                value={extraPrompt}
                onChange={(e) => setExtraPrompt(e.target.value)}
                placeholder="เช่น ออกแนวคำสั่ง SQL หรือ Case ธุรกิจจริง"
              />
            </div>
          </div>

          <div className="row-wrap" style={{ marginBottom: '1.25rem' }}>
            <button type="button" className="btn-primary" onClick={() => void handleAIGenerate()} disabled={generating}>
              <Sparkles size={18} aria-hidden="true" />
              <span>{generating ? 'AI กำลังออกข้อสอบ...' : `ใช้ AI เจนข้อสอบ (${totalRequestedCount} ข้อ)`}</span>
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setQuestions((prev) => [...prev, EMPTY_QUESTION(prev.length + 1)])}
            >
              <Plus size={18} aria-hidden="true" />
              <span>เพิ่มข้อสอบเอง</span>
            </button>
          </div>

          {aiNotice && (
            <div className="alert alert-info" style={{ marginBottom: '1rem' }}>
              <span>{aiNotice}</span>
            </div>
          )}

          {/* Classroom Selection & Toggles */}
          <fieldset style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '1rem', marginBottom: '1rem' }}>
            <legend style={{ fontWeight: 700, paddingInline: '0.5rem' }}>ห้องเรียนที่เปิดให้เข้าสอบ</legend>
            <div className="row-wrap">
              {classrooms.map((c) => (
                <label
                  key={c.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    padding: '0.35rem 0.7rem',
                    border: '1px solid var(--border)',
                    borderRadius: '8px',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={selectedRooms.includes(c.id)}
                    onChange={() => toggleRoom(c.id)}
                    style={{ width: '18px', height: '18px', minHeight: 'auto' }}
                  />
                  <span>{c.name}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="row-wrap" style={{ marginBottom: '1.25rem', gap: '1.25rem' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={shuffleQuestions}
                onChange={(e) => setShuffleQuestions(e.target.checked)}
                style={{ width: '18px', height: '18px', minHeight: 'auto' }}
              />
              <span>สลับลำดับข้อ</span>
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={shuffleChoices}
                onChange={(e) => setShuffleChoices(e.target.checked)}
                style={{ width: '18px', height: '18px', minHeight: 'auto' }}
              />
              <span>สลับตัวเลือก 4 ข้อ</span>
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={showScore}
                onChange={(e) => setShowScore(e.target.checked)}
                style={{ width: '18px', height: '18px', minHeight: 'auto' }}
              />
              <span>ให้นักเรียนเห็นคะแนนหลังส่ง</span>
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={showAnswers}
                onChange={(e) => setShowAnswers(e.target.checked)}
                style={{ width: '18px', height: '18px', minHeight: 'auto' }}
              />
              <span>ให้นักเรียนดูเฉลยหลังส่ง</span>
            </label>
          </div>

          {/* Question List Editor */}
          {questions.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.25rem' }}>
              <h3 style={{ margin: 0 }}>รายการคำถาม ({questions.length} ข้อ)</h3>
              {questions.map((q, idx) => (
                <article
                  key={idx}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '1rem',
                    background: 'var(--surface-muted)',
                  }}
                >
                  <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '0.6rem' }}>
                    <div className="row-wrap">
                      <strong>ข้อที่ {idx + 1}</strong>
                      {isChoicesUnbalanced(q) ? (
                        <span className="badge badge-amber">
                          <Scale size={13} aria-hidden="true" />
                          ความยาวตัวเลือกต่างกันมาก (แนะนำปรับให้พอๆ กัน)
                        </span>
                      ) : (
                        <span className="badge badge-green">
                          <Scale size={13} aria-hidden="true" />
                          ตัวเลือกสมดุล
                        </span>
                      )}
                    </div>
                    <div className="row-wrap">
                      <select
                        aria-label={`ความยากข้อ ${idx + 1}`}
                        value={q.difficulty}
                        onChange={(e) => updateQuestion(idx, { difficulty: e.target.value as QuestionDifficulty })}
                        style={{ width: 'auto', minBlockSize: '36px', padding: '0.25rem 0.6rem' }}
                      >
                        <option value="easy">ง่าย</option>
                        <option value="medium">ปานกลาง</option>
                        <option value="hard">ยาก</option>
                        <option value="applied">ประยุกต์</option>
                      </select>
                      <button
                        type="button"
                        className="btn-danger btn-sm"
                        onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label={`ลบข้อที่ ${idx + 1}`}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor={`q-text-${idx}`}>โจทย์คำถาม</label>
                    <textarea
                      id={`q-text-${idx}`}
                      rows={2}
                      value={q.question_text}
                      onChange={(e) => updateQuestion(idx, { question_text: e.target.value })}
                      required
                    />
                  </div>

                  <div className="grid-2">
                    {(['A', 'B', 'C', 'D'] as ChoiceKey[]).map((key) => {
                      const fieldKey = `choice_${key.toLowerCase()}` as 'choice_a' | 'choice_b' | 'choice_c' | 'choice_d';
                      return (
                        <div className="field" key={key} style={{ marginBottom: '0.5rem' }}>
                          <label htmlFor={`q-${idx}-${key}`}>ตัวเลือก {key}</label>
                          <input
                            id={`q-${idx}-${key}`}
                            type="text"
                            value={q[fieldKey]}
                            onChange={(e) => updateQuestion(idx, { [fieldKey]: e.target.value })}
                            required
                          />
                        </div>
                      );
                    })}
                  </div>

                  <div className="grid-2">
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label htmlFor={`q-correct-${idx}`}>เฉลยที่ถูกต้อง</label>
                      <select
                        id={`q-correct-${idx}`}
                        value={q.correct_choice}
                        onChange={(e) => updateQuestion(idx, { correct_choice: e.target.value as ChoiceKey })}
                      >
                        <option value="A">ตัวเลือก A</option>
                        <option value="B">ตัวเลือก B</option>
                        <option value="C">ตัวเลือก C</option>
                        <option value="D">ตัวเลือก D</option>
                      </select>
                    </div>
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label htmlFor={`q-exp-${idx}`}>คำอธิบายเฉลย</label>
                      <input
                        id={`q-exp-${idx}`}
                        type="text"
                        value={q.explanation}
                        onChange={(e) => updateQuestion(idx, { explanation: e.target.value })}
                      />
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          <button type="submit" className="btn-success" disabled={saving || questions.length === 0}>
            <Save size={18} aria-hidden="true" />
            <span>{saving ? 'กำลังบันทึกชุดข้อสอบ...' : 'บันทึกและเปิดใช้งานชุดข้อสอบ'}</span>
          </button>
        </form>
      </section>

      {/* Paste Syllabus Modal */}
      <dialog ref={pasteDialogRef} aria-labelledby="paste-syllabus-title" style={{ maxInlineSize: 'min(94vw, 680px)' }}>
        <h1 id="paste-syllabus-title" style={{ fontSize: '1.25rem' }}>
          วางข้อความหลักสูตรรายวิชา (ปวช./ปวส.)
        </h1>
        <p style={{ color: 'var(--text-muted)', marginTop: 0, fontSize: '0.9rem' }}>
          วางเนื้อหาจาก มคอ./หลักสูตรรายวิชา ที่มีหัวข้อ รหัสวิชา ชื่อวิชา ผลลัพธ์การเรียนรู้ จุดประสงค์ สมรรถนะ หรือคำอธิบายรายวิชา
        </p>
        <div className="field">
          <label htmlFor="paste-syllabus-textarea">ข้อความหลักสูตร</label>
          <textarea
            id="paste-syllabus-textarea"
            rows={8}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="วางข้อความหลักสูตรรายวิชาที่นี่..."
          />
        </div>
        <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
          <form method="dialog">
            <button type="submit" className="btn-secondary btn-sm">
              ปิด
            </button>
          </form>
          <button type="button" className="btn-primary btn-sm" disabled={parsingSyllabus} onClick={() => void handleParsePastedText()}>
            {parsingSyllabus ? 'กำลังแยกข้อมูล...' : 'แยกหัวข้ออัตโนมัติ'}
          </button>
        </div>
      </dialog>

      {/* Answer Key Modal for Teacher */}
      <dialog ref={keyDialogRef} aria-labelledby="key-dialog-title" style={{ maxInlineSize: 'min(94vw, 760px)' }}>
        <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '1rem' }}>
          <h1 id="key-dialog-title" style={{ fontSize: '1.3rem', margin: 0 }}>
            เฉลยข้อสอบ: {keyExam?.exam.title}
          </h1>
          <form method="dialog">
            <button type="submit" className="btn-secondary btn-sm">
              ปิด
            </button>
          </form>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', maxBlockSize: '65dvh', overflow: 'auto' }}>
          {keyExam?.questions.map((q, idx) => (
            <div key={q.id ?? idx} style={{ border: '1px solid var(--border)', borderRadius: '10px', padding: '0.85rem' }}>
              <div style={{ fontWeight: 700, marginBottom: '0.35rem' }}>
                ข้อที่ {idx + 1}: {q.question_text}
              </div>
              <ul style={{ margin: '0.3rem 0', paddingLeft: '1.25rem' }}>
                {(['A', 'B', 'C', 'D'] as ChoiceKey[]).map((key) => {
                  const text = q[`choice_${key.toLowerCase()}` as 'choice_a' | 'choice_b' | 'choice_c' | 'choice_d'];
                  const isCorrect = q.correct_choice === key;
                  return (
                    <li
                      key={key}
                      style={{ fontWeight: isCorrect ? 700 : 400, color: isCorrect ? 'var(--success)' : undefined }}
                    >
                      {key}. {text} {isCorrect ? '✓ (เฉลย)' : ''}
                    </li>
                  );
                })}
              </ul>
              {q.explanation && (
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>คำอธิบาย: {q.explanation}</div>
              )}
            </div>
          ))}
        </div>
      </dialog>

      {/* QR Code Modal for Student Scan */}
      <dialog
        ref={qrDialogRef}
        className="qr-print-dialog"
        aria-labelledby="qr-dialog-title"
        style={{ maxInlineSize: 'min(94vw, 540px)' }}
      >
        {qrTarget && (
          <>
            <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '0.75rem' }}>
              <div>
                <h1 id="qr-dialog-title" style={{ fontSize: '1.3rem', margin: 0 }}>
                  สแกน QR Code เข้าห้องสอบ
                </h1>
                <div style={{ fontSize: '0.92rem', color: 'var(--text-muted)' }}>{qrTarget.title}</div>
              </div>
              <form method="dialog" className="no-print">
                <button type="submit" className="btn-secondary btn-sm">
                  ปิด
                </button>
              </form>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.85rem' }}>
              <div
                style={{
                  background: '#142c4c',
                  color: '#ffffff',
                  padding: '0.4rem 1.25rem',
                  borderRadius: '999px',
                  fontWeight: 800,
                  fontSize: '1.1rem',
                  letterSpacing: '0.08em',
                }}
              >
                รหัสสอบ: {qrTarget.exam_code}
              </div>

              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt={`QR Code สำหรับเข้าสอบรหัส ${qrTarget.exam_code}`}
                  width={270}
                  height={270}
                  style={{ border: '2px solid var(--primary)', borderRadius: '12px', padding: '0.5rem', background: '#fff' }}
                />
              )}

              {networkOrigins.length > 0 && (
                <div className="field no-print" style={{ width: '100%', marginBottom: 0 }}>
                  <label htmlFor="qr-base-url">URL สำหรับสแกน (เลือก IP Wi-Fi ของเครื่องครูในห้องเรียน)</label>
                  <div className="row-wrap" style={{ marginBottom: '0.4rem' }}>
                    {networkOrigins.map((origin) => (
                      <button
                        key={origin}
                        type="button"
                        className={`btn-sm ${qrBaseUrl === origin ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => setQrBaseUrl(origin)}
                      >
                        {origin}
                      </button>
                    ))}
                  </div>
                  <input
                    id="qr-base-url"
                    type="url"
                    value={qrBaseUrl}
                    onChange={(e) => setQrBaseUrl(e.target.value)}
                  />
                </div>
              )}

              <div
                style={{
                  width: '100%',
                  background: 'var(--surface-muted)',
                  padding: '0.6rem 0.75rem',
                  borderRadius: '8px',
                  fontSize: '0.88rem',
                  fontWeight: 600,
                  textAlign: 'center',
                  wordBreak: 'break-all',
                  border: '1px solid var(--border)',
                }}
              >
                {`${qrBaseUrl.replace(/\/+$/, '')}/?code=${encodeURIComponent(qrTarget.exam_code)}`}
              </div>

              <div className="row-wrap no-print" style={{ width: '100%', justifyContent: 'center' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    const url = `${qrBaseUrl.replace(/\/+$/, '')}/?code=${encodeURIComponent(qrTarget.exam_code)}`;
                    void navigator.clipboard?.writeText(url).then(() => setCopiedLink(true));
                  }}
                >
                  <Copy size={16} aria-hidden="true" />
                  <span>{copiedLink ? 'คัดลอกลิงก์แล้ว!' : 'คัดลอกลิงก์'}</span>
                </button>
                <button type="button" className="btn-secondary" onClick={() => window.print()}>
                  <Printer size={16} aria-hidden="true" />
                  <span>พิมพ์การ์ด QR</span>
                </button>
                {qrDataUrl && (
                  <a
                    href={qrDataUrl}
                    download={`qr-${qrTarget.exam_code}.png`}
                    className="btn-primary"
                    style={{
                      textDecoration: 'none',
                      minBlockSize: 'var(--target-size)',
                      padding: '0.55rem 1rem',
                      borderRadius: 'var(--radius-sm)',
                      fontWeight: 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                    }}
                  >
                    <Download size={16} aria-hidden="true" />
                    <span>ดาวน์โหลด (.png)</span>
                  </a>
                )}
              </div>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
