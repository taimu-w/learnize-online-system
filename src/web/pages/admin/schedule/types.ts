/** 表で「空き」を見るときの絞り込み（講師1人 か 生徒1人） */
export type Focus = { kind: "teacher" | "student"; id: string } | null;
/** 表に出すもの: 授業か、空いている人か */
export type ViewMode = "lessons" | "free";
