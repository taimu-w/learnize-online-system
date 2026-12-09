/** 画面から届くメッセージの形を確かめる（形が違うものは捨てる） */
import { z } from "zod";
import { WbItemSchema, WbOpSchema, WB_MAX_PAGES } from "../../shared/whiteboard.js";
import { ROOM_CHAT_MAX_LENGTH, type ClientMsg } from "../../shared/realtime-types.js";

const Media = z.object({ mic: z.boolean(), cam: z.boolean(), screen: z.string().max(100).nullable() });

const Description = z.object({
  type: z.enum(["offer", "answer", "pranswer", "rollback"]),
  sdp: z.string().max(100_000).optional(),
});
const Candidate = z
  .object({
    candidate: z.string().max(2000),
    sdpMid: z.string().max(100).nullable().optional(),
    sdpMLineIndex: z.number().int().min(0).max(100).nullable().optional(),
    usernameFragment: z.string().max(200).nullable().optional(),
  })
  .nullable();

const Signal = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("description"), description: Description }),
  z.object({ kind: z.literal("candidate"), candidate: Candidate }),
]);

const Channel = z.union([z.literal("study"), z.string().regex(/^lesson:[A-Za-z0-9_-]{1,40}$/), z.string().regex(/^meeting:[A-Za-z0-9_-]{1,40}$/)]);

export const ClientMsgSchema = z.discriminatedUnion("t", [
  z.object({ t: z.literal("join"), channel: Channel, media: Media.optional() }),
  z.object({ t: z.literal("leave") }),
  z.object({ t: z.literal("ping") }),
  z.object({ t: z.literal("signal"), to: z.string().max(40), data: Signal }),
  z.object({ t: z.literal("media"), media: Media }),
  z.object({ t: z.literal("chat"), body: z.string().min(1).max(ROOM_CHAT_MAX_LENGTH) }),
  z.object({ t: z.literal("wb"), op: WbOpSchema }),
  z.object({ t: z.literal("wb-draft"), item: WbItemSchema.nullable() }),
  z.object({ t: z.literal("wb-goto"), page: z.number().int().min(0).max(WB_MAX_PAGES - 1) }),
  z.object({ t: z.literal("move"), x: z.number().finite(), y: z.number().finite() }),
  z.object({ t: z.literal("status"), quiet: z.boolean(), status: z.string().max(40) }),
  z.object({ t: z.literal("react"), emoji: z.string().min(1).max(16) }),
  z.object({ t: z.literal("relay"), seconds: z.number().finite().min(0).max(3600), bytes: z.number().finite().min(0).max(10_000_000_000) }),
]);

export function parseClientMsg(raw: string): ClientMsg | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const r = ClientMsgSchema.safeParse(json);
  return r.success ? (r.data as ClientMsg) : null;
}
