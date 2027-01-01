import { createHash, timingSafeEqual } from "node:crypto";

function authorizedDestination(provider: string, url: string, init: RequestInit) {
  return provider === "groq" && url === "https://api.groq.com/openai/v1/chat/completions" &&
    init.method?.toUpperCase() === "POST" && typeof init.body === "string";
}

function authorizedCredential(init: RequestInit, fingerprint: string | undefined) {
  if (!fingerprint || !/^[a-f0-9]{64}$/.test(fingerprint)) return false;
  const key = new Headers(init.headers).get("authorization")?.match(/^Bearer ([^\s]+)$/)?.[1];
  if (!key) return false;
  const actual = createHash("sha256").update(key).digest();
  return timingSafeEqual(actual, Buffer.from(fingerprint, "hex"));
}

function authorizedBody(init: RequestInit, model: string | undefined) {
  if (!model) return false;
  try {
    const payload: unknown = JSON.parse(init.body as string);
    return !!payload && typeof payload === "object" && (payload as Record<string, unknown>).model === model;
  } catch { return false; }
}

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
  const configured = env.PROTHEUS_PINNED_PROVIDER === "groq" && !!env.PROTHEUS_PINNED_CONNECTION;
  if (!configured || !authorizedDestination(provider, url, init) ||
      !authorizedBody(init, model) || !authorizedCredential(init, env.PROTHEUS_PINNED_KEY_SHA256))
    throw new Error("Protheus outbound request is not authorized");
  return { ...init, redirect: "error" };
}
