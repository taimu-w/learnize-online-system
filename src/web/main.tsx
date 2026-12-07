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
          <Route path="/teacher" element={<RequireRole role="TEACHER"><MyLessonsPage role="TEACHER" /></RequireRole>} />
          <Route path="/teacher/shift" element={<RequireRole role="TEACHER"><TeacherShiftPage /></RequireRole>} />
          <Route path="/student/chat/:roomId?" element={<RequireRole role="STUDENT"><ChatPage basePath="/student/chat" /></RequireRole>} />
          <Route path="/teacher/chat/:roomId?" element={<RequireRole role="TEACHER"><ChatPage basePath="/teacher/chat" /></RequireRole>} />
          <Route path="/admin" element={<RequireRole role="ADMIN"><AdminLayout /></RequireRole>}>
            <Route index element={<UsersPage />} />
            <Route path="import" element={<ImportPage />} />
            <Route path="assignments" element={<AssignmentsPage />} />
            <Route path="subjects" element={<SubjectsPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="week-off" element={<WeekOffPage />} />
            <Route path="schedule" element={<SchedulePage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="submissions" element={<SubmissionsPage />} />
            <Route path="chat/:roomId?" element={<ChatPage basePath="/admin/chat" />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
);
