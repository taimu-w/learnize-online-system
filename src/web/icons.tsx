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
