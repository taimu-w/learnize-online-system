/**
 * ルームに入る前の、カメラ・マイクの確認（映像・マイクの音の大きさ・使う機器を選ぶ）。
 * 選んだ機器は次からも使う（preferredDevice）
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getLocalMedia, preferredDevice, setPreferredDevice } from "../rtc/mesh";
import { ControlButton, DevicePicker, MicMeter, StreamVideo } from "../room/media-ui";
import { MicIcon, MicOffIcon, VideoIcon, VideoOffIcon } from "../icons";

/** 入る前のカメラ・マイクの確認 */
export function Preview({ mic, cam, onMic, onCam }: { mic: boolean; cam: boolean; onMic: (v: boolean) => void; onCam: (v: boolean) => void }) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [camDevice, setCamDevice] = useState(() => preferredDevice("videoinput") ?? "");
  const [micDevice, setMicDevice] = useState(() => preferredDevice("audioinput") ?? "");
  useEffect(() => {
    let s: MediaStream | null = null;
    let cancelled = false;
    if (!cam && !mic) {
      setStream(null);
      setErr(null);
      return;
    }
    getLocalMedia({ audio: mic, video: cam }).then((r) => {
      if (cancelled) {
        r.stream.getTracks().forEach((t) => t.stop());
        return;
      }
      s = r.stream;
      setStream(r.stream);
      setErr(r.error);
    });
    return () => {
      cancelled = true;
      s?.getTracks().forEach((t) => t.stop());
    };
  }, [cam, mic, camDevice, micDevice]);
  return (
    <div className="space-y-2">
      <div className="relative aspect-video overflow-hidden rounded-2xl bg-slate-800">
        {cam && stream && stream.getVideoTracks().length > 0 ? (
          <StreamVideo stream={stream} mirror className="h-full w-full" />
        ) : (
          <div className="flex h-full items-center justify-center text-slate-400">カメラは切れています</div>
        )}
      </div>
      {err && <p className="text-sm text-amber-300">{err}</p>}
      <div className="flex justify-center gap-2">
        <ControlButton on={mic} onClick={() => onMic(!mic)} label={mic ? "マイク オン" : "マイク オフ"}>
          {mic ? <MicIcon /> : <MicOffIcon />}
        </ControlButton>
        <ControlButton on={cam} onClick={() => onCam(!cam)} label={cam ? "カメラ オン" : "カメラ オフ"}>
          {cam ? <VideoIcon /> : <VideoOffIcon />}
        </ControlButton>
      </div>
      {mic && <MicMeter stream={stream} />}
      <DevicePicker kind="videoinput" value={camDevice} refreshKey={stream} onChange={(id) => { setPreferredDevice("videoinput", id || null); setCamDevice(id); }} />
      <DevicePicker kind="audioinput" value={micDevice} refreshKey={stream} onChange={(id) => { setPreferredDevice("audioinput", id || null); setMicDevice(id); }} />
      <Link to="/device-check" className="block text-center text-xs text-sky-300 underline hover:text-sky-200">
        音声・ビデオのテスト（スピーカー・録音して聞き直す）
      </Link>
    </div>
  );
}
