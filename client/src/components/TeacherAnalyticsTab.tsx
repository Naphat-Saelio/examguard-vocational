import { useEffect, useState } from 'react';
import { BarChart3, Users, AlertTriangle, Award } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { AnalyticsResponse, Classroom, Exam, Subject } from '../../../shared/types.ts';

interface TeacherAnalyticsTabProps {
  subjects: Subject[];
  classrooms: Classroom[];
  exams: Exam[];
}

export function TeacherAnalyticsTab({ subjects, classrooms, exams }: TeacherAnalyticsTabProps) {
  const [subjectId, setSubjectId] = useState<string>('');
  const [classroomId, setClassroomId] = useState<string>('');
  const [examId, setExamId] = useState<string>('');
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const filteredExams = subjectId ? exams.filter((e) => String(e.subject_id) === subjectId) : exams;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (subjectId) params.set('subjectId', subjectId);
        if (classroomId) params.set('classroomId', classroomId);
        if (examId) params.set('examId', examId);
        const res = await apiFetch<AnalyticsResponse>(`/api/teacher/analytics?${params.toString()}`);
        if (!cancelled) setData(res);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [subjectId, classroomId, examId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <section className="card">
        <h2 style={{ fontSize: '1.2rem', marginBottom: '0.85rem' }}>ตัวกรองข้อมูลตามรายวิชา ห้องเรียน และชุดสอบ</h2>
        <div className="grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="filter-subject">รายวิชา</label>
            <select
              id="filter-subject"
              value={subjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setExamId('');
              }}
            >
              <option value="">ทั้งหมดทุกวิชา</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="filter-room">ห้องเรียน</label>
            <select id="filter-room" value={classroomId} onChange={(e) => setClassroomId(e.target.value)}>
              <option value="">ทั้งหมดทุกห้อง</option>
              {classrooms.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="filter-exam">ชุดข้อสอบ (เลือกเพื่อดูวิเคราะห์รายข้อ)</label>
            <select id="filter-exam" value={examId} onChange={(e) => setExamId(e.target.value)}>
              <option value="">ทั้งหมดทุกชุดข้อสอบ</option>
              {filteredExams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  [{ex.exam_code}] {ex.title}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {loading && !data ? (
        <div className="card">กำลังโหลดสถิติ...</div>
      ) : (
        data && (
          <>
            <section className="stat-grid" aria-label="ภาพรวมสถิติการสอบ">
              <div className="stat-card">
                <div className="row-wrap" style={{ color: 'var(--primary)', fontSize: '0.875rem' }}>
                  <Users size={16} aria-hidden="true" />
                  <span>จำนวนคนทำข้อสอบ</span>
                </div>
                <div className="stat-value">{data.overview.total_participants} คน</div>
                <div style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>
                  ส่งแล้ว {data.overview.completed_count} • กำลังทำ {data.overview.in_progress_count}
                </div>
              </div>

              <div className="stat-card">
                <div className="row-wrap" style={{ color: 'var(--success)', fontSize: '0.875rem' }}>
                  <BarChart3 size={16} aria-hidden="true" />
                  <span>ค่าเฉลี่ยคะแนน (Mean)</span>
                </div>
                <div className="stat-value">{data.overview.average_percentage}%</div>
                <div style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>
                  คะแนนเฉลี่ย {data.overview.average_score} • มัธยฐาน {data.overview.median_percentage}%
                </div>
              </div>

              <div className="stat-card">
                <div className="row-wrap" style={{ color: 'var(--primary)', fontSize: '0.875rem' }}>
                  <Award size={16} aria-hidden="true" />
                  <span>อัตราการผ่านเกณฑ์ (≥50%)</span>
                </div>
                <div className="stat-value">{data.overview.pass_rate}%</div>
                <div style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>
                  ต่ำสุด {data.overview.min_percentage}% • สูงสุด {data.overview.max_percentage}%
                </div>
              </div>

              <div className="stat-card">
                <div className="row-wrap" style={{ color: 'var(--danger)', fontSize: '0.875rem' }}>
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span>การแจ้งเตือนการโกง</span>
                </div>
                <div className="stat-value" style={{ color: data.overview.total_violations > 0 ? 'var(--danger)' : undefined }}>
                  {data.overview.total_violations} ครั้ง
                </div>
                <div style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>
                  ส่งอัตโนมัติ/ล็อก {data.overview.auto_submitted_or_locked_count} คน
                </div>
              </div>
            </section>

            <section className="card">
              <h2 style={{ fontSize: '1.15rem', marginBottom: '0.75rem' }}>สรุปผลแยกตามห้องเรียน</h2>
              {data.by_room.length === 0 ? (
                <p style={{ color: 'var(--text-muted)', margin: 0 }}>ยังไม่มีนักเรียนเข้าทำข้อสอบตามเงื่อนไขที่เลือก</p>
              ) : (
                <>
                  <div className="bar-chart-list" style={{ marginBottom: '1.15rem' }} aria-label="กราฟเปรียบเทียบค่าเฉลี่ยรายห้อง">
                    {data.by_room.map((r) => (
                      <div className="bar-chart-row" key={`bar-${r.classroom_id}`}>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                          {r.classroom_name} ({r.participant_count} คน)
                        </div>
                        <div className="bar-track" role="img" aria-label={`ห้อง ${r.classroom_name} ค่าเฉลี่ย ${r.average_percentage}%`}>
                          <div className="bar-fill" style={{ width: `${Math.min(100, Math.max(2, r.average_percentage))}%` }} />
                        </div>
                        <div style={{ fontWeight: 700, textAlign: 'right', fontSize: '0.9rem' }}>
                          {r.average_percentage}%
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="table-wrapper" tabIndex={0} role="region" aria-label="ตารางสถิติแยกตามห้องเรียน">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>ห้องเรียน</th>
                        <th>จำนวนผู้เข้าสอบ</th>
                        <th>ส่งแล้ว</th>
                        <th>กำลังทำ</th>
                        <th>คะแนนเฉลี่ย</th>
                        <th>ค่าเฉลี่ย (%)</th>
                        <th>ต่ำสุด - สูงสุด</th>
                        <th>อัตราผ่าน</th>
                        <th>พบการละเมิด</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.by_room.map((r) => (
                        <tr key={r.classroom_id}>
                          <td>
                            <strong>{r.classroom_name}</strong>
                          </td>
                          <td>{r.participant_count} คน</td>
                          <td>{r.completed_count}</td>
                          <td>{r.in_progress_count}</td>
                          <td>{r.average_score}</td>
                          <td>
                            <span className="badge badge-blue">{r.average_percentage}%</span>
                          </td>
                          <td>
                            {r.min_percentage}% - {r.max_percentage}%
                          </td>
                          <td>{r.pass_rate}%</td>
                          <td>
                            <span className={`badge ${r.flagged_count > 0 ? 'badge-red' : 'badge-green'}`}>
                              {r.flagged_count} คน
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </>
              )}
            </section>

            <section className="card">
              <h2 style={{ fontSize: '1.15rem', marginBottom: '0.75rem' }}>สรุปผลแยกตามรายวิชา</h2>
              {data.by_subject.length === 0 ? (
                <p style={{ color: 'var(--text-muted)', margin: 0 }}>ยังไม่มีข้อมูลรายวิชา</p>
              ) : (
                <div className="table-wrapper" tabIndex={0} role="region" aria-label="ตารางสถิติแยกตามรายวิชา">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>รหัสวิชา</th>
                        <th>ชื่อวิชา</th>
                        <th>จำนวนผู้เข้าสอบ</th>
                        <th>ส่งแล้ว</th>
                        <th>ค่าเฉลี่ย (%)</th>
                        <th>อัตราผ่าน</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.by_subject.map((s) => (
                        <tr key={s.subject_id}>
                          <td>{s.subject_code}</td>
                          <td>
                            <strong>{s.subject_name}</strong>
                          </td>
                          <td>{s.participant_count} คน</td>
                          <td>{s.completed_count}</td>
                          <td>
                            <span className="badge badge-blue">{s.average_percentage}%</span>
                          </td>
                          <td>{s.pass_rate}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {examId && (
              <section className="card">
                <h2 style={{ fontSize: '1.15rem', marginBottom: '0.75rem' }}>วิเคราะห์ข้อถูก-ผิดรายข้อ (Item Analysis)</h2>
                {data.question_analysis.length === 0 ? (
                  <p style={{ color: 'var(--text-muted)', margin: 0 }}>ยังไม่มีผู้ส่งข้อสอบในชุดนี้</p>
                ) : (
                  <div className="table-wrapper" tabIndex={0} role="region" aria-label="ตารางวิเคราะห์รายข้อ">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>ข้อ</th>
                          <th>คำถาม</th>
                          <th>เฉลย</th>
                          <th>ถูก</th>
                          <th>ผิด</th>
                          <th>อัตราตอบถูก</th>
                          <th>การกระจายคำตอบ (A / B / C / D)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.question_analysis.map((q) => (
                          <tr key={q.question_id}>
                            <td>
                              <strong>{q.order_index}</strong>
                            </td>
                            <td style={{ maxInlineSize: '360px' }}>{q.question_text}</td>
                            <td>
                              <span className="badge badge-green">{q.correct_choice}</span>
                            </td>
                            <td style={{ color: 'var(--success)', fontWeight: 700 }}>{q.correct_count}</td>
                            <td style={{ color: 'var(--danger)', fontWeight: 700 }}>{q.wrong_count}</td>
                            <td>
                              <span className={`badge ${q.correct_rate >= 50 ? 'badge-green' : 'badge-amber'}`}>
                                {q.correct_rate}%
                              </span>
                            </td>
                            <td style={{ fontSize: '0.825rem' }}>
                              A:{q.choice_counts.A} • B:{q.choice_counts.B} • C:{q.choice_counts.C} • D:{q.choice_counts.D}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
          </>
        )
      )}
    </div>
  );
}
