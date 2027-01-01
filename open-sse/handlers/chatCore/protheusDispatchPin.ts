// Opt-in guard for a dedicated Protheus inference instance. It applies to every
// provider execution on that instance, including retries and fallback legs.
export function assertProtheusDispatchPin(
  target: { provider: string; model: string; connectionId: string | null | undefined; body: unknown },
  env: Record<string, string | undefined> = process.env
): void {
  if (env.PROTHEUS_PINNED_DISPATCH !== "1") return;
  const provider = env.PROTHEUS_PINNED_PROVIDER;
  const model = env.PROTHEUS_PINNED_MODEL;
  const connection = env.PROTHEUS_PINNED_CONNECTION;
  const wireModel = env.PROTHEUS_PINNED_WIRE_MODEL || model;
  const body = target.body && typeof target.body === "object" ? target.body as Record<string, unknown> : null;
  const configured = Boolean(provider && model && connection && wireModel && body);
  if (!configured || !matchesProtheusTarget(target, provider, model, connection, wireModel)) {
    throw new Error("Protheus dispatch target is not authorized");
  }
}

function matchesProtheusTarget(
  target: { provider: string; model: string; connectionId: string | null | undefined; body: unknown },
  provider: string | undefined, model: string | undefined, connection: string | undefined,
  wireModel: string | undefined
) {
  const body = target.body as Record<string, unknown>;
  return target.provider === provider && target.model === model && target.connectionId === connection &&
    (body.model === undefined || body.model === wireModel);
}
