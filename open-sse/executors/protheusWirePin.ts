import { createHash, timingSafeEqual } from "node:crypto";

// A dedicated Groq deployment may send only this endpoint and one configured
// model and credential. Other deployments retain their existing behavior.
export function assertProtheusWirePin(
  provider: string,
  url: string,
  init: RequestInit,
  env: Record<string, string | undefined> = process.env
): RequestInit {
  if (env.PROTHEUS_PINNED_DISPATCH !== "1") return init;
  const model = env.PROTHEUS_PINNED_WIRE_MODEL || env.PROTHEUS_PINNED_MODEL;
  const fingerprint = env.PROTHEUS_PINNED_KEY_SHA256;
  const deny = () => { throw new Error("Protheus outbound request is not authorized"); };
  if (provider !== "groq" || env.PROTHEUS_PINNED_PROVIDER !== "groq" ||
      !env.PROTHEUS_PINNED_CONNECTION || !model || !fingerprint ||
      !/^[a-f0-9]{64}$/.test(fingerprint) ||
      url !== "https://api.groq.com/openai/v1/chat/completions" ||
      init.method?.toUpperCase() !== "POST" || typeof init.body !== "string") return deny();
  let payload: unknown;
  try { payload = JSON.parse(init.body); } catch { return deny(); }
  if (!payload || typeof payload !== "object" || (payload as Record<string, unknown>).model !== model) return deny();
  const authorization = new Headers(init.headers).get("authorization");
  const key = authorization?.match(/^Bearer ([^\s]+)$/)?.[1];
  if (!key) return deny();
  const actual = createHash("sha256").update(key).digest();
  if (!timingSafeEqual(actual, Buffer.from(fingerprint, "hex"))) return deny();
  return { ...init, redirect: "error" };
}
