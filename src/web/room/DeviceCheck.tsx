/**
 * 音声・ビデオのテスト（2026-12-10、ユーザーの指示: 利用者が音声やビデオが正しく使えるか確かめられるように）。
 * 1. カメラ: 映像が出るか（カメラを選べる）
 * 2. マイク: 声を出すと音量のメーターが動くか、録音して聞き直す（マイクを選べる）
 * 3. スピーカー: テストの音を鳴らして聞こえるか（ブラウザが対応していればスピーカーを選べる）
 * 選んだカメラ・マイクは、ルーム・会議室・自習室でも使う（preferredDevice）。通信はしない（この端末の中だけ）
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { getLocalMedia, listDevices, preferredDevice, setPreferredDevice } from "../rtc/mesh";
import { DevicePicker, StreamVideo } from "./media-ui";
import { CheckIcon, MicIcon, SpeakerIcon, VideoIcon, WarnIcon } from "../icons";

/** 録音して聞き直す長さ（秒） */
const RECORD_SECONDS = 4;
/** 音量がこれを超えたら「マイクに音が入った」とみなす（0〜1） */
const HEARD_LEVEL = 0.12;

type AudioCtor = typeof AudioContext;
const audioCtor = (): AudioCtor | undefined => window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;

/** 3つの確認の結果（null はまだ） */
interface Results {
  camera: boolean | null;
  mic: boolean | null;
  speaker: boolean | null;
}

export function DeviceCheck({ dark = false }: { dark?: boolean }) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [camDevice, setCamDevice] = useState(() => preferredDevice("videoinput") ?? "");
  const [micDevice, setMicDevice] = useState(() => preferredDevice("audioinput") ?? "");
  const [results, setResults] = useState<Results>({ camera: null, mic: null, speaker: null });
  const [level, setLevel] = useState(0);

  // カメラ・マイクを取る（「テストをはじめる」の後。選び直したら取り直す）
  useEffect(() => {
    if (!started) return;
    let s: MediaStream | null = null;
    let cancelled = false;
    getLocalMedia({ audio: true, video: true }).then((r) => {
      if (cancelled) {
        r.stream.getTracks().forEach((t) => t.stop());
        return;
      }
      s = r.stream;
      setStream(r.stream);
      setErr(r.error);
      setResults((x) => ({
        ...x,
        camera: r.stream.getVideoTracks().length > 0 ? x.camera : false,
        mic: r.stream.getAudioTracks().length > 0 ? x.mic : false,
      }));
    });
    return () => {
      cancelled = true;
      s?.getTracks().forEach((t) => t.stop());
    };
  }, [started, camDevice, micDevice]);

  // マイクの音量
  const audioId = stream?.getAudioTracks()[0]?.id ?? "";
  useEffect(() => {
    if (!stream || !audioId) return;
    const AC = audioCtor();
    if (!AC) return;
    const ctx = new AC();
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(an);
    const buf = new Uint8Array(an.fftSize);
    const timer = window.setInterval(() => {
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += (v - 128) ** 2;
      const l = Math.min(1, Math.sqrt(sum / buf.length) / 40);
      setLevel(l);
      if (l > HEARD_LEVEL) setResults((x) => (x.mic ? x : { ...x, mic: true }));
    }, 100);
    return () => {
      clearInterval(timer);
      ctx.close().catch(() => {});
    };
  }, [stream, audioId]);

  const hasVideo = !!stream && stream.getVideoTracks().length > 0;
  const box = dark ? "bg-slate-800 text-slate-100" : "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200";
  const sub = dark ? "text-slate-400" : "text-slate-500";

  if (!started)
    return (
      <div className={`rounded-2xl p-4 ${box}`}>
        <p className="text-sm">カメラ・マイク・スピーカーが使えるか確かめます。ブラウザに「カメラとマイクを使ってよいか」と聞かれたら「許可」を押してください。</p>
        <p className={`mt-1 text-xs ${sub}`}>映像や声はどこにも送りません（この端末の中だけで確かめます）。</p>
        <button type="button" onClick={() => setStarted(true)} className="mt-3 w-full rounded-xl bg-sky-600 px-4 py-3 font-bold text-white hover:bg-sky-700">
          テストをはじめる
        </button>
      </div>
    );

  return (
    <div className="space-y-3">
      {err && (
        <div className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
          <p className="font-semibold">{err}</p>
          <ul className="mt-1 list-disc pl-5 text-xs">
            <li>アドレスバーの左のマーク（鍵など）から、カメラ・マイクを「許可」にして、ページを読み込み直してください</li>
            <li>ほかのアプリ（Zoom など）がカメラ・マイクを使っていると使えないことがあります。閉じてからもう一度</li>
            <li>iPhone・iPad は Safari、Android は Chrome で開いてください</li>
          </ul>
        </div>
      )}

      <Step icon={<VideoIcon />} title="1. カメラ" ok={results.camera} box={box}>
        <div className="relative aspect-video overflow-hidden rounded-xl bg-slate-800">
          {hasVideo ? <StreamVideo stream={stream} mirror className="h-full w-full" /> : <div className="flex h-full items-center justify-center text-sm text-slate-400">カメラの映像がありません</div>}
        </div>
        <DevicePicker kind="videoinput" value={camDevice} refreshKey={stream} light={!dark} onChange={(id) => { setPreferredDevice("videoinput", id || null); setCamDevice(id); }} />
        {hasVideo && <YesNo question="自分が映っていますか？" value={results.camera} onAnswer={(v) => setResults((x) => ({ ...x, camera: v }))} dark={dark} />}
      </Step>

      <Step icon={<MicIcon />} title="2. マイク" ok={results.mic} box={box}>
        <p className={`text-xs ${sub}`}>声を出してみてください。緑のメーターが動けば、マイクに音が入っています。</p>
        <div className="flex items-center gap-2 text-xs" aria-label="マイクの音の大きさ">
          <span className="w-10 shrink-0">音量</span>
          <div className={`h-3 flex-1 overflow-hidden rounded-full ${dark ? "bg-slate-700" : "bg-slate-200"}`}>
            <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-100" style={{ width: `${Math.round(level * 100)}%` }} />
          </div>
        </div>
        <DevicePicker kind="audioinput" value={micDevice} refreshKey={stream} light={!dark} onChange={(id) => { setPreferredDevice("audioinput", id || null); setMicDevice(id); }} />
        <Recorder stream={stream} dark={dark} />
      </Step>

      <Step icon={<SpeakerIcon />} title="3. スピーカー・イヤホン" ok={results.speaker} box={box}>
        <SpeakerTest dark={dark} />
        <YesNo question="テストの音が聞こえましたか？" value={results.speaker} onAnswer={(v) => setResults((x) => ({ ...x, speaker: v }))} dark={dark} />
        {results.speaker === false && <p className="text-xs text-amber-700">音量が0になっていないか、イヤホン・スピーカーがつながっているか、ほかのスピーカーを選んでいないか確かめてください。</p>}
      </Step>

      <Summary results={results} dark={dark} />
    </div>
  );
}

function Step({ icon, title, ok, box, children }: { icon: ReactNode; title: string; ok: boolean | null; box: string; children: ReactNode }) {
  return (
    <section className={`space-y-2 rounded-2xl p-4 ${box}`}>
      <h3 className="flex items-center gap-2 font-bold">
        <span className="text-lg">{icon}</span>
        {title}
        {ok === true && (
          <span className="ml-auto flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">
            <CheckIcon />
            使えます
          </span>
        )}
        {ok === false && (
          <span className="ml-auto flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
            <WarnIcon />
            確かめてください
          </span>
        )}
      </h3>
      {children}
    </section>
  );
}

function YesNo({ question, value, onAnswer, dark }: { question: string; value: boolean | null; onAnswer: (v: boolean) => void; dark: boolean }) {
  const btn = (on: boolean) => `rounded-lg px-3 py-1.5 text-sm font-semibold ring-1 ${on ? "bg-sky-600 text-white ring-sky-600" : dark ? "bg-slate-700 text-slate-100 ring-slate-600" : "bg-white text-slate-700 ring-slate-300"}`;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span>{question}</span>
      <button type="button" className={btn(value === true)} onClick={() => onAnswer(true)}>
        はい
      </button>
      <button type="button" className={btn(value === false)} onClick={() => onAnswer(false)}>
        いいえ
      </button>
    </div>
  );
}

/** 録音して聞き直す（自分の声がどう聞こえるか） */
function Recorder({ stream, dark }: { stream: MediaStream | null; dark: boolean }) {
  const [state, setState] = useState<"idle" | "recording" | "done">("idle");
  const [url, setUrl] = useState<string | null>(null);
  const [left, setLeft] = useState(0);
  const audio = stream?.getAudioTracks() ?? [];
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  if (typeof MediaRecorder === "undefined" || audio.length === 0) return null;
  const record = () => {
    const chunks: Blob[] = [];
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(new MediaStream(audio));
    } catch {
      return;
    }
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
      setUrl(URL.createObjectURL(blob));
      setState("done");
    };
    rec.start();
    setState("recording");
    setLeft(RECORD_SECONDS);
    let n = RECORD_SECONDS;
    const t = window.setInterval(() => {
      n -= 1;
      setLeft(n);
      if (n <= 0) {
        clearInterval(t);
        if (rec.state !== "inactive") rec.stop();
      }
    }, 1000);
  };
  return (
    <div className={`rounded-xl p-2 ${dark ? "bg-slate-900/50" : "bg-slate-50"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={state === "recording"} onClick={record} className="rounded-lg bg-rose-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60">
          {state === "recording" ? `録音中…あと${left}秒` : state === "done" ? "もう一度録音する" : `${RECORD_SECONDS}秒録音して聞く`}
        </button>
        {state === "idle" && <span className={`text-xs ${dark ? "text-slate-400" : "text-slate-500"}`}>何か話してから、聞き直してみましょう</span>}
      </div>
      {url && state === "done" && <audio key={url} src={url} controls autoPlay className="mt-2 w-full" />}
    </div>
  );
}

/** テストの音（ドミソのチャイム）を鳴らす。対応していればスピーカーを選べる */
function SpeakerTest({ dark }: { dark: boolean }) {
  const [outputs, setOutputs] = useState<{ id: string; label: string }[]>([]);
  const [sink, setSink] = useState("");
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const canPickOutput = typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;
  useEffect(() => {
    if (!canPickOutput) return;
    listDevices("audiooutput")
      .then(setOutputs)
      .catch(() => undefined);
  }, [canPickOutput]);

  const play = async () => {
    const AC = audioCtor();
    if (!AC) return;
    setPlaying(true);
    const ctx = new AC();
    const dest = ctx.createMediaStreamDestination();
    // スピーカーを選んだときは <audio> から出す（setSinkId）。選ばなければそのまま出す
    const useElement = canPickOutput && !!sink && !!audioRef.current;
    const out: AudioNode = useElement ? dest : ctx.destination;
    if (useElement) {
      const el = audioRef.current!;
      el.srcObject = dest.stream;
      await (el as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> }).setSinkId(sink).catch(() => undefined);
      await el.play().catch(() => undefined);
    }
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      const t0 = ctx.currentTime + i * 0.28;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.25, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.6);
      o.connect(g).connect(out);
      o.start(t0);
      o.stop(t0 + 0.65);
    });
    window.setTimeout(() => {
      ctx.close().catch(() => {});
      setPlaying(false);
    }, notes.length * 280 + 700);
  };

  return (
    <div className="space-y-2">
      <button type="button" disabled={playing} onClick={() => void play()} className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-60">
        <SpeakerIcon />
        {playing ? "鳴らしています…" : "テストの音を鳴らす"}
      </button>
      {canPickOutput && outputs.length >= 2 && (
        <label className={`flex items-center gap-2 text-sm ${dark ? "text-slate-300" : "text-slate-700"}`}>
          <span className="w-16 shrink-0">スピーカー</span>
          <select className={`min-w-0 flex-1 rounded-lg px-2 py-1.5 ${dark ? "bg-slate-700 text-slate-100" : "border border-slate-300 bg-white"}`} value={sink} onChange={(e) => setSink(e.target.value)}>
            <option value="">いつもの（自動）</option>
            {outputs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <audio ref={audioRef} className="hidden" />
    </div>
  );
}

function Summary({ results, dark }: { results: Results; dark: boolean }) {
  const all = [results.camera, results.mic, results.speaker];
  if (all.some((v) => v === null)) return <p className={`text-center text-xs ${dark ? "text-slate-400" : "text-slate-500"}`}>3つとも確かめると、ここに結果が出ます</p>;
  if (all.every((v) => v === true))
    return <p className="rounded-xl bg-emerald-50 px-3 py-3 text-center font-bold text-emerald-700 ring-1 ring-emerald-200">カメラ・マイク・スピーカーは使えます</p>;
  return (
    <p className="rounded-xl bg-amber-50 px-3 py-3 text-center text-sm text-amber-900 ring-1 ring-amber-200">
      うまくいかないところがあります。上の説明を見て直すか、講師・管理者に相談してください（チャットでも聞けます）
    </p>
  );
}
