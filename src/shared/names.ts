/** 人の名前の表示（画面とサーバーで共通） */
import { ROLE_LABEL, type Role } from "./roles.js";

/** 「姓 名」。どちらかが空なら空白を残さない */
export const fullName = (u: { familyName: string; givenName: string }): string => `${u.familyName} ${u.givenName}`.trim();

/** 「コード 姓 名」（管理者の画面の選択肢など。例: "101 佐藤 一郎"） */
export const codeAndName = (u: { loginCode: string; familyName: string; givenName: string }): string => `${u.loginCode} ${fullName(u)}`;

/** 名前。名前が空の人（システム管理者など）は役割の名前（「管理者」など）にする */
export const personName = (u: { familyName: string; givenName: string; role: Role }): string => fullName(u) || ROLE_LABEL[u.role];
