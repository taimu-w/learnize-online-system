/** 質問機能（仕様書「質問機能」） */

import type { AttachmentDto } from "./attachment-types.js";

export type QuestionStatusCode = "SUBMITTED" | "ASSIGNED" | "REVIEW" | "RETURNED" | "ANSWERED";

/** 生徒に見せる状況（3つだけ） */
export type StudentQuestionStatus = "受付済み" | "解答中" | "解答済み";

export function studentStatusOf(s: QuestionStatusCode): StudentQuestionStatus {
  if (s === "SUBMITTED") return "受付済み";
  if (s === "ANSWERED") return "解答済み";
  return "解答中";
}

/** 管理者・講師に見せる状況 */
export const QUESTION_STATUS_LABEL: Record<QuestionStatusCode, string> = {
  SUBMITTED: "未割り当て",
  ASSIGNED: "回答待ち",
  REVIEW: "確認待ち",
  RETURNED: "差し戻し中",
  ANSWERED: "承認済み",
};

/** 生徒が見る自分の質問（回答した講師は分からない） */
export interface StudentQuestion {
  id: string;
  body: string;
  createdAt: string;
  status: StudentQuestionStatus;
  /** 承認された回答（解答済みのときだけ） */
  answer: string | null;
  answeredAt: string | null;
  /** 質問に付けた添付 */
  attachments: AttachmentDto[];
  /** 承認された回答の添付（解答済みのときだけ） */
  answerAttachments: AttachmentDto[];
}

export interface AnswerHistoryItem {
  id: string;
  teacherName: string;
  body: string;
  submittedAt: string;
  review: "PENDING" | "APPROVED" | "RETURNED";
  reviewComment: string;
  reviewedAt: string | null;
  attachments: AttachmentDto[];
}

/** 講師・管理者が見る質問 */
export interface StaffQuestion {
  id: string;
  body: string;
  createdAt: string;
  status: QuestionStatusCode;
  studentId: string;
  studentName: string;
  studentGrade: string;
  teacherId: string | null;
  teacherName: string;
  assignedAt: string | null;
  answeredAt: string | null;
  /** 期限の目安（質問の日時＋設定の日数） */
  dueAt: string;
  /** 期限の目安を過ぎていて、まだ承認されていない */
  overdue: boolean;
  /** 質問に付けた添付 */
  attachments: AttachmentDto[];
  /** 回答のやり取り（古い順） */
  answers: AnswerHistoryItem[];
}

export interface AdminQuestionsView {
  questions: StaffQuestion[];
  teachers: { id: string; name: string }[];
  dueDays: number;
}

/** 講師ごとの回答件数（承認された回答を、承認した月で数える） */
export interface AnswerCountsView {
  /** "2026-12" の形 */
  month: string;
  rows: { teacherId: string; teacherName: string; count: number }[];
}
