/**
 * 画面の入口。ルーティング（生徒 /student、講師 /teacher、管理者 /admin、ルーム /room など）と、ログイン・役割の確認
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./index.css";
import { AuthProvider, homePath, useAuth } from "./auth";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { EmailSetupPage } from "./pages/EmailSetupPage";
import { HomeLayout } from "./pages/HomeLayout";
import { StudentSubmitPage } from "./pages/StudentSubmitPage";
import { TeacherShiftPage } from "./pages/TeacherShiftPage";
import { MyLessonsPage } from "./pages/MyLessonsPage";
import { ChatPage } from "./pages/ChatPage";
import { ReflectionsPage } from "./pages/ReflectionsPage";
import { StudentQuestionsPage } from "./pages/StudentQuestionsPage";
import { TeacherQuestionsPage } from "./pages/TeacherQuestionsPage";
import { QuestionsPage } from "./pages/admin/QuestionsPage";
import { SubmissionsPage } from "./pages/admin/SubmissionsPage";
import { SchedulePage } from "./pages/admin/SchedulePage";
import { NotificationsPage } from "./pages/admin/NotificationsPage";
import { AdminLayout } from "./pages/admin/AdminLayout";
import { UsersPage } from "./pages/admin/UsersPage";
import { ImportPage } from "./pages/admin/ImportPage";
import { AssignmentsPage } from "./pages/admin/AssignmentsPage";
import { SubjectsPage } from "./pages/admin/SubjectsPage";
import { SettingsPage } from "./pages/admin/SettingsPage";
import { WeekOffPage } from "./pages/admin/WeekOffPage";
import { AttendancePage } from "./pages/admin/AttendancePage";
import { LineAdminPage } from "./pages/admin/LineAdminPage";
import { TeacherAttendancePage } from "./pages/TeacherAttendancePage";
import { LessonEditPage } from "./pages/admin/LessonEditPage";
import { UserSettingsPage } from "./pages/UserSettingsPage";
import { SpecialRoomPage } from "./pages/SpecialRoomPage";
import { SpecialsPage } from "./pages/admin/SpecialsPage";
import { LessonRoomPage } from "./pages/LessonRoomPage";
import { DeviceCheckPage } from "./pages/DeviceCheckPage";
import { StudySpacePage } from "./pages/StudySpacePage";
import { RoomsPage } from "./pages/admin/RoomsPage";
import { SpaceSettingsPage } from "./pages/admin/SpaceSettingsPage";
import { ExternalPage } from "./pages/admin/ExternalPage";
import { MeetingRoomPage } from "./pages/MeetingRoomPage";
import type { Role } from "../shared/roles";
import type { ReactNode } from "react";

function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { me, loading } = useAuth();
  if (loading) return <p className="p-8 text-center text-slate-500">読み込み中…</p>;
  if (!me) return <Navigate to="/login" replace />;
  if (me.role !== role) return <Navigate to={homePath(me.role)} replace />;
  // メールアドレスがまだなら、最初にメール認証の画面へ
  if (me.needsEmail) return <Navigate to="/setup-email" replace />;
  return <>{children}</>;
}

/** 管理者の画面: 4桁のシステム管理者、または管理者権限を持つ講師 */
function RequireAdmin({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  if (loading) return <p className="p-8 text-center text-slate-500">読み込み中…</p>;
  if (!me) return <Navigate to="/login" replace />;
  if (!me.isAdmin) return <Navigate to={homePath(me.role)} replace />;
  if (me.needsEmail) return <Navigate to="/setup-email" replace />;
  return <>{children}</>;
}

/** システム管理者（4桁）だけの画面（CSV取り込み） */
function RequireSystemAdmin({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  if (me?.role !== "ADMIN") return <Navigate to="/admin/users" replace />;
  return <>{children}</>;
}

/** ログインしていれば役割を問わない（ルーム・自習室。入れるかはサーバーが確かめる） */
function RequireLogin({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  if (loading) return <p className="p-8 text-center text-slate-500">読み込み中…</p>;
  if (!me) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function Root() {
  const { me, loading } = useAuth();
  if (loading) return null;
  return <Navigate to={me ? homePath(me.role) : "/login"} replace />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Root />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/setup-email" element={<EmailSetupPage />} />
          <Route path="/room/:lessonId" element={<RequireLogin><LessonRoomPage /></RequireLogin>} />
          <Route path="/special/:id" element={<RequireLogin><SpecialRoomPage /></RequireLogin>} />
          <Route path="/study" element={<RequireLogin><StudySpacePage /></RequireLogin>} />
          <Route path="/meeting/:id" element={<RequireLogin><MeetingRoomPage /></RequireLogin>} />
          <Route path="/device-check" element={<RequireLogin><DeviceCheckPage /></RequireLogin>} />
          <Route path="/student" element={<RequireRole role="STUDENT"><HomeLayout /></RequireRole>}>
            <Route index element={<MyLessonsPage role="STUDENT" />} />
            <Route path="submit" element={<StudentSubmitPage />} />
            <Route path="reflections" element={<ReflectionsPage role="STUDENT" />} />
            <Route path="questions" element={<StudentQuestionsPage />} />
            <Route path="chat/:roomId?" element={<ChatPage basePath="/student/chat" />} />
            <Route path="settings" element={<UserSettingsPage />} />
            {/* 前の場所（マイページ・LINE）は設定にまとめた */}
            <Route path="me" element={<Navigate to="/student/settings" replace />} />
            <Route path="line" element={<Navigate to="/student/settings" replace />} />
          </Route>
          <Route path="/teacher" element={<RequireRole role="TEACHER"><HomeLayout /></RequireRole>}>
            <Route index element={<MyLessonsPage role="TEACHER" />} />
            <Route path="shift" element={<TeacherShiftPage />} />
            <Route path="attendance" element={<TeacherAttendancePage />} />
            <Route path="reflections" element={<ReflectionsPage role="TEACHER" />} />
            <Route path="questions" element={<TeacherQuestionsPage />} />
            <Route path="chat/:roomId?" element={<ChatPage basePath="/teacher/chat" />} />
            <Route path="settings" element={<UserSettingsPage />} />
            <Route path="me" element={<Navigate to="/teacher/settings" replace />} />
            <Route path="line" element={<Navigate to="/teacher/settings" replace />} />
          </Route>
          <Route path="/admin" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
            <Route index element={<Navigate to="/admin/schedule" replace />} />
            <Route path="users" element={<UsersPage />} />
            <Route path="import" element={<RequireSystemAdmin><ImportPage /></RequireSystemAdmin>} />
            <Route path="assignments" element={<AssignmentsPage />} />
            <Route path="subjects" element={<SubjectsPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="week-off" element={<WeekOffPage />} />
            <Route path="schedule" element={<SchedulePage />} />
            <Route path="schedule/new" element={<LessonEditPage />} />
            <Route path="schedule/lessons/:id" element={<LessonEditPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="attendance" element={<AttendancePage />} />
            <Route path="line" element={<LineAdminPage />} />
            <Route path="submissions" element={<SubmissionsPage />} />
            <Route path="chat/:roomId?" element={<ChatPage basePath="/admin/chat" />} />
            <Route path="reflections" element={<ReflectionsPage role="ADMIN" />} />
            <Route path="questions" element={<QuestionsPage />} />
            <Route path="rooms" element={<RoomsPage />} />
            <Route path="specials" element={<SpecialsPage />} />
            <Route path="external" element={<ExternalPage />} />
            <Route path="space-settings" element={<SpaceSettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
);
