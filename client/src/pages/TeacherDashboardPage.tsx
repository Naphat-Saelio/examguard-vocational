import { useCallback, useEffect, useState } from 'react';
import { BarChart3, ClipboardList, FilePlus2, LogOut, Settings, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { TeacherAnalyticsTab } from '../components/TeacherAnalyticsTab.tsx';
import { TeacherExamBuilderTab } from '../components/TeacherExamBuilderTab.tsx';
import { TeacherAttemptsTab } from '../components/TeacherAttemptsTab.tsx';
import { TeacherSettingsTab } from '../components/TeacherSettingsTab.tsx';
import type { Classroom, Exam, Subject, TeacherUser } from '../../../shared/types.ts';

interface TeacherDashboardPageProps {
  teacher: TeacherUser;
  onLogout: () => void;
  onGoStudent: () => void;
}

type TabKey = 'analytics' | 'exams' | 'attempts' | 'settings';

export function TeacherDashboardPage({ teacher, onLogout, onGoStudent }: TeacherDashboardPageProps) {
  const [tab, setTab] = useState<TabKey>('analytics');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);

  const refreshMetadata = useCallback(async () => {
    const [subRes, roomRes, examRes] = await Promise.all([
      apiFetch<{ subjects: Subject[] }>('/api/teacher/subjects'),
      apiFetch<{ classrooms: Classroom[] }>('/api/teacher/classrooms'),
      apiFetch<{ exams: Exam[] }>('/api/teacher/exams'),
    ]);
    setSubjects(subRes.subjects);
    setClassrooms(roomRes.classrooms);
    setExams(examRes.exams);
  }, []);

  useEffect(() => {
    void refreshMetadata();
  }, [refreshMetadata]);

  async function handleLogout() {
    await apiFetch('/api/teacher/logout', { method: 'POST' });
    onLogout();
  }

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <ShieldCheck size={24} aria-hidden="true" />
            <span>ExamGuard Teacher</span>
          </div>
          <div className="row-wrap">
            <span style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>{teacher.display_name}</span>
            <button type="button" className="btn-secondary btn-sm" onClick={onGoStudent}>
              หน้าสอบนักเรียน
            </button>
            <button type="button" className="btn-secondary btn-sm" onClick={() => void handleLogout()}>
              <LogOut size={15} aria-hidden="true" />
              <span>ออกจากระบบ</span>
            </button>
          </div>
        </div>
      </header>

      <main className="container">
        <nav className="tabs" aria-label="เมนูจัดการของครู">
          <button
            type="button"
            className={`tab-btn ${tab === 'analytics' ? 'active' : ''}`}
            onClick={() => setTab('analytics')}
          >
            <BarChart3 size={17} aria-hidden="true" />
            <span>สถิติ &amp; ค่าเฉลี่ย (วิชา/ห้อง)</span>
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'exams' ? 'active' : ''}`}
            onClick={() => setTab('exams')}
          >
            <FilePlus2 size={17} aria-hidden="true" />
            <span>ชุดข้อสอบ &amp; AI เจนข้อสอบ</span>
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'attempts' ? 'active' : ''}`}
            onClick={() => setTab('attempts')}
          >
            <ClipboardList size={17} aria-hidden="true" />
            <span>Monitor ผู้เข้าทำ &amp; ตรวจรายข้อ</span>
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'settings' ? 'active' : ''}`}
            onClick={() => setTab('settings')}
          >
            <Settings size={17} aria-hidden="true" />
            <span>วิชา / ห้อง / ตั้งค่า AI</span>
          </button>
        </nav>

        {tab === 'analytics' && <TeacherAnalyticsTab subjects={subjects} classrooms={classrooms} exams={exams} />}
        {tab === 'exams' && (
          <TeacherExamBuilderTab subjects={subjects} classrooms={classrooms} exams={exams} onRefresh={refreshMetadata} />
        )}
        {tab === 'attempts' && <TeacherAttemptsTab subjects={subjects} classrooms={classrooms} exams={exams} />}
        {tab === 'settings' && (
          <TeacherSettingsTab subjects={subjects} classrooms={classrooms} onRefresh={refreshMetadata} />
        )}
      </main>
    </div>
  );
}
