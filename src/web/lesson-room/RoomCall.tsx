/**
 * リフレクションのルーム・自習室の会議室の中の画面（会議室は画面共有がだれでもでき、1人の利用時間の残りを出す）。
 * 上の帯（時間・管理者の入室・接続）、お知らせ（前の授業が延びた・次の生徒が待っている）、
 * 大きく出すもの（ホワイトボード・ビデオ・画面共有）、ビデオの列、チャット、下のボタン。接続は useLessonCall.ts
 */
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../auth";
import { canShareScreen } from "../rtc/mesh";
import { ControlButton, LESSON_REACTIONS, ReactionPicker, StreamAudio, StreamVideo, useSpeaking, VideoTile } from "../room/media-ui";
import { Whiteboard } from "../room/Whiteboard";
import type { ChannelKey, LessonFlow, LessonRoomInfo, MeetingRoomInfo } from "../../shared/realtime-types";
import type { Role } from "../../shared/roles";
import { personName } from "../../shared/names";
import { jstHHMM, MINUTE_MS } from "../../shared/time";
import { useLessonCall } from "./useLessonCall";
import { RoomChat } from "./RoomChat";
import { ChatIcon, DoorIcon, MicIcon, MicOffIcon, ScreenIcon, ShrinkIcon, VideoIcon, VideoOffIcon } from "../icons";

/** 残り時間の表示を直す間隔 */
const CLOCK_TICK_MS = 15_000;

/**
 * 遅れて始まったら（前の授業が延びたなど）、終わりもその分ずらして表示する。
 * 戻り値: 遅れ（分）、ずらした終わりの時刻、上の帯に出す残り時間
 */
export function callTimes(info: LessonRoomInfo | null, flow: LessonFlow | null, now: number) {
  const delayMs = info && flow?.startedAt ? Math.max(0, new Date(flow.startedAt).getTime() - new Date(info.startAt).getTime()) : 0;
  const delayMin = Math.floor(delayMs / MINUTE_MS);
  const endAt = info ? new Date(info.endAt).getTime() + delayMin * MINUTE_MS : null;
  const timeLabel = endAt === null ? "" : now < endAt ? `あと${Math.ceil((endAt - now) / MINUTE_MS)}分` : `終了時刻を${Math.floor((now - endAt) / MINUTE_MS)}分過ぎています`;
  return { delayMin, endAt, timeLabel };
}

/** 会議室: 自分が使える残りの時間の表示 */
export function meetingTimes(meeting: MeetingRoomInfo | null, now: number) {
  if (!meeting) return { endAt: null, timeLabel: "", soon: false };
  const endAt = new Date(meeting.myEndsAt).getTime();
  const left = Math.max(0, endAt - now);
  return { endAt, timeLabel: `あと${Math.ceil(left / MINUTE_MS)}分`, soon: left <= 5 * MINUTE_MS };
}

export function RoomCall({ channel, role, initial, onEnd }: { channel: ChannelKey; role: Role; initial: { mic: boolean; cam: boolean }; onEnd: (reason: string) => void }) {
  const { me } = useAuth();
  const isMeeting = channel.startsWith("meeting:");
  const myName = me ? personName({ ...me, role }) : "";
  const {
    socketRef,
    status,
    selfId,
    peers,
    remotes,
    info,
    meeting,
    flow,
    board,
    drafts,
    page,
    setPage,
    chat,
    chatOpen,
    setChatOpen,
    unread,
    setUnread,
    mic,
    cam,
    screen,
    localStream,
    mode,
    setMode,
    notice,
    setNotice,
    reactions,
    toggleMic,
    toggleCam,
    toggleScreen,
    sendOp,
    sendDraft,
  } = useLessonCall(channel, initial, onEnd);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(t);
  }, []);
  // 入室の情報が届いたら、残り時間の表示をすぐ直す
  useEffect(() => setNow(Date.now()), [meeting, info]);

  // ホワイトボードを画面いっぱいに大きく出す（ビデオ・ボタンを隠す）。元の表示も残す
  const [boardLarge, setBoardLarge] = useState(false);
  const [largeVideos, setLargeVideos] = useState(true);
  useEffect(() => {
    if (mode !== "board") setBoardLarge(false);
  }, [mode]);
  // 大きく表示をやめたら、ブラウザの全画面もやめる
  useEffect(() => {
    if (!boardLarge && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }, [boardLarge]);
  const canFullscreen = typeof document !== "undefined" && !!document.documentElement.requestFullscreen;
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  };

  const place = isMeeting ? "会議室" : "ルーム";
  const leave = () => {
    if (!confirm(`${place}から退室しますか？`)) return;
    onEnd(`${place}から退室しました`);
  };

  // 相手のメディア（カメラ・画面共有）
  const tiles = peers.map((p) => {
    const r = remotes.find((x) => x.peerId === p.id);
    const streams = r ? [...r.streams.values()] : [];
    const camStream = streams.find((s) => s.id !== p.media.screen) ?? null;
    const screenStream = p.media.screen ? (r?.streams.get(p.media.screen) ?? null) : null;
    return { peer: p, camStream, screenStream, state: r?.state };
  });
  const remoteScreen = tiles.find((t) => t.screenStream)?.screenStream ?? null;
  const shownScreen = screen ?? remoteScreen;
  const speaking = useSpeaking(useMemo(() => [{ id: "self", stream: localStream }, ...tiles.map((t) => ({ id: t.peer.id, stream: t.camStream }))], [localStream, tiles.map((t) => `${t.peer.id}:${t.camStream?.id}`).join(",")])); // eslint-disable-line react-hooks/exhaustive-deps
  const adminInside = peers.some((p) => p.role === "ADMIN");

  const lessonTimes = callTimes(info, flow, now);
  const mt = meetingTimes(meeting, now);
  const { delayMin } = lessonTimes;
  const endAt = isMeeting ? mt.endAt : lessonTimes.endAt;
  const timeLabel = isMeeting ? mt.timeLabel : lessonTimes.timeLabel;
  // 会議室: 使える時間になったら出る（サーバーも出すが、見回りの間隔の分だけ遅れるため）
  useEffect(() => {
    if (!meeting) return;
    const ms = new Date(meeting.myEndsAt).getTime() - Date.now();
    const t = setTimeout(() => onEnd(`会議室の利用時間（${meeting.minutes}分）になりました。おつかれさまでした`), Math.max(0, ms));
    return () => clearTimeout(t);
  }, [meeting, onEnd]);
  const title = isMeeting
    ? (meeting?.name ?? "会議室")
    : info
      ? `${jstHHMM(info.startAt)}〜${jstHHMM(info.endAt)} ${info.subjectName}`
      : "リフレクションのルーム";
  const subtitle = isMeeting
    ? meeting
      ? `自習室の会議室（${meeting.maxPeople}人まで・1人${meeting.minutes}分まで）`
      : ""
    : info
      ? `講師 ${info.teacherName}　生徒 ${info.studentName}`
      : "";
  const late = endAt !== null && (isMeeting ? mt.soon : now >= endAt);
  const teacherHere = role === "TEACHER" || peers.some((p) => p.role === "TEACHER");

  const videoGrid = (big: boolean) => (
    <div className={big ? "grid h-full auto-rows-fr gap-2 sm:grid-cols-2" : "flex gap-2 overflow-x-auto lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden"}>
      {tiles.map((t) => (
        <VideoTile
          key={t.peer.id}
          stream={t.camStream}
          name={t.peer.name}
          role={t.peer.role}
          cam={t.peer.media.cam}
          mic={t.peer.media.mic}
          state={t.state}
          speaking={speaking.has(t.peer.id)}
          className={big ? "min-h-40" : "aspect-video w-40 shrink-0 lg:w-full"}
        />
      ))}
      <VideoTile stream={localStream} name={myName} role={role} cam={cam} mic={mic} self speaking={speaking.has("self")} className={big ? "min-h-40" : "aspect-video w-40 shrink-0 lg:w-full"} />
    </div>
  );

  return (
    <div className="flex h-[100dvh] flex-col bg-slate-900 text-white">
      {/* 相手の音声 */}
      {tiles.map((t) => (
        <StreamAudio key={t.peer.id} stream={t.camStream} />
      ))}

      <header className="flex items-center gap-2 border-b border-slate-800 px-3 py-2 text-sm">
        <div className="min-w-0 flex-1">
          <div className="truncate font-bold">
            {title}
            {!isMeeting && delayMin > 0 && endAt !== null && <span className="ml-1 text-xs font-normal text-amber-200">（{delayMin}分遅れて開始 → {jstHHMM(new Date(endAt).toISOString())}まで）</span>}
          </div>
          <div className="truncate text-xs text-slate-400">{subtitle}</div>
        </div>
        {timeLabel && <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${late ? "bg-amber-500/30 text-amber-100" : "bg-slate-700"}`}>{timeLabel}</span>}
        {!isMeeting && adminInside && <span className="shrink-0 rounded-full bg-violet-600 px-2 py-0.5 text-xs font-semibold">管理者が入室しています</span>}
        {status !== "open" && <span className="shrink-0 rounded-full bg-amber-600 px-2 py-0.5 text-xs">{status === "reconnecting" ? "つなぎ直しています…" : "接続中…"}</span>}
      </header>

      {flow?.teacherElsewhere && !teacherHere && (
        <div className="bg-amber-700/80 px-3 py-1.5 text-sm">
          講師は前の授業（{jstHHMM(flow.teacherElsewhere.startAt)}〜）が延びています。もう少しお待ちください。遅れて始まった分、終わりの時刻もずらします
        </div>
      )}
      {role === "TEACHER" && flow?.nextWaiting && (
        <div className="bg-sky-800/90 px-3 py-1.5 text-sm">
          次の授業（{jstHHMM(flow.nextWaiting.startAt)} {flow.nextWaiting.subjectName} {flow.nextWaiting.studentName}）の生徒がルームで待っています
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 bg-sky-900/80 px-3 py-1.5 text-sm">
          <span className="flex-1">{notice}</span>
          <button type="button" className="text-xs text-sky-200" onClick={() => setNotice(null)}>
            閉じる
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 lg:flex-row">
        {/* 大きく出すもの */}
        <main className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="flex gap-1 text-xs">
            {(
              [
                ["board", "ホワイトボード"],
                ["video", "ビデオ"],
                ...(shownScreen ? [["screen", "画面共有"] as const] : []),
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`rounded-full px-3 py-1 font-semibold ${mode === m ? "bg-white text-slate-900" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative min-h-0 flex-1">
            {mode === "board" && (
              // 大きく表示のときは、同じボードを画面いっぱいに広げる（道具や「戻す」の記録をそのまま使うため、作り直さない）
              <div className={boardLarge ? "fixed inset-0 z-40 flex flex-col gap-1 bg-slate-100 p-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] text-slate-900" : "flex h-full flex-col text-slate-900"}>
                {boardLarge && (
                  <div className="flex items-center gap-1.5 px-1 text-xs">
                    <span className="min-w-0 flex-1 truncate font-semibold text-slate-700">
                      {info || meeting ? title : "ホワイトボード"}
                      {timeLabel && <span className="ml-2 font-normal text-slate-500">{timeLabel}</span>}
                    </span>
                    {status !== "open" && <span className="shrink-0 rounded-full bg-amber-500 px-2 py-0.5 text-white">{status === "reconnecting" ? "つなぎ直しています…" : "接続中…"}</span>}
                    <button type="button" onClick={toggleMic} className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 font-semibold ${mic ? "bg-white ring-1 ring-slate-300" : "bg-red-600 text-white"}`}>
                      {mic ? <MicIcon /> : <MicOffIcon />}
                      {mic ? "マイク" : "ミュート中"}
                    </button>
                    <button type="button" onClick={() => setLargeVideos(!largeVideos)} className="shrink-0 rounded-full bg-white px-2.5 py-1 ring-1 ring-slate-300">
                      {largeVideos ? "ビデオを隠す" : "ビデオを出す"}
                    </button>
                    {canFullscreen && (
                      <button type="button" onClick={toggleFullscreen} className="hidden shrink-0 rounded-full bg-white px-2.5 py-1 ring-1 ring-slate-300 sm:block" title="ブラウザの枠も隠す（Esc で戻る）">
                        全画面
                      </button>
                    )}
                    <button type="button" onClick={() => setBoardLarge(false)} className="shrink-0 rounded-full bg-slate-800 px-2.5 py-1 font-semibold text-white">
                      <ShrinkIcon className="inline align-[-2px]" /> 元の表示{unread > 0 && <span className="ml-1 rounded-full bg-red-500 px-1.5">チャット {unread}</span>}
                    </button>
                  </div>
                )}
                <div className="relative min-h-0 flex-1">
                  <Whiteboard
                  board={board}
                  page={Math.min(page, board.pages - 1)}
                  onPage={setPage}
                  onOp={sendOp}
                  onDraft={sendDraft}
                  drafts={drafts}
                  selfId={selfId || "me"}
                  canLead={isMeeting || role !== "STUDENT"}
                  onLead={(p) => socketRef.current?.send({ t: "wb-goto", page: p })}
                  large={boardLarge}
                  onToggleLarge={() => setBoardLarge(true)}
                  />
                  {/* 大きく表示のときのビデオ（右下に小さく） */}
                  {boardLarge && largeVideos && (
                    <div className="pointer-events-none absolute bottom-2 right-2 z-20 flex w-28 flex-col gap-1 sm:w-36">
                      {tiles.map((t) => (
                        <VideoTile key={t.peer.id} stream={t.camStream} name={t.peer.name} role={t.peer.role} cam={t.peer.media.cam} mic={t.peer.media.mic} state={t.state} speaking={speaking.has(t.peer.id)} className="aspect-video w-full shadow-lg" />
                      ))}
                      <VideoTile stream={localStream} name={myName} role={role} cam={cam} mic={mic} self speaking={speaking.has("self")} className="aspect-video w-full shadow-lg" />
                    </div>
                  )}
                </div>
              </div>
            )}
            {mode === "video" && videoGrid(true)}
            {mode === "screen" &&
              (shownScreen ? (
                <div className="flex h-full flex-col">
                  <StreamVideo stream={shownScreen} contain className="h-full w-full rounded-xl bg-black" />
                  {screen && <p className="mt-1 text-center text-xs text-slate-400">あなたの画面を共有しています</p>}
                </div>
              ) : (
                <p className="p-8 text-center text-slate-400">画面共有はありません</p>
              ))}
          </div>
        </main>

        {/* ビデオの列（ビデオを大きく出していないとき） */}
        {mode !== "video" && <aside className="shrink-0 lg:w-56">{videoGrid(false)}</aside>}

        {/* チャット */}
        {chatOpen && (
          <RoomChat
            messages={chat}
            onSend={(body) => socketRef.current?.send({ t: "chat", body })}
            onClose={() => setChatOpen(false)}
          />
        )}
      </div>

      {/* リアクション */}
      <div className="pointer-events-none fixed bottom-24 left-4 z-30 flex flex-col items-start gap-1">
        {reactions.map((r) => (
          <span key={r.id} className="reaction-float flex items-center gap-2 rounded-full bg-slate-800/90 py-1 pl-2 pr-3">
            <span className="text-3xl leading-none">{r.emoji}</span>
            <span className="text-sm text-slate-200">{r.name}</span>
          </span>
        ))}
      </div>

      <footer className="flex items-center justify-center gap-1.5 border-t border-slate-800 px-2 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
        <ControlButton on={mic} onClick={toggleMic} label={mic ? "マイク" : "ミュート中"}>
          {mic ? <MicIcon /> : <MicOffIcon />}
        </ControlButton>
        <ControlButton on={cam} onClick={() => void toggleCam()} label={cam ? "カメラ" : "カメラ オフ"}>
          {cam ? <VideoIcon /> : <VideoOffIcon />}
        </ControlButton>
        {(isMeeting || role === "TEACHER") && canShareScreen() && (
          <ControlButton on={!!screen} onClick={() => void toggleScreen()} label={screen ? "共有をやめる" : "画面共有"}>
            <ScreenIcon />
          </ControlButton>
        )}
        <ControlButton
          on={chatOpen}
          onClick={() => {
            setChatOpen(!chatOpen);
            setUnread(0);
          }}
          label="チャット"
          badge={chatOpen ? 0 : unread}
        >
          <ChatIcon />
        </ControlButton>
        <ReactionPicker options={LESSON_REACTIONS} emoji onPick={(e) => socketRef.current?.send({ t: "react", emoji: e })} />
        <ControlButton danger onClick={leave} label="退室">
          <DoorIcon />
        </ControlButton>
      </footer>
    </div>
  );
}
