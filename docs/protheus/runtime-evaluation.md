# Private local OmniRoute runtime evaluation

The pinned image in `docker-compose.protheus-eval.yml` is the upstream
Cheaper Inference build. It does not contain the Protheus gateway changes in
this fork. Run the private Protheus gateway separately and use a dedicated
inference key. This configuration is for local evaluation, not production.

## Run

Start Docker and a local Ollama instance. Install an authorized local model
before testing. Run `docker compose -p protheus-omni-eval -f docker-compose.protheus-eval.yml up -d`.
Check `curl http://127.0.0.1:20128/api/health`. The dashboard is bound to
host loopback only. Complete dashboard setup, add the Ollama provider using
the host address reachable from the container (on Colima,
`http://host.lima.internal:11434/v1`), and sync its models. Create a
restricted inference key and keep it in server-side secret storage. Use
`ollama-local/<model>` with `POST /v1/chat/completions`. Do not put keys
in browser code or commit them.

Stop with `docker compose -p protheus-omni-eval -f docker-compose.protheus-eval.yml down`.
This preserves the named volume and its credentials. Remove the evaluation
volume only after confirming it contains no needed data. Never run a global
Docker prune for this workflow. The example assumes port 20128 is available.

## Evidence and limits

The image index digest above was resolved from the public registry on
2027-01-01. The ARM64 manifest digest was
`sha256:13cbf8398a44407217c833a6528537ef68fe4d1000197121029fae3cfbf2c681`
and AMD64 was
`sha256:40b74563fb31e77fa419abd071cf59d0eed5afa0ae27a78480fa0adde58053e4`.
The image reports Linux ARM64, MIT licensing and source
`https://github.com/cheaper-inference/OmniRoute` in its OCI labels. These
labels are self-reported; signature and supply-chain attestation were not
independently verified. No vulnerability scanner was available in the
evaluation environment. Review the image and dependencies before deployment.

A local Colima instance with 2 CPUs and about 1.9 GiB RAM ran the image
healthy. Container memory after the test was approximately 494 MiB. Health
returned HTTP 200. The provider sync discovered `qwen3.5:4b`,
`qwen2.5:0.5b` and `gemma4:12b`. A real streamed request to
`ollama-local/qwen3.5:4b` returned HTTP 200, text, a reported 14 input and
1 output tokens, and `[DONE]`. The response model was `qwen3.5:4b`
without the provider prefix. This was local inference, with no paid route.

The host has 11 CPU cores and 18 GiB RAM. Prior fork builds on Node 24
passed all 33 native dependency checks but did not finish Next.js compilation
within the observed windows, including a 180-second Webpack watchdog.
The modified fork subsequently completed `npm run build:release` on Node
24.22.1 with webpack, `OMNIROUTE_BUILD_MEMORY_MB=6144`,
`NODE_OPTIONS=--max-old-space-size=6144` and
`OMNIROUTE_USE_TURBOPACK=0`. Build SHA `38873d7e` took 340 seconds;
the observed process-tree RSS peaked near 6.3 GiB and available disk fell
to about 2.3 GiB. The earlier 10 GiB heap attempt stopped at the disk
guard after 161 seconds. The release artifact started on loopback with
isolated data and returned HTTP 200 from /api/health. The fork then served
real local Ollama inference directly and through the private gateway with
reported usage. Run the opt-in check after building with

```sh
PROTHEUS_TEST_LOCAL_INFERENCE=1 python3 tests/protheus/fork-local-inference-smoke.py
```

The test uses random local dashboard credentials, a temporary data directory,
the installed `qwen3.5:4b` model and synthetic gateway identities. It stops
both processes and removes temporary data afterward. The gateway fixture
attestations do not verify production hard bounds. A separate Runium server
check against this fork returned READY with 373 input and 1 output tokens.

The headless routing code lives in `open-sse`, but no supported independent
headless server was established in this evaluation. The upstream image
provides the verified runtime while the separate private gateway provides
identity and accounting. Neither a fork build nor public deployment is
implied by this result.
