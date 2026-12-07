import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./index.css";
import { AuthProvider, homePath, useAuth } from "./auth";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { HomeLayout } from "./pages/HomeLayout";
import { StudentSubmitPage } from "./pages/StudentSubmitPage";
import { TeacherShiftPage } from "./pages/TeacherShiftPage";
import { MyLessonsPage } from "./pages/MyLessonsPage";
import { ChatPage } from "./pages/ChatPage";
import { MyPage } from "./pages/MyPage";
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
import { LinePage } from "./pages/LineLinkCard";
import type { Role } from "../shared/roles";
import type { ReactNode } from "react";

function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { me, loading } = useAuth();
  if (loading) return <p className="p-8 text-center text-slate-500">読み込み中…</p>;
  if (!me) return <Navigate to="/login" replace />;
  if (me.role !== role) return <Navigate to={homePath(me.role)} replace />;
  return <HomeLayout>{children}</HomeLayout>;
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
          <Route path="/student" element={<RequireRole role="STUDENT"><MyLessonsPage role="STUDENT" /></RequireRole>} />
          <Route path="/student/submit" element={<RequireRole role="STUDENT"><StudentSubmitPage /></RequireRole>} />
          <Route path="/student/me" element={<RequireRole role="STUDENT"><MyPage /></RequireRole>} />
          <Route path="/student/reflections" element={<RequireRole role="STUDENT"><ReflectionsPage role="STUDENT" /></RequireRole>} />
          <Route path="/student/questions" element={<RequireRole role="STUDENT"><StudentQuestionsPage /></RequireRole>} />
          <Route path="/teacher" element={<RequireRole role="TEACHER"><MyLessonsPage role="TEACHER" /></RequireRole>} />
          <Route path="/student/line" element={<RequireRole role="STUDENT"><LinePage role="STUDENT" /></RequireRole>} />
          <Route path="/teacher/shift" element={<RequireRole role="TEACHER"><TeacherShiftPage /></RequireRole>} />
          <Route path="/student/chat/:roomId?" element={<RequireRole role="STUDENT"><ChatPage basePath="/student/chat" /></RequireRole>} />
          <Route path="/teacher/chat/:roomId?" element={<RequireRole role="TEACHER"><ChatPage basePath="/teacher/chat" /></RequireRole>} />
          <Route path="/teacher/attendance" element={<RequireRole role="TEACHER"><TeacherAttendancePage /></RequireRole>} />
          <Route path="/teacher/line" element={<RequireRole role="TEACHER"><LinePage role="TEACHER" /></RequireRole>} />
          <Route path="/teacher/me" element={<RequireRole role="TEACHER"><MyPage /></RequireRole>} />
          <Route path="/teacher/reflections" element={<RequireRole role="TEACHER"><ReflectionsPage role="TEACHER" /></RequireRole>} />
          <Route path="/teacher/questions" element={<RequireRole role="TEACHER"><TeacherQuestionsPage /></RequireRole>} />
          <Route path="/admin" element={<RequireRole role="ADMIN"><AdminLayout /></RequireRole>}>
            <Route index element={<UsersPage />} />
            <Route path="import" element={<ImportPage />} />
            <Route path="assignments" element={<AssignmentsPage />} />
            <Route path="subjects" element={<SubjectsPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="week-off" element={<WeekOffPage />} />
            <Route path="schedule" element={<SchedulePage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="attendance" element={<AttendancePage />} />
            <Route path="line" element={<LineAdminPage />} />
            <Route path="submissions" element={<SubmissionsPage />} />
            <Route path="chat/:roomId?" element={<ChatPage basePath="/admin/chat" />} />
            <Route path="reflections" element={<ReflectionsPage role="ADMIN" />} />
            <Route path="questions" element={<QuestionsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
);
