/**
 * サーバーの API を呼ぶ関数の一覧（api.admin.users() など）。
 * エラーのときは ApiRequestError（サーバーの message をそのまま画面に出せる）
 */
import type { ApiError, MeResponse } from "../shared/api";
import type {
  AdminUserRow,
  AssignmentsDto,
  CsvImportResult,
  CsvKind,
  SettingsDto,
  SubjectRow,
  UserInput,
  WeekOffDto,
} from "../shared/admin-types";
import type {
  StudentSubmissionInput,
  StudentSubmissionView,
  SubmissionStatusView,
  TeacherSubmissionInput,
  TeacherSubmissionView,
} from "../shared/submission-types";
import type { LessonCheck, LessonDraft, ScheduleBoard } from "../shared/schedule-types";
import type { MyLessonsView } from "../shared/lesson-types";
import type { NotificationsView } from "../shared/notification-types";
import type { ChatContactsView, ChatGroupInput, ChatRoomsView, ChatRoomView } from "../shared/chat-types";
import type { AttendanceView } from "../shared/attendance-types";
import type { AdminLineView, LineCheckView, MyLineView } from "../shared/line-types";
import type { MyProfile, MyProfileUpdate } from "../shared/profile-types";
import type { MyCalendarView } from "../shared/calendar-types";
import type { MyNotifyPrefsView, NotifyPrefs } from "../shared/notify-prefs";
import type { ReflectionListView, StudentReflectionInput, TeacherReflectionInput } from "../shared/reflection-types";
import type { AttachmentUsage } from "../shared/attachment-types";
import type { AdminRoomsView, AvatarDto, IceServersView, LessonRoomView, MeetingRoomView, MeetingSummary, SpaceSettingsDto, StudySpaceView } from "../shared/room-types";
import type { ExternalServicesView } from "../shared/external-types";
import type { AvatarLook } from "../shared/avatar-look";
import type { AdminSpecialView, MySpecialDto, SpecialInput, SpecialJoinResult, SpecialRoomView } from "../shared/special-types";
import type { AdminQuestionsView, AnswerCountsView, StaffQuestion, StudentQuestion } from "../shared/question-types";

export class ApiRequestError extends Error {
  constructor(
    public status: number,
    public body: ApiError,
  ) {
    super(body.message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiRequestError(res.status, {
      error: data.error ?? "ERROR",
      message: data.message ?? "通信に失敗しました",
      lockedUntil: data.lockedUntil,
    });
  }
  return data as T;
}

export const api = {
  specials: {
    admin: (from?: string) => request<AdminSpecialView>("GET", `/api/admin/specials${from ? `?from=${from}` : ""}`),
    create: (input: SpecialInput) => request<{ id: string }>("POST", "/api/admin/specials", input),
    update: (id: string, input: SpecialInput) => request<{ ok: true }>("PUT", `/api/admin/specials/${id}`, input),
    cancel: (id: string) => request<{ ok: true }>("POST", `/api/admin/specials/${id}/cancel`),
    remove: (id: string) => request<{ ok: true }>("DELETE", `/api/admin/specials/${id}`),
    mine: () => request<{ lessons: MySpecialDto[] }>("GET", "/api/specials/mine"),
    reportAbsence: (id: string) => request<{ ok: true; late: boolean }>("POST", `/api/specials/${id}/absence`),
    room: (id: string) => request<SpecialRoomView>("GET", `/api/specials/${id}/room`),
    join: (id: string) => request<SpecialJoinResult>("POST", `/api/specials/${id}/join`),
    heartbeat: (visitId: string) => request<{ ok: boolean }>("POST", `/api/specials/visits/${visitId}/heartbeat`),
    /** 画面を閉じるときにも届くよう sendBeacon で送る */
    leave: (visitId: string) => {
      const url = `/api/specials/visits/${visitId}/leave`;
      if (!navigator.sendBeacon?.(url, new Blob(["{}"], { type: "application/json" }))) void request("POST", url, {}).catch(() => {});
    },
  },
  rooms: {
    ice: () => request<IceServersView>("GET", "/api/rtc/ice"),
    lesson: (id: string) => request<LessonRoomView>("GET", `/api/rooms/lessons/${id}`),
    mine: () => request<{ rooms: { lessonId: string; label: string; startAt: string; state: "before" | "open" | "closed"; opensAt: string }[] }>("GET", "/api/rooms/mine"),
    study: () => request<StudySpaceView>("GET", "/api/study"),
    meetings: () => request<{ meetings: MeetingSummary[] }>("GET", "/api/study/meetings"),
    createMeeting: (name: string, slot?: number) => request<MeetingSummary>("POST", "/api/study/meetings", { name, slot }),
    meeting: (id: string) => request<MeetingRoomView>("GET", `/api/study/meetings/${id}`),
    avatar: () => request<AvatarDto>("GET", "/api/me/avatar"),
    saveAvatar: (input: AvatarLook & { nickname: string }) => request<AvatarDto>("PUT", "/api/me/avatar", input),
    admin: (date?: string) => request<AdminRoomsView>("GET", `/api/admin/rooms${date ? `?date=${date}` : ""}`),
    external: (month?: string) => request<ExternalServicesView>("GET", `/api/admin/external${month ? `?month=${month}` : ""}`),
    spaceSettings: () => request<SpaceSettingsDto>("GET", "/api/admin/space-settings"),
    saveSpaceSettings: (s: SpaceSettingsDto) => request<SpaceSettingsDto>("PUT", "/api/admin/space-settings", s),
  },
  chat: {
    rooms: (all = false) => request<ChatRoomsView>("GET", `/api/chat/rooms${all ? "?all=1" : ""}`),
    unread: () => request<{ count: number }>("GET", "/api/chat/unread"),
    contacts: () => request<ChatContactsView>("GET", "/api/chat/contacts"),
    openDirect: (userId: string) => request<{ roomId: string }>("POST", "/api/chat/direct", { userId }),
    room: (id: string, before?: string) =>
      request<ChatRoomView>("GET", `/api/chat/rooms/${id}${before ? `?before=${encodeURIComponent(before)}` : ""}`),
    post: (roomId: string, body: string, attachmentIds: string[] = []) =>
      request<{ id: string }>("POST", `/api/chat/rooms/${roomId}/messages`, { body, attachmentIds }),
    edit: (messageId: string, body: string) => request<{ ok: true }>("PATCH", `/api/chat/messages/${messageId}`, { body }),
    remove: (messageId: string) => request<{ ok: true }>("DELETE", `/api/chat/messages/${messageId}`),
    createGroup: (input: ChatGroupInput) => request<{ roomId: string }>("POST", "/api/chat/groups", input),
    updateGroup: (id: string, input: ChatGroupInput) => request<{ ok: true }>("PUT", `/api/chat/groups/${id}`, input),
    deleteGroup: (id: string) => request<{ ok: true }>("DELETE", `/api/chat/groups/${id}`),
  },
  me: () => request<MeResponse>("GET", "/api/auth/me"),
  /** 管理者は password、生徒・講師は birthDate */
  login: (input: { code: string; password?: string; birthDate?: string }) => request<MeResponse>("POST", "/api/auth/login", input),
  /** 初回登録（生徒・講師）: ひらがなの名前で本人確認し、生年月日を登録する */
  register: (input: { code: string; familyNameKana: string; givenNameKana: string; birthDate: string }) =>
    request<MeResponse>("POST", "/api/auth/register", input),
  myPage: {
    profile: () => request<MyProfile>("GET", "/api/me/profile"),
    saveProfile: (input: MyProfileUpdate) => request<{ ok: true }>("PATCH", "/api/me/profile", input),
    startEmailChange: (email: string) => request<{ ok: true; email: string }>("POST", "/api/me/email/start", { email }),
    verifyEmail: (code: string) => request<{ ok: true; email: string }>("POST", "/api/me/email/verify", { code }),
    cancelEmailChange: () => request<{ ok: true }>("DELETE", "/api/me/email/pending"),
    notifyPrefs: () => request<MyNotifyPrefsView>("GET", "/api/me/notify-prefs"),
    saveNotifyPrefs: (prefs: NotifyPrefs, reset = false) => request<MyNotifyPrefsView>("PUT", "/api/me/notify-prefs", { prefs, reset }),
    calendar: () => request<MyCalendarView>("GET", "/api/me/calendar"),
    issueCalendar: () => request<MyCalendarView>("POST", "/api/me/calendar", {}),
    stopCalendar: () => request<MyCalendarView>("DELETE", "/api/me/calendar"),
  },
  logout: () => request<{ ok: true }>("POST", "/api/auth/logout", {}),
  teacher: {
    submission: (week?: string) => request<TeacherSubmissionView>("GET", `/api/teacher/submission${week ? `?week=${week}` : ""}`),
    save: (input: TeacherSubmissionInput) => request<{ ok: true }>("PUT", "/api/teacher/submission", input),
    lessons: () => request<MyLessonsView>("GET", "/api/teacher/lessons"),
    saveReflection: (lessonId: string, input: TeacherReflectionInput) =>
      request<{ ok: true }>("PUT", `/api/teacher/reflections/${lessonId}`, input),
    questions: () => request<StaffQuestion[]>("GET", "/api/teacher/questions"),
    answer: (id: string, body: string, attachmentIds: string[] = []) =>
      request<{ ok: true }>("POST", `/api/teacher/questions/${id}/answer`, { body, attachmentIds }),
    attendance: (month: string) => request<AttendanceView>("GET", `/api/teacher/attendance?month=${month}`),
  },
  line: {
    me: () => request<MyLineView>("GET", "/api/line/me"),
    issueCode: () => request<{ code: string; expiresAt: string }>("POST", "/api/line/code", {}),
    unlink: () => request<{ ok: true }>("DELETE", "/api/line/link"),
  },
  student: {
    submission: () => request<StudentSubmissionView>("GET", "/api/student/submission"),
    save: (input: StudentSubmissionInput) => request<{ ok: true }>("PUT", "/api/student/submission", input),
    lessons: () => request<MyLessonsView>("GET", "/api/student/lessons"),
    reportAbsence: (id: string) => request<{ ok: true; late: boolean }>("POST", `/api/student/lessons/${id}/absence`, {}),
    saveReflection: (lessonId: string, input: StudentReflectionInput) =>
      request<{ ok: true }>("PUT", `/api/student/reflections/${lessonId}`, input),
    questions: () => request<StudentQuestion[]>("GET", "/api/student/questions"),
    ask: (body: string, attachmentIds: string[] = []) => request<{ id: string }>("POST", "/api/student/questions", { body, attachmentIds }),
  },
  reflections: (q: { studentId?: string; subjectId?: string; mine?: boolean; before?: string; admin?: boolean } = {}) => {
    const p = new URLSearchParams();
    if (q.admin) p.set("admin", "1");
    if (q.studentId) p.set("studentId", q.studentId);
    if (q.subjectId) p.set("subjectId", q.subjectId);
    if (q.mine) p.set("mine", "1");
    if (q.before) p.set("before", q.before);
    const qs = p.toString();
    return request<ReflectionListView>("GET", `/api/reflections${qs ? `?${qs}` : ""}`);
  },
  admin: {
    submissions: (week?: string) => request<SubmissionStatusView>("GET", `/api/admin/submissions${week ? `?week=${week}` : ""}`),
    users: () => request<AdminUserRow[]>("GET", "/api/admin/users"),
    createUser: (role: "STUDENT" | "TEACHER", input: UserInput) =>
      request<{ id: string }>("POST", "/api/admin/users", { role, ...input }),
    updateUser: (id: string, input: UserInput) => request<{ ok: true }>("PATCH", `/api/admin/users/${id}`, input),
    deleteUser: (id: string) => request<{ ok: true }>("DELETE", `/api/admin/users/${id}`),
    unlockUser: (id: string) => request<{ ok: true }>("POST", `/api/admin/users/${id}/unlock`, {}),
    importCsv: (kind: CsvKind, csv: string, commit: boolean) =>
      request<CsvImportResult>("POST", `/api/admin/import/${kind}`, { csv, commit }),
    subjects: () => request<SubjectRow[]>("GET", "/api/admin/subjects"),
    createSubject: (name: string, autoSchedule: boolean) =>
      request<SubjectRow>("POST", "/api/admin/subjects", { name, autoSchedule }),
    updateSubject: (id: string, name: string, autoSchedule: boolean) =>
      request<SubjectRow>("PATCH", `/api/admin/subjects/${id}`, { name, autoSchedule }),
    deleteSubject: (id: string) => request<{ ok: true }>("DELETE", `/api/admin/subjects/${id}`),
    assignments: () => request<AssignmentsDto>("GET", "/api/admin/assignments"),
    setAssignment: (studentId: string, subjectId: string, teacherIds: string[]) =>
      request<{ teacherIds: string[] }>("PUT", `/api/admin/assignments/${studentId}/${subjectId}`, { teacherIds }),
    settings: () => request<SettingsDto>("GET", "/api/admin/settings"),
    saveSettings: (s: SettingsDto) => request<SettingsDto>("PUT", "/api/admin/settings", s),
    notifications: () => request<NotificationsView>("GET", "/api/admin/notifications"),
    sendTestMail: () => request<{ ok: true; to: string }>("POST", "/api/admin/notifications/test", {}),
    schedule: (week?: string) => request<ScheduleBoard>("GET", `/api/admin/schedule${week ? `?week=${week}` : ""}`),
    runSchedule: (weekStart: string) =>
      request<{ created: number; unmetFirst: number }>("POST", "/api/admin/schedule/run", { weekStart }),
    confirmSchedule: (weekStart: string) => request<{ confirmed: number }>("POST", "/api/admin/schedule/confirm", { weekStart }),
    checkLesson: (draft: LessonDraft, excludeId?: string) =>
      request<LessonCheck>("POST", "/api/admin/lessons/check", { ...draft, excludeId }),
    createLesson: (draft: LessonDraft) => request<{ id: string; warnings: string[] }>("POST", "/api/admin/lessons", draft),
    updateLesson: (id: string, draft: LessonDraft) =>
      request<{ id: string; warnings: string[] }>("PATCH", `/api/admin/lessons/${id}`, draft),
    deleteLesson: (id: string) => request<{ ok: true }>("DELETE", `/api/admin/lessons/${id}`),
    weekOffs: (week?: string) => request<WeekOffDto>("GET", `/api/admin/week-offs${week ? `?week=${week}` : ""}`),
    saveWeekOffs: (dto: WeekOffDto) => request<WeekOffDto>("PUT", "/api/admin/week-offs", dto),
    attendance: (from: string, to: string) => request<AttendanceView>("GET", `/api/admin/attendance?from=${from}&to=${to}`),
    setAttendance: (lessonId: string, minutes: number | null, reason: string) =>
      request<{ ok: true }>("PUT", `/api/admin/attendance/${lessonId}`, { minutes, reason }),
    attendanceCsvUrl: (from: string, to: string, type: "detail" | "summary") => `/api/admin/attendance.csv?from=${from}&to=${to}&type=${type}`,
    line: () => request<AdminLineView>("GET", "/api/admin/line"),
    checkLine: () => request<LineCheckView>("GET", "/api/admin/line/check"),
    unlinkLine: (userId: string) => request<{ ok: true }>("DELETE", `/api/admin/line/${userId}`),
    questions: () => request<AdminQuestionsView>("GET", "/api/admin/questions"),
    assignQuestion: (id: string, teacherId: string) =>
      request<{ ok: true }>("POST", `/api/admin/questions/${id}/assign`, { teacherId }),
    approveAnswer: (id: string) => request<{ ok: true }>("POST", `/api/admin/questions/${id}/approve`, {}),
    returnAnswer: (id: string, comment: string) =>
      request<{ ok: true }>("POST", `/api/admin/questions/${id}/return`, { comment }),
    attachmentUsage: () => request<AttachmentUsage>("GET", "/api/admin/attachments/usage"),
    answerCounts: (month: string) => request<AnswerCountsView>("GET", `/api/admin/questions/counts?month=${month}`),
  },
};

/** ロック解除の時刻を「HH:mm」で表す（日本時間） */
export function formatLockedUntil(iso?: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" });
}
