# Coffre: model and platform research (2026-12-22)

Sizes via `https://huggingface.co/api/models/<id>?blobs=true` (MB = 10^6 bytes).

## 1. French PII / NER
| Model | Licence | Size | Notes |
|---|---|---|---|
| newmean-ai/pii-small (https://huggingface.co/newmean-ai/pii-small) | Apache-2.0 | 7.1 MB q4 (6.2 q4e) | 54 langs incl. fr, 11 labels (PERSON, EMAIL, PHONE, ADDRESS, ID_NUMBER, FINANCIAL, ORG, USERNAME, URL, DATE_OF_BIRTH, SECRET). Plain ONNX plus own SDK `@newmean-ai/pii` (https://www.npmjs.com/package/@newmean-ai/pii). Not a Transformers.js pipeline; call onnxruntime-web (input_ids, attention_mask, BIO logits). No French-only score: miss 2.4%/over 1.0% on its own synthetic test, OpenPII 30 langs 5.6/5.3. Training data synthetic, no real PII. Asks (not required) for "Powered by newmean.ai". |
| newmean-ai/pii-large (https://huggingface.co/newmean-ai/pii-large) | Apache-2.0 | 20.7 MB q4 | Same family. OpenPII miss 4.9/4.1, own test 1.6/0.5. Tiers nano 2.6 MB, medium 14 MB (https://huggingface.co/newmean-ai/pii-medium). |
| nationaldesignstudio/rampart (https://huggingface.co/nationaldesignstudio/rampart) | CC BY 4.0 | ~14.7 MB | MiniLM, Transformers.js, 7 Latin languages. French private-term recall 98.41% on OpenPII held-out (https://cdn.jsdelivr.net/npm/@nationaldesignstudio/rampart@0.1.3/WHITEPAPER.md). Own authors: harm reduction, 86.4% on adversarial set. |
| knowledgator/gliner-pii-edge-v1.0 (https://huggingface.co/knowledgator/gliner-pii-edge-v1.0) | Apache-2.0 | 45.8 MB quint8 (fp16 90.8) | GLiNER zero-shot, 60+ PII types, "multilingual" tag, F1 75.5 on synthetic multi PII, no French figure. Needs GLiNER.js, not Transformers.js. |
| fastino/gliner2-privacy-filter-PII-multi (https://huggingface.co/fastino/gliner2-privacy-filter-PII-multi) | Apache-2.0 | 1228 MB safetensors; community ONNX only | Too big. |
| patronus-studio/gliner2-multi-edge (https://huggingface.co/patronus-studio/gliner2-multi-edge) | Apache-2.0 | ~221 MB (5 ONNX files) | 12 downloads, unproven. |
| urchade/gliner_multi_pii-v1 / onnx-community copy (https://huggingface.co/onnx-community/gliner_multi_pii-v1) | Apache-2.0 | 349 MB int8, 472 q4f16 | Too big for first load. |
| openai/privacy-filter (https://huggingface.co/openai/privacy-filter) | Apache-2.0 | 917 MB q4 | Released 2026-04-22 (https://openai.com/index/introducing-openai-privacy-filter/); English-centric, 96% F1 on PII-Masking-300k (OpenAI figure). Too big. |
| OpenMed-PII-French-ClinicalE5-Small-33M (https://huggingface.co/OpenMed/OpenMed-PII-French-ClinicalE5-Small-33M-v1) | Apache-2.0 | 133 MB fp32, no ONNX | French micro-F1 0.859 on ai4privacy fr. We would export and int8 it (~35 MB). |
| Jean-Baptiste/camembert-ner (https://huggingface.co/Jean-Baptiste/camembert-ner) | MIT | 440 MB | Only PER/LOC/ORG/MISC. Too big. |
| piiranha (iiiorg) | Not retrievable from API; not checked. | | Skip. |

Blocker: `newmean-ai/pii-dataset` is CC-BY-NC (see 7), not the models.
**Recommend:** fast = newmean pii-small (7 MB) or rampart (14.7 MB, best French evidence, Transformers.js). Quality = newmean pii-large (20.7 MB) plus regex/checksum layer (IBAN, NIR, phone); optional GLiNER edge 46 MB for zero-shot custom labels.

## 2. Embeddings
- Xenova/multilingual-e5-small (https://huggingface.co/Xenova/multilingual-e5-small), MIT base (https://huggingface.co/intfloat/multilingual-e5-small): 118 MB int8, 205 MB q4f16. Transformers.js native.
- embeddinggemma-300m (https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX): 175 MB q4f16, Gemma licence (use terms), skip.
- granite-embedding-107m-multilingual (https://huggingface.co/ibm-granite/granite-embedding-107m-multilingual): Apache-2.0, only 428 MB fp32 ONNX.
- **Recommend multilingual-e5-small int8 (118 MB).** Prefix "query: " / "passage: ".

## 3. LLM (optional second download)
- onnx-community/Qwen3.5-0.8B-ONNX (https://huggingface.co/onnx-community/Qwen3.5-0.8B-ONNX): Apache-2.0, 201 languages claimed; text-only q4f16 = 437 + 147 = 584 MB (skip vision files). Needs `@huggingface/transformers@next` per card.
- onnx-community/Qwen3-0.6B-ONNX (https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX): Apache-2.0 (base https://huggingface.co/Qwen/Qwen3-0.6B), q4f16 570 MB, single file, stable.
- LFM2.5-350M (https://huggingface.co/onnx-community/LFM2.5-350M-ONNX): 255 MB q4f16, French supported, but LFM Open License ("other") and "not for knowledge-intensive tasks" (https://huggingface.co/LiquidAI/LFM2.5-350M). Licence blocker for a public demo until read.
- Gemma 3 270M 273 MB / 1B 763 MB q4f16: Gemma licence (https://huggingface.co/onnx-community/gemma-3-1b-it-ONNX).
- **Recommend Qwen3-0.6B q4f16** (safe, Apache, 570 MB); try Qwen3.5-0.8B if v4 loads it. Quality on French not benchmarked by me.

## 4. Runtime
- @huggingface/transformers latest 4.3.2 (2026-10-27), Apache-2.0, onnxruntime-web 1.31 dev (https://registry.npmjs.org/@huggingface/transformers).
- env keys in 4.3.1: allowRemoteModels, allowLocalModels, localModelPath, remoteHost, remotePathTemplate, useBrowserCache, useCustomCache/customCache, useWasmCache (https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.1/types/env.d.ts). Self-host: `allowRemoteModels=false; localModelPath='/models/'`. WASM: `env.backends.onnx.wasm.wasmPaths` (https://huggingface.co/docs/transformers.js/en/custom_usage).
- **Size trap:** onnxruntime-web 1.31.1 `ort-wasm-simd-threaded.jsep.wasm` = 29.5 MB (>25 MiB), plain `.wasm` 14.8 MB, jspi 17.9 MB (https://data.jsdelivr.com/v1/packages/npm/onnxruntime-web@1.31.1?structure=flat). The WebGPU binary must be sharded or replaced.
- WebGPU: Chrome/Edge, Firefox 141+ (Windows), Safari 26 / iOS 26 (https://web.dev/blog/webgpu-supported-major-browsers). Firefox Mac ARM from 145; Linux/Android/Intel Mac still partial. Keep WASM fallback.

## 5. CSP as the "cut network" lever
- `<meta http-equiv>` CSP works for content after it; not for content that precedes it; later attribute edits ignored; no report-uri, frame-ancestors, sandbox (https://w3c.github.io/webappsec-csp/). Put it first in `<head>`; prefer a real header (Workers static `_headers`).
- connect-src covers fetch, XHR, WebSocket, EventSource, sendBeacon, `<a ping>` (https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src). Use `default-src 'none'; connect-src 'self'; img-src 'self' data: blob:; form-action 'none'; base-uri 'none'`.
- NOT covered: WebRTC (spec `webrtc` directive exists, no shipped browser support found; https://github.com/w3c/webappsec-csp/issues/92, https://bugzilla.mozilla.org/show_bug.cgi?id=1783489); link/window navigation (a click can still leave); DNS prefetch/preconnect; the server still sees the page load. `img-src`, `font-src`, `form-action` are separate directives.
- Workers: only blob:/data: workers inherit the creator's CSP; URL workers use their own response headers (https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy). So serve worker files with the header.
- Newer: `Connection-Allowlist` header, Chrome 152+, blocks WebRTC by default, header only (https://blog.report-uri.com/connection-allowlist-an-egress-firewall-for-the-browser/).
- Honest claim: "browser-enforced block of scripted requests", plus a DevTools-offline demo. Not "no data can leave".

## 6. Existing tools
Rampart (chat-input redactor, no documents/Q&A), textsift (privacy-filter in browser), RemoveMyID (text/CSV/PDF, OCR fr), @desert-ant-labs/redact, Private Data Redactor extension (https://aiweekly.co/alerts/national-design-studio-releases-rampart-on-device-pii-guard, https://awesome.ecosyste.ms/projects/github.com%2Fteamchong%2Ftextsift, https://github.com/Sinaini/removemyid, https://libraries.io/npm/@desert-ant-labs%2Fredact). Gap: none found combining French-tuned detection, document Q&A, offline proof and published French numbers. Not exhaustive.

## 7. Evaluation data
- gretelai/synthetic_pii_finance_multilingual: Apache-2.0, fr included (https://huggingface.co/datasets/gretelai/synthetic_pii_finance_multilingual). **Recommend** (publishable).
- ai4privacy open-pii-masking-500k: fr; API says "other", card says cc-by-4.0 (https://huggingface.co/datasets/ai4privacy/open-pii-masking-500k-ai4privacy). Fine with attribution. Models trained on it (OpenMed) risk leakage.
- Blockers: WikiNeural, MultiNERD CC-BY-NC-SA (https://huggingface.co/datasets/Babelscape/multinerd); newmean-ai/pii-dataset CC-BY-NC (https://huggingface.co/datasets/newmean-ai/pii-dataset). WikiNER fr licence unstated (https://huggingface.co/datasets/Jean-Baptiste/wikiner_fr).
- Guidance: EDPB anonymisation guidelines adopted July 2026, consultation to 30 Oct 2026; pseudonymisation ≠ anonymisation (https://www.edpb.europa.eu/news/edpb-sheds-light-on-anonymisation-and-web-scraping-for-generative-ai-and-adopts-final-version_fr, https://cnil.fr/fr/tag/anonymisation). Call the output "masking", not "anonymisation". I found no Etalab corpus.

## Open
Unverified: piiranha licence, French quality of Qwen3/3.5 0.6-0.8B, whether Transformers.js 4.3 loads qwen3_5, newmean ONNX ops in ort-web WASM. Test before committing.
