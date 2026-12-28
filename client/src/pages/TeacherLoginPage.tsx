import { useState, type FormEvent } from 'react';
import { ArrowLeft, Eye, EyeOff, GraduationCap, LogIn } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { TeacherUser } from '../../../shared/types.ts';

interface TeacherLoginPageProps {
  onSuccess: (teacher: TeacherUser) => void;
  onBack: () => void;
}

export function TeacherLoginPage({ onSuccess, onBack }: TeacherLoginPageProps) {
  const [username, setUsername] = useState('teacher');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{ teacher: TeacherUser }>('/api/teacher/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      onSuccess(data.teacher);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="container" style={{ maxInlineSize: '460px', paddingBlockStart: '3rem' }}>
      <button type="button" className="btn-secondary btn-sm" onClick={onBack} style={{ marginBottom: '1rem' }}>
        <ArrowLeft size={16} aria-hidden="true" />
        <span>กลับหน้าสอบนักเรียน</span>
      </button>

      <section className="card">
        <div className="row-wrap" style={{ marginBottom: '0.75rem', color: 'var(--primary)' }}>
          <GraduationCap size={26} aria-hidden="true" />
          <h1 style={{ fontSize: '1.45rem', margin: 0 }}>เข้าสู่ระบบสำหรับครูผู้สอน</h1>
        </div>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginTop: 0 }}>
          บัญชีเริ่มต้นสำหรับทดสอบ: ชื่อผู้ใช้ <code>teacher</code> รหัสผ่าน <code>teacher1234</code>
        </p>

        {error && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="teacher-username">ชื่อผู้ใช้</label>
            <input
              id="teacher-username"
              name="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="teacher-password">รหัสผ่าน</label>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                id="teacher-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                className="btn-secondary"
                aria-pressed={showPassword}
                aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
              </button>
            </div>
          </div>

          <button type="submit" className="btn-primary" style={{ width: '100%' }} disabled={loading}>
            <LogIn size={18} aria-hidden="true" />
            <span>{loading ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบครู'}</span>
          </button>
        </form>
      </section>
    </main>
  );
}
