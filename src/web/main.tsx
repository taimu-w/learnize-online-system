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
import { LinePage } from "./pages/admin/LinePage";
import { LessonEditPage } from "./pages/admin/LessonEditPage";
import { UserSettingsPage } from "./pages/UserSettingsPage";
import type { Role } from "../shared/roles";
import type { ReactNode } from "react";

function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { me, loading } = useAuth();
  if (loading) return <p className="p-8 text-center text-slate-500">読み込み中…</p>;
  if (!me) return <Navigate to="/login" replace />;
  if (me.role !== role) return <Navigate to={homePath(me.role)} replace />;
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
          <Route path="/student" element={<RequireRole role="STUDENT"><HomeLayout /></RequireRole>}>
            <Route index element={<MyLessonsPage role="STUDENT" />} />
            <Route path="submit" element={<StudentSubmitPage />} />
            <Route path="settings" element={<UserSettingsPage />} />
          </Route>
          <Route path="/teacher" element={<RequireRole role="TEACHER"><HomeLayout /></RequireRole>}>
            <Route index element={<MyLessonsPage role="TEACHER" />} />
            <Route path="shift" element={<TeacherShiftPage />} />
            <Route path="settings" element={<UserSettingsPage />} />
          </Route>
          <Route path="/admin" element={<RequireRole role="ADMIN"><AdminLayout /></RequireRole>}>
            <Route index element={<Navigate to="/admin/schedule" replace />} />
            <Route path="users" element={<UsersPage />} />
            <Route path="schedule/new" element={<LessonEditPage />} />
            <Route path="schedule/lessons/:id" element={<LessonEditPage />} />
            <Route path="import" element={<ImportPage />} />
            <Route path="assignments" element={<AssignmentsPage />} />
            <Route path="subjects" element={<SubjectsPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="week-off" element={<WeekOffPage />} />
            <Route path="schedule" element={<SchedulePage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="line" element={<LinePage />} />
            <Route path="submissions" element={<SubmissionsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
);
