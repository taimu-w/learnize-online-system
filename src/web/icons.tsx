/**
 * メニューなどで使うアイコン（SVG）
 */
import type { SVGProps } from "react";

/** 画面で使う小さなアイコン（線の SVG）。ライブラリを増やさないために手で持つ */
function Icon({ paths: d, ...props }: Omit<SVGProps<SVGSVGElement>, "d"> & { paths: string | string[] }) {
  const paths = Array.isArray(d) ? d : [d];
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      width="1em"
      height="1em"
      {...props}
    >
      {paths.map((p) => (
        <path key={p} d={p} />
      ))}
    </svg>
  );
}

type P = SVGProps<SVGSVGElement>;
export const HomeIcon = (p: P) => <Icon {...p} paths={["M3 10.5 12 3l9 7.5", "M5 9.5V20h5v-6h4v6h5V9.5"]} />;
export const EditIcon = (p: P) => <Icon {...p} paths={["M4 20h4L19 9l-4-4L4 16v4z", "M13.5 6.5l4 4"]} />;
export const SettingsIcon = (p: P) => (
  <Icon
    {...p}
    paths={[
      "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
      "M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
    ]}
  />
);
export const MenuIcon = (p: P) => <Icon {...p} paths={["M4 6h16", "M4 12h16", "M4 18h16"]} />;
export const CloseIcon = (p: P) => <Icon {...p} paths={["M6 6l12 12", "M18 6 6 18"]} />;
export const CalendarIcon = (p: P) => <Icon {...p} paths={["M4 6h16v14H4z", "M4 10h16", "M8 3v4", "M16 3v4"]} />;
export const InboxIcon = (p: P) => <Icon {...p} paths={["M4 13h4l1.5 3h5L16 13h4", "M5 5h14l1 8v6H4v-6z"]} />;
export const UsersIcon = (p: P) => (
  <Icon {...p} paths={["M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M2 21v-1a6 6 0 0 1 12 0v1", "M16 3.5a4 4 0 0 1 0 7", "M18 21v-1a6 6 0 0 0-3-5.2"]} />
);
export const LinkIcon = (p: P) => <Icon {...p} paths={["M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1", "M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"]} />;
export const UploadIcon = (p: P) => <Icon {...p} paths={["M12 16V4", "M7 9l5-5 5 5", "M4 20h16"]} />;
export const BookIcon = (p: P) => <Icon {...p} paths={["M4 5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2z", "M4 19V5"]} />;
export const ClockIcon = (p: P) => <Icon {...p} paths={["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7v5l3 2"]} />;
export const PauseIcon = (p: P) => <Icon {...p} paths={["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M10 9v6", "M14 9v6"]} />;
export const MailIcon = (p: P) => <Icon {...p} paths={["M3 6h18v12H3z", "M3 7l9 6 9-6"]} />;
export const LogoutIcon = (p: P) => <Icon {...p} paths={["M15 4h4v16h-4", "M10 8l-4 4 4 4", "M6 12h10"]} />;
export const ChevronLeftIcon = (p: P) => <Icon {...p} paths="M15 6l-6 6 6 6" />;
export const ChevronRightIcon = (p: P) => <Icon {...p} paths="M9 6l6 6-6 6" />;
export const PanelIcon = (p: P) => <Icon {...p} paths={["M4 4h16v16H4z", "M9 4v16"]} />;
export const PlusIcon = (p: P) => <Icon {...p} paths={["M12 5v14", "M5 12h14"]} />;
export const CheckIcon = (p: P) => <Icon {...p} paths="M5 12.5l4.5 4.5L19 7.5" />;
export const ChatIcon = (p: P) => <Icon {...p} paths={["M4 5h16v11H9l-5 4z", "M8 9h8", "M8 12h5"]} />;
export const QuestionIcon = (p: P) => <Icon {...p} paths={["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6", "M12 17h.01"]} />;
export const NoteIcon = (p: P) => <Icon {...p} paths={["M6 3h9l4 4v14H6z", "M14 3v5h5", "M9 13h7", "M9 17h5"]} />;
export const GridIcon = (p: P) => <Icon {...p} paths={["M4 4h7v7H4z", "M13 4h7v7h-7z", "M4 13h7v7H4z", "M13 13h7v7h-7z"]} />;
export const PhoneIcon = (p: P) => <Icon {...p} paths={["M7 2h10v20H7z", "M11 18h2"]} />;
export const VideoIcon = (p: P) => <Icon {...p} paths={["M3 7h12v10H3z", "M15 10l6-3v10l-6-3"]} />;
export const DoorIcon = (p: P) => <Icon {...p} paths={["M5 21V3h11v18", "M3 21h18", "M13 12h.01"]} />;
export const AvatarSpaceIcon = (p: P) => <Icon {...p} paths={["M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M17 13a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z", "M2 20a6 6 0 0 1 12 0", "M14 20a4 4 0 0 1 8 0"]} />;
export const CloudIcon = (p: P) => <Icon {...p} paths="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.5 1.5A3.3 3.3 0 0 0 7 18z" />;
/** 会議室（自習室の中の部屋） */
export const BuildingIcon = (p: P) => <Icon {...p} paths={["M4 21V4h11v17", "M15 9h5v12", "M2 21h20", "M8 8h3", "M8 12h3", "M8 16h3"]} />;

// ── ルーム・ホワイトボード・自習室で使うアイコン（絵文字の代わり） ──
const SLASH = "M3 3l18 18";
const MIC = ["M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z", "M5 11a7 7 0 0 0 14 0", "M12 18v3"];
export const MicIcon = (p: P) => <Icon {...p} paths={MIC} />;
/** 線の形（24×24）。自習室のキャンバスに描くときも使う */
export const MIC_OFF_PATHS = [...MIC, SLASH];
export const MicOffIcon = (p: P) => <Icon {...p} paths={MIC_OFF_PATHS} />;
export const VideoOffIcon = (p: P) => <Icon {...p} paths={["M3 7h12v10H3z", "M15 10l6-3v10l-6-3", SLASH]} />;
export const ScreenIcon = (p: P) => <Icon {...p} paths={["M3 4h18v12H3z", "M8 20h8", "M12 16v4"]} />;
export const SmileIcon = (p: P) => <Icon {...p} paths={["M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z", "M8 14.5s1.5 2 4 2 4-2 4-2", "M9 9.5h.01", "M15 9.5h.01"]} />;
/** 話さない（音を出さない） */
export const QUIET_PATHS = ["M11 5 6 9H3v6h3l5 4V5z", "M22 9l-6 6", "M16 9l6 6"];
export const QuietIcon = (p: P) => <Icon {...p} paths={QUIET_PATHS} />;
export const MapIcon = (p: P) => <Icon {...p} paths={["M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z", "M9 4v14", "M15 6v14"]} />;
export const StarIcon = (p: P) => <Icon {...p} paths={["M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"]} />;
export const PaperclipIcon = (p: P) => <Icon {...p} paths={["M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1L13.3 4a3.4 3.4 0 0 1 4.8 4.8l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L15 7.1"]} />;
export const ShuffleIcon = (p: P) => <Icon {...p} paths={["M16 3h5v5", "M4 20 21 3", "M21 16v5h-5", "M15 15l6 6", "M4 4l5 5"]} />;
export const WarnIcon = (p: P) => <Icon {...p} paths={["M12 3.5 21.5 20h-19z", "M12 10v4.5", "M12 17.5h.01"]} />;
export const TrashIcon = (p: P) => <Icon {...p} paths={["M4 7h16", "M10 11v6", "M14 11v6", "M6 7l1 13h10l1-13", "M9 7V4h6v3"]} />;
export const UndoIcon = (p: P) => <Icon {...p} paths={["M9 14 4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 0 11H11"]} />;
export const ExpandIcon = (p: P) => <Icon {...p} paths={["M4 9V4h5", "M20 9V4h-5", "M4 15v5h5", "M20 15v5h-5"]} />;
export const ShrinkIcon = (p: P) => <Icon {...p} paths={["M9 4v5H4", "M15 4v5h5", "M9 20v-5H4", "M15 20v-5h5"]} />;
export const ImageIcon = (p: P) => <Icon {...p} paths={["M4 5h16v14H4z", "M4 16l5-5 4 4 2.5-2.5L20 17", "M16.5 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z"]} />;
export const PenIcon = EditIcon;
export const HighlighterIcon = (p: P) => <Icon {...p} paths={["M9 11 3.5 16.5V20h7l2-2", "M21 11.5 16.5 16a2 2 0 0 1-2.8 0l-4.7-4.7a2 2 0 0 1 0-2.8L13.5 4"]} />;
export const EraserIcon = (p: P) => <Icon {...p} paths={["M20 20H9l-5-5a2 2 0 0 1 0-2.8L12.2 4a2 2 0 0 1 2.8 0l4.2 4.2a2 2 0 0 1 0 2.8L10.5 20", "M7.5 9.5l7 7"]} />;
export const LineIcon = (p: P) => <Icon {...p} paths={["M5 19 19 5"]} />;
export const ArrowIcon = (p: P) => <Icon {...p} paths={["M5 19 19 5", "M9 5h10v10"]} />;
export const RectIcon = (p: P) => <Icon {...p} paths={["M4 6h16v12H4z"]} />;
export const EllipseIcon = (p: P) => <Icon {...p} paths={["M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0z"]} />;
export const TextIcon = (p: P) => <Icon {...p} paths={["M5 7V4h14v3", "M12 4v16", "M9 20h6"]} />;
/** 選択・移動 */
export const MoveIcon = (p: P) => <Icon {...p} paths={["M12 3v18", "M3 12h18", "M9 6l3-3 3 3", "M9 18l3 3 3-3", "M6 9l-3 3 3 3", "M18 9l3 3-3 3"]} />;
/** 自分の場所へ（照準） */
export const LocateIcon = (p: P) => <Icon {...p} paths={["M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M12 2v3", "M12 19v3", "M2 12h3", "M19 12h3"]} />;
/** スピーカー（音を鳴らす） */
export const SpeakerIcon = (p: P) => <Icon {...p} paths={["M4 9h4l5-4v14l-5-4H4z", "M16.5 8.5a5 5 0 0 1 0 7", "M19 6a8.5 8.5 0 0 1 0 12"]} />;
