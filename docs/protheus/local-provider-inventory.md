# Local provider activation inventory

## Scope

The first activation candidate is the existing local Ollama service. This avoids
new subscriptions, hosted inference and third-party account pooling. It uses
local compute and electricity and has no provider per-token charge. It is not
a verified shared cloud inference offering.

| Candidate | Authentication and capacity | Decision |
| --- | --- | --- |
| Ollama, local | Loopback service on the owner's machine; installed Qwen 2.5 0.5B and Qwen 3.5 4B were inspected with `ollama show --license` and report Apache 2.0. No hosted quota or renewal period applies. Capacity is limited by hardware and local availability. | Local evaluation only. Keep service private. Verify each installed model's license separately. |
| GroqCloud | API key and organization limits required. Rate limits vary by model and account. No authorized credential or verified quota was available. | Disabled. Verify the applicable services agreement and actual account limits before considering shared access. |
| Gemini API | Account key and project-specific limits required. Free and paid tiers have different data-use and regional conditions. | Disabled. Verify applicable terms, region, retention and quota first. |
| OpenRouter | API credential required. Free model availability and limits can change. | Disabled. Verify redistribution rights, cost classification and actual quota first. |

References: [Ollama API](https://docs.ollama.com/quickstart),
[Ollama metrics](https://docs.ollama.com/metrics),
[Groq limits](https://console.groq.com/docs/rate-limits),
[Groq billing](https://console.groq.com/docs/billing-faqs),
[Groq services agreement](https://console.groq.com/docs/legal/services-agreement),
[Gemini terms](https://ai.google.dev/gemini-api/terms),
[OpenRouter terms](https://openrouter.ai/terms) and
[free router documentation](https://openrouter.ai/docs/guides/routing/routers/free-router).

## Local verification

The local OpenAI-compatible endpoint returned a streamed response for
`qwen3.5:4b` with usage included. One small direct request returned
`{"sum":5}` with 25 input and 6 output tokens, approximately 3.6 seconds to
first token and 3.8 seconds total. These are a single observation, not a
performance guarantee. Direct requests do not establish gateway or Runium
integration. See the activation evidence for the complete path.

No cloud key was supplied or acquired. Never classify unknown remote pricing as
free. A local route is suitable only when the upstream is pinned to the
intended local provider, has no paid fallback, and remains private. A route
configuration attestation alone does not enforce these properties.
