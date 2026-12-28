import { useEffect, useState } from 'react';
import { apiFetch } from './lib/api.ts';
import { HomePage } from './pages/HomePage.tsx';
import { ExamRoomPage } from './pages/ExamRoomPage.tsx';
import { TeacherLoginPage } from './pages/TeacherLoginPage.tsx';
import { TeacherDashboardPage } from './pages/TeacherDashboardPage.tsx';
import type { StartExamResponse, TeacherUser } from '../../shared/types.ts';

type ViewMode = 'student-home' | 'student-exam' | 'teacher';

export function App() {
  const [view, setView] = useState<ViewMode>(() =>
    window.location.pathname.startsWith('/teacher') ? 'teacher' : 'student-home'
  );
  const [examSession, setExamSession] = useState<StartExamResponse | null>(null);
  const [teacher, setTeacher] = useState<TeacherUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(false);

  useEffect(() => {
    if (view !== 'teacher' || teacher) return;
    setCheckingAuth(true);
    apiFetch<{ teacher: TeacherUser }>('/api/teacher/me')
      .then((res) => setTeacher(res.teacher))
      .catch(() => setTeacher(null))
      .finally(() => setCheckingAuth(false));
  }, [view, teacher]);

  if (view === 'student-exam' && examSession) {
    return (
      <ExamRoomPage
        initialSession={examSession}
        onExit={() => {
          setExamSession(null);
          setView('student-home');
        }}
      />
    );
  }

  if (view === 'teacher') {
    if (checkingAuth) {
      return <main className="container">กำลังตรวจสอบสิทธิ์ครูผู้สอน...</main>;
    }
    if (!teacher) {
      return (
        <TeacherLoginPage
          onSuccess={(user) => setTeacher(user)}
          onBack={() => setView('student-home')}
        />
      );
    }
    return (
      <TeacherDashboardPage
        teacher={teacher}
        onLogout={() => setTeacher(null)}
        onGoStudent={() => setView('student-home')}
      />
    );
  }

  return (
    <HomePage
      onStartExam={(session) => {
        setExamSession(session);
        setView('student-exam');
      }}
      onGoTeacher={() => setView('teacher')}
    />
  );
}

export default App;
