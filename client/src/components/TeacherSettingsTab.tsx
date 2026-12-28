import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Trash2, Bot, KeyRound, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { AIProvider, AISettingsPublic, Classroom, Subject } from '../../../shared/types.ts';

interface TeacherSettingsTabProps {
  subjects: Subject[];
  classrooms: Classroom[];
  onRefresh: () => Promise<void>;
}

export function TeacherSettingsTab({ subjects, classrooms, onRefresh }: TeacherSettingsTabProps) {
  const [subCode, setSubCode] = useState('');
  const [subName, setSubName] = useState('');
  const [subDesc, setSubDesc] = useState('');

  const [roomName, setRoomName] = useState('');
  const [roomGrade, setRoomGrade] = useState('');

  const [aiSettings, setAiSettings] = useState<AISettingsPublic | null>(null);
  const [provider, setProvider] = useState<AIProvider>('demo');
  const [model, setModel] = useState('gemini-3.5-flash-lite');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void apiFetch<{ settings: AISettingsPublic }>('/api/teacher/ai-settings').then((res) => {
      setAiSettings(res.settings);
      setProvider(res.settings.provider);
      setModel(res.settings.model);
      setBaseUrl(res.settings.base_url);
    });
  }, []);

  async function handleAddSubject(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    try {
      await apiFetch('/api/teacher/subjects', {
        method: 'POST',
        body: JSON.stringify({ code: subCode, name: subName, description: subDesc }),
      });
      setSubCode('');
      setSubName('');
      setSubDesc('');
      setMsg('เพิ่มรายวิชาสำเร็จ');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เพิ่มรายวิชาไม่สำเร็จ');
    }
  }

  async function handleAddRoom(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    try {
      await apiFetch('/api/teacher/classrooms', {
        method: 'POST',
        body: JSON.stringify({ name: roomName, grade_level: roomGrade }),
      });
      setRoomName('');
      setRoomGrade('');
      setMsg('เพิ่มห้องเรียนสำเร็จ');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เพิ่มห้องเรียนไม่สำเร็จ');
    }
  }

  async function handleSaveAI(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    try {
      const res = await apiFetch<{ settings: AISettingsPublic }>('/api/teacher/ai-settings', {
        method: 'PUT',
        body: JSON.stringify({
          provider,
          model,
          base_url: baseUrl,
          api_key: apiKey || undefined,
        }),
      });
      setAiSettings(res.settings);
      setApiKey('');
      setMsg('บันทึกการตั้งค่า AI สำเร็จ');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'บันทึกการตั้งค่า AI ไม่สำเร็จ');
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    try {
      await apiFetch('/api/teacher/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setMsg('เปลี่ยนรหัสผ่านครูสำเร็จ');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เปลี่ยนรหัสผ่านไม่สำเร็จ');
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
        </div>
      )}
      {msg && (
        <div className="alert alert-success" role="status">
          <CheckCircle2 size={18} aria-hidden="true" />
          <span>{msg}</span>
        </div>
      )}

      <div className="grid-2">
        {/* Subjects Management */}
        <section className="card">
          <h2 style={{ fontSize: '1.15rem', marginBottom: '0.75rem' }}>จัดการรายวิชา</h2>
          <form onSubmit={handleAddSubject} style={{ marginBottom: '1rem' }}>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="sub-code">รหัสวิชา</label>
                <input id="sub-code" value={subCode} onChange={(e) => setSubCode(e.target.value)} placeholder="เช่น ท21101" required />
              </div>
              <div className="field">
                <label htmlFor="sub-name">ชื่อวิชา</label>
                <input id="sub-name" value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="เช่น ภาษาไทย" required />
              </div>
            </div>
            <div className="field">
              <label htmlFor="sub-desc">คำอธิบาย</label>
              <input id="sub-desc" value={subDesc} onChange={(e) => setSubDesc(e.target.value)} placeholder="รายละเอียดรายวิชา" />
            </div>
            <button type="submit" className="btn-primary btn-sm">
              <Plus size={16} aria-hidden="true" />
              <span>เพิ่มรายวิชา</span>
            </button>
          </form>

          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {subjects.map((s) => (
              <li key={s.id} className="row-wrap" style={{ justifyContent: 'space-between', padding: '0.5rem 0.75rem', border: '1px solid var(--border)', borderRadius: '8px' }}>
                <span>
                  <strong>{s.code}</strong> {s.name}
                </span>
                <button
                  type="button"
                  className="btn-danger btn-sm"
                  aria-label={`ลบวิชา ${s.name}`}
                  onClick={() => void apiFetch(`/api/teacher/subjects/${s.id}`, { method: 'DELETE' }).then(onRefresh)}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        {/* Classrooms Management */}
        <section className="card">
          <h2 style={{ fontSize: '1.15rem', marginBottom: '0.75rem' }}>จัดการห้องเรียน</h2>
          <form onSubmit={handleAddRoom} style={{ marginBottom: '1rem' }}>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="room-name">ชื่อห้องเรียน</label>
                <input id="room-name" value={roomName} onChange={(e) => setRoomName(e.target.value)} placeholder="เช่น ม.3/1" required />
              </div>
              <div className="field">
                <label htmlFor="room-grade">ระดับชั้น</label>
                <input id="room-grade" value={roomGrade} onChange={(e) => setRoomGrade(e.target.value)} placeholder="เช่น ม.3" />
              </div>
            </div>
            <button type="submit" className="btn-primary btn-sm">
              <Plus size={16} aria-hidden="true" />
              <span>เพิ่มห้องเรียน</span>
            </button>
          </form>

          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {classrooms.map((c) => (
              <li key={c.id} className="row-wrap" style={{ justifyContent: 'space-between', padding: '0.5rem 0.75rem', border: '1px solid var(--border)', borderRadius: '8px' }}>
                <span>
                  <strong>{c.name}</strong> {c.grade_level && `(${c.grade_level})`}
                </span>
                <button
                  type="button"
                  className="btn-danger btn-sm"
                  aria-label={`ลบห้อง ${c.name}`}
                  onClick={() =>
                    void apiFetch(`/api/teacher/classrooms/${c.id}`, { method: 'DELETE' })
                      .then(onRefresh)
                      .catch((e) => setError(e instanceof Error ? e.message : 'ลบไม่สำเร็จ'))
                  }
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid-2">
        {/* AI Provider Configuration */}
        <section className="card">
          <div className="row-wrap" style={{ marginBottom: '0.75rem', color: 'var(--primary)' }}>
            <Bot size={20} aria-hidden="true" />
            <h2 style={{ fontSize: '1.15rem', margin: 0 }}>ตั้งค่าผู้ให้บริการ AI เจนข้อสอบ</h2>
          </div>
          <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', marginTop: 0 }}>
            สถานะคีย์:{' '}
            {aiSettings === null
              ? 'กำลังตรวจสอบสถานะ API Key...'
              : aiSettings.has_api_key
                ? `ตั้งค่า API Key แล้ว (${aiSettings.provider.toUpperCase()} — ${aiSettings.model})`
                : 'ยังไม่ได้ใส่ API Key (ใช้งานโหมด Demo Template)'}
          </p>

          <form onSubmit={handleSaveAI}>
            <div className="field">
              <label htmlFor="ai-provider">ผู้ให้บริการ AI</label>
              <select
                id="ai-provider"
                value={provider}
                onChange={(e) => {
                  const val = e.target.value as AIProvider;
                  setProvider(val);
                  if (val === 'gemini') setModel('gemini-3.5-flash-lite');
                  if (val === 'openai') {
                    setModel('gpt-4o-mini');
                    if (!baseUrl) setBaseUrl('https://api.openai.com/v1');
                  }
                }}
              >
                <option value="demo">โหมด Demo Template (ไม่ต้องใช้ Key)</option>
                <option value="gemini">Google Gemini API</option>
                <option value="openai">OpenAI / OpenAI-Compatible API</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="ai-model">ชื่อโมเดล (Model)</label>
              <input id="ai-model" value={model} onChange={(e) => setModel(e.target.value)} placeholder="gemini-3.5-flash-lite" />
            </div>
            {provider === 'openai' && (
              <div className="field">
                <label htmlFor="ai-base-url">Base URL (สำหรับ OpenAI / Local LLM / OpenRouter)</label>
                <input id="ai-base-url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" />
              </div>
            )}
            {provider !== 'demo' && (
              <div className="field">
                <label htmlFor="ai-key">API Key (เว้นว่างหากต้องการใช้ Key เดิม)</label>
                <input
                  id="ai-key"
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="วาง API Key ที่นี่..."
                  autoComplete="off"
                />
              </div>
            )}
            <button type="submit" className="btn-primary btn-sm">
              บันทึกการตั้งค่า AI
            </button>
          </form>
        </section>

        {/* Change Teacher Password */}
        <section className="card">
          <div className="row-wrap" style={{ marginBottom: '0.75rem', color: 'var(--primary)' }}>
            <KeyRound size={20} aria-hidden="true" />
            <h2 style={{ fontSize: '1.15rem', margin: 0 }}>เปลี่ยนรหัสผ่านครู</h2>
          </div>
          <form onSubmit={handleChangePassword}>
            <div className="field">
              <label htmlFor="cur-pass">รหัสผ่านเดิม</label>
              <input
                id="cur-pass"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="new-pass">รหัสผ่านใหม่ (อย่างน้อย 6 ตัวอักษร)</label>
              <input
                id="new-pass"
                type="password"
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
            </div>
            <button type="submit" className="btn-secondary btn-sm">
              อัปเดตรหัสผ่าน
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
