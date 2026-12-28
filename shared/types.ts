export type ChoiceKey = 'A' | 'B' | 'C' | 'D';
export type DifficultyLevel = 'easy' | 'medium' | 'hard' | 'mixed';
export type QuestionDifficulty = 'easy' | 'medium' | 'hard' | 'applied';
export type AttemptStatus = 'in_progress' | 'submitted' | 'auto_submitted' | 'locked';
export type AIProvider = 'gemini' | 'openai' | 'demo';

export interface DifficultyBreakdown {
  easy: number;
  medium: number;
  hard: number;
  applied: number;
}

export interface ParsedVocationalSyllabus {
  level: string;
  subject_code: string;
  subject_name: string;
  learning_outcomes: string;
  objectives: string;
  competencies: string;
  course_description: string;
}

export type ViolationEventType =
  | 'fullscreen_exit'
  | 'tab_switch'
  | 'window_blur'
  | 'copy_attempt'
  | 'context_menu'
  | 'shortcut_blocked'
  | 'split_screen_resize'
  | 'devtools_suspected';

export interface TeacherUser {
  id: number;
  username: string;
  display_name: string;
}

export interface Subject {
  id: number;
  code: string;
  name: string;
  description: string;
  created_at: string;
}

export interface Classroom {
  id: number;
  name: string;
  grade_level: string;
  created_at: string;
}

export interface Exam {
  id: number;
  exam_code: string;
  title: string;
  subject_id: number;
  subject_code?: string;
  subject_name?: string;
  course_objectives: string;
  difficulty: DifficultyLevel;
  duration_minutes: number;
  max_violations: number;
  shuffle_questions: boolean;
  shuffle_choices: boolean;
  show_score_to_student: boolean;
  show_answers_to_student: boolean;
  is_active: boolean;
  classroom_ids: number[];
  classroom_names?: string[];
  question_count?: number;
  attempt_count?: number;
  created_at: string;
}

export interface QuestionTeacher {
  id?: number;
  exam_id?: number;
  order_index: number;
  question_text: string;
  choice_a: string;
  choice_b: string;
  choice_c: string;
  choice_d: string;
  correct_choice: ChoiceKey;
  explanation: string;
  difficulty: QuestionDifficulty;
}

export interface StudentChoiceOption {
  slot: ChoiceKey;
  text: string;
}

export interface QuestionStudent {
  id: number;
  order_number: number;
  question_text: string;
  choices: StudentChoiceOption[];
  selected_choice: ChoiceKey | null;
}

export interface ExamLookupResponse {
  id: number;
  exam_code: string;
  title: string;
  subject_code: string;
  subject_name: string;
  course_objectives: string;
  difficulty: DifficultyLevel;
  duration_minutes: number;
  max_violations: number;
  question_count: number;
  classrooms: Classroom[];
}

export interface StartExamResponse {
  attempt_id: number;
  attempt_token: string;
  status: AttemptStatus;
  exam: {
    id: number;
    exam_code: string;
    title: string;
    subject_name: string;
    duration_minutes: number;
    max_violations: number;
    show_score_to_student: boolean;
    show_answers_to_student: boolean;
  };
  student: {
    classroom_id: number;
    classroom_name: string;
    student_no: number;
    student_code: string;
    student_name: string;
  };
  started_at: string;
  remaining_seconds: number;
  violation_count: number;
  questions: QuestionStudent[];
  result?: StudentExamResult;
}

export interface StudentAnswerReview {
  question_id: number;
  order_number: number;
  question_text: string;
  choices: Record<ChoiceKey, string>;
  selected_choice: ChoiceKey | null;
  correct_choice: ChoiceKey;
  is_correct: boolean;
  explanation: string;
}

export interface StudentExamResult {
  attempt_id: number;
  status: AttemptStatus;
  score: number | null;
  total_questions: number;
  percentage: number | null;
  violation_count: number;
  submitted_at: string | null;
  show_score_to_student: boolean;
  show_answers_to_student: boolean;
  answers?: StudentAnswerReview[];
}

export interface ViolationResult {
  violation_count: number;
  max_violations: number;
  status: AttemptStatus;
  locked_or_submitted: boolean;
  result?: StudentExamResult;
}

export interface AttemptSummary {
  id: number;
  exam_id: number;
  exam_title: string;
  exam_code: string;
  subject_id: number;
  subject_name: string;
  classroom_id: number;
  classroom_name: string;
  student_no: number;
  student_code: string;
  student_name: string;
  status: AttemptStatus;
  score: number;
  total_questions: number;
  percentage: number;
  violation_count: number;
  started_at: string;
  submitted_at: string | null;
  device_info: string;
}

export interface ViolationLogItem {
  id: number;
  event_type: ViolationEventType;
  detail: string;
  created_at: string;
}

export interface AttemptDetailResponse {
  attempt: AttemptSummary;
  answers: StudentAnswerReview[];
  violations: ViolationLogItem[];
}

export interface RoomStats {
  classroom_id: number;
  classroom_name: string;
  participant_count: number;
  completed_count: number;
  in_progress_count: number;
  flagged_count: number;
  average_score: number;
  average_percentage: number;
  min_percentage: number;
  max_percentage: number;
  pass_rate: number;
}

export interface SubjectStats {
  subject_id: number;
  subject_code: string;
  subject_name: string;
  exam_count: number;
  participant_count: number;
  completed_count: number;
  average_percentage: number;
  pass_rate: number;
}

export interface QuestionAnalysisItem {
  question_id: number;
  order_index: number;
  question_text: string;
  correct_choice: ChoiceKey;
  difficulty: QuestionDifficulty;
  total_answered: number;
  correct_count: number;
  wrong_count: number;
  correct_rate: number;
  choice_counts: Record<ChoiceKey, number>;
}

export interface AnalyticsResponse {
  overview: {
    total_participants: number;
    completed_count: number;
    in_progress_count: number;
    auto_submitted_or_locked_count: number;
    average_score: number;
    average_percentage: number;
    median_percentage: number;
    min_percentage: number;
    max_percentage: number;
    pass_rate: number;
    total_violations: number;
  };
  by_subject: SubjectStats[];
  by_room: RoomStats[];
  question_analysis: QuestionAnalysisItem[];
}

export interface AISettingsPublic {
  provider: AIProvider;
  model: string;
  base_url: string;
  has_api_key: boolean;
  env_configured: boolean;
}

export interface MonitorQuestionPill {
  question_id: number;
  order_number: number;
  answered: boolean;
  is_correct: boolean | null;
}

export interface MonitorParticipantItem {
  id: number;
  exam_id: number;
  exam_title: string;
  exam_code: string;
  subject_name: string;
  classroom_id: number;
  classroom_name: string;
  student_no: number;
  student_code: string;
  student_name: string;
  status: AttemptStatus;
  score: number;
  total_questions: number;
  answered_count: number;
  violation_count: number;
  started_at: string;
  submitted_at: string | null;
  pills: MonitorQuestionPill[];
}
