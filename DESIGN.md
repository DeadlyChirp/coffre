# Coffre: design

Worker name: `coffre` (`coffre.<account>.workers.dev`). Dev port 5182.

## Claim it proves
A document assistant can be useful without any server seeing the document. The visitor does not have to believe it: they pull the network cable themselves, the browser enforces the cut, and the assistant still reads the letter, masks the personal data and answers.

## The first 10 seconds
A French administrative letter lies on the page, full of names, a social security number, an IBAN, a phone number (all invented, with valid checksums). A thick cable enters from the top edge of the screen and is plugged into the sheet. While the model downloads, the cable visibly carries it in: the bytes are the loading bar, with the real megabytes written beside the plug. When everything has arrived, one line: « Débranchez. »

The visitor pulls the plug (drag, tap, or Enter). Then, in this order and without a pause to read:
1. The cable falls. The browser cut is applied for real.
2. The page tries to send the letter out in four ways (fetch, WebSocket, image, form). Each attempt is shown stopped, with the directive the browser named. These are real attempts and real `securitypolicyviolation` events.
3. With no network, the model reads the letter: black bars slide over each personal data item as it is found, in reading order. Real inference, real time in milliseconds.

If the visitor cuts their real Wi-Fi (`offline` event), the cable drops by itself and the page says so. That is the best path and the page suggests it in one short sentence.

After the reveal: « À vous » : paste text or drop a .txt, .docx or .pdf. The document is only opened in the sealed frame, after the cut.

## What it does then
1. **Mask**: each item gets a stable label (`[PERSONNE_1]`, `[IBAN_1]`). Click a bar to unmask or to see why it was found (rule with checksum, or model with score). Click a word that was missed to mask it by hand everywhere.
2. **Round trip**: « Copier la version masquée », paste it into any cloud assistant, paste the assistant's answer back, and the real names return locally. The correspondence table never leaves the page and is gone when the tab closes.
3. **Ask** (second phase, optional download, only started by the visitor): a small LLM on WebGPU answers questions about the document, quoting the passage it used, highlighted in the letter. Needs about 570 MB, so the size is written on the button and it must be loaded before the cut. If WebGPU is missing, the feature is absent and the page says why.

## Architecture
- **Host page** (`/`): downloads the public files (ONNX model, tokenizer, ORT wasm) with progress, from our own origin, checks each sha256 against a manifest, then hands the bytes over. It never receives document content: enforced by the message protocol (the sealed frame only sends `ready`, `progress`, `violation`, `metrics`, sizes and never text), and by a test.
- **Sealed frame** (`/salle/`): `<iframe sandbox="allow-scripts">`, so an opaque origin with no cookies and no storage. Its own response header sets the CSP: `default-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'`, with only what scripts, styles, fonts and wasm need. Everything that touches the document lives here: parsing, model, UI of the letter. Receives the model bytes through `postMessage` with transferables.
- The parent page has `frame-src 'self'` and `connect-src 'self'`, set by header (`public/_headers`). `X-DNS-Prefetch-Control: off`, `Referrer-Policy: no-referrer`.
- When the plug is pulled, the sealed frame also inserts a stricter meta CSP (no more script from `'self'`), and removes `RTCPeerConnection` before any document is opened, because `connect-src` does not cover WebRTC. Test whether the meta takes effect at runtime in Chromium, and describe only what the test shows.
- **Honest claim**, written on the page: « Le navigateur bloque les envois lancés par le code de cette page. Pour en être certain sans nous croire, coupez votre Wi-Fi. » Never « aucune donnée ne peut sortir ».
- **Detection**: `src/core/rules/` deterministic French identifiers with checksum validation: NIR (key 97, including Corsica 2A/2B), IBAN (mod 97), SIREN/SIRET (Luhn), bank card (Luhn), phone, e-mail, postal address pattern, licence plate, date of birth in context, tax number pattern. `src/core/model/` token classification with `nationaldesignstudio/rampart` (CC BY 4.0, about 14.7 MB) through onnxruntime-web in WASM. Fallback candidate if it does not run or measures badly: `newmean-ai/pii-small` or `pii-large` (Apache-2.0). `src/core/merge.ts` merges both: a checksum-valid rule wins over the model, overlapping spans merge, the same person gets the same label (« Mme Morel », « Claire Morel »).
- Files over 25 MiB are split at build time and reassembled in the host page.
- A service worker makes a reload work offline (progressive enhancement).
- PDF through pdf.js text extraction, .docx through fflate and the document XML, both inside the sealed frame. Scanned PDFs without text: say so, no OCR.

## Evaluation (published)
`scripts/eval.mjs` runs the same core code in Node on the French part of `gretelai/synthetic_pii_finance_multilingual` (Apache-2.0), test split, fixed seed and size, and writes `src/data/eval.json`: character-level recall and precision, and entity-level recall by type, for rules alone, model alone, both. Map the dataset's types to ours and list what is excluded. Report the leak rate (share of personal characters left visible) first, since it is what matters to a user, and show it on the page in plain words with what it misses most. Also a small hand-written set `eval/lettres.jsonl` (15 invented French letters written for this project, with gold spans) reported separately and labelled as ours.

## Vocabulary
Say « masquer » or « pseudonymiser », never « anonymiser » : a masked document can still identify someone. The page says it in one sentence.

## Art direction
World: a letter on a desk, and one cable. While the cable is in, the room is lit: a flat lamp yellow, sheet nearly white. When the plug comes out, the room takes the exact black of the bars, the letter goes dark for a third of a second, and one word fills the left half. From then on a bar on the letter is a hole into the same dark. The strip at the top belongs to the page that still has the network, so its light stays on. One accent, a signal orange-red, used for the cable, the plug and the primary action, and for nothing else.
Type: `Redaction` (OFL, made for a project about redaction) for the letter and the big line, including its degraded cuts (35, 50) as the masked state; a plain legible sans for controls (Atkinson Hyperlegible Next or similar, OFL). No mono except inside the technical proof panel where directives are real code.
The cable is drawn in SVG or canvas with a simple rope simulation (Verlet), weight and swing, drops off the screen when pulled. Reduced motion: the cable simply disappears and the bars appear at once.
At 375 px the cable enters at the top right, the letter takes the full width, the plug is a 56 px target.

## Tests
- Unit: every rule with valid, invalid and near-miss inputs; merge; labels; round trip (mask, change the text around, restore) including labels moved, repeated or inflected by the cloud assistant.
- Protocol test: no message from the sealed frame to the host contains any substring of the document of 6 characters or more.
- End to end (Playwright): load, pull, all sample items masked, `context.setOffline(true)` path, and a request log proving that after the frame receives a document there is no request at all. A canary string pasted in the document never appears in any request URL, header or body.
- `scripts/eval.mjs` thresholds in CI so that the published number cannot silently drop.

## Reuse
onnxruntime-web (MIT), Transformers.js tokenizers if needed (Apache-2.0), pdf.js (Apache-2.0), fflate (MIT), Rampart (CC BY 4.0), Redaction and Atkinson fonts (OFL), gretel dataset (Apache-2.0, evaluation only). Existing tools that mask in the browser: Rampart's own demo, textsift, RemoveMyID. What is different here: French identifiers with checksum, the sealed frame the visitor can test, the round trip with a cloud assistant, and a published leak rate on French text.

## Order of work
1. Detection core, rules, model running in Node and in the browser, evaluation script. Commit.
2. Sealed frame, protocol, cut, proofs, tests. Commit.
3. The reveal and the interface. Commit.
4. Own documents, round trip, docs, CI. Commit. This is a shippable version: report it.
5. Only then the LLM question answering on WebGPU (check `nvidia-smi` first).
