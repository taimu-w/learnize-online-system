/** 自分のカレンダーの購読 URL（iCal）。feedPath が null なら発行していない */
export interface MyCalendarView {
  /** /api/calendar/<秘密の文字列>.ics。画面がアプリの URL をつけて見せる */
  feedPath: string | null;
}
