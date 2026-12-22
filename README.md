# Coffre

A document assistant that finds and masks personal data in French letters, entirely in the browser. You pull the network cable yourself, the browser enforces the cut, and it keeps working.

Personal project, built with AI assistance in December 2026. The letter, the people and the town on the page are invented.

![The letter once the plug is pulled](docs/coffre-1280.png)

Live demo: not deployed yet (`coffre` on Cloudflare Workers static assets).

## The problem

People paste letters, contracts and medical notes into online assistants. The names, the social security number and the IBAN go with them. A tool that promises to clean the text first has the same problem if it has to receive the text to do it. Coffre does the cleaning on the visitor's machine and lets the visitor check that nothing leaves.

## What you see

1. A letter lies on the page with a cable plugged into it. The cable is the loading bar: it fills with the bytes of the model.
2. You pull the plug, or turn off your Wi-Fi.
3. The page tries to send the letter out in four ways: `fetch`, WebSocket, image, form. The browser refuses each one, and the directive on screen is the one named in its `securitypolicyviolation` event.
4. The model reads the letter and black bars cover the personal data. The time shown is measured on your device.
5. Then your own text, or a .txt, .docx or .pdf. Copy the masked version into any online assistant, paste its answer back, and the real names return locally.

## How it works

```
 host page  /                              sealed frame  /salle/
 connect-src 'self'                        sandbox, opaque origin, connect-src 'none'
 downloads model, wasm, pdf.js             one HTML file: script, style and fonts inline
 checks each sha256          -- bytes -->  worker: ONNX Runtime Web + Rampart
 knows nothing of the text   <- 4 words -  the letter, the rules, the bars, the round trip
```

- The frame can say four words to the host: `ready`, `cut`, `replug`, `lang` (`src/host/protocol.ts`). The host compares with `===`. No field exists in which a piece of the document could travel.
- Pulling the plug makes the host insert a policy that forbids everything, then check it by requesting the same address again. The frame tightens its own policy (no more script by URL or `blob:`) and removes `RTCPeerConnection`, which `connect-src` does not cover.
- `src/core/rules/` holds French identifiers with their checksums: social security number (key 97, Corsica included), IBAN (mod 97), SIRET and cards (Luhn), phone, e-mail, address, birth date in context, tax number, licence plate, file numbers.
- `src/core/model/` holds a WordPiece tokenizer that keeps character offsets and a classifier around [Rampart](https://huggingface.co/nationaldesignstudio/rampart) (14.7 MB, CC BY 4.0).
- `src/core/merge.ts` combines both: a valid checksum beats the model, and a name found once is masked everywhere.
- `src/core/labels.ts` gives the same person the same number: « Claire Morel » is `[PERSONNE_1]`, « Mme Morel » is `[PERSONNE_1_NOM]`. Two people with the same surname make « M. Morel » ambiguous, and it gets its own number.
- `src/core/restore.ts` puts the names back, even when the assistant moved, repeated, translated or reformatted the labels.

## Results

`node scripts/eval.mjs` runs the code of the page in Node, with the same WebAssembly runtime, and writes `src/data/eval.json`. The page reads that file.

{{RESULTS}}

A leak is a letter or digit of a personal item that stays visible. Threshold and window size were chosen on the training split with `node scripts/tune.mjs`; the test split is only used to report. {{SKIPPED}} Organisations, plain dates, passwords and network addresses are out of scope and listed in `eval.json`.

## Decisions

- **Sealed by header from the first byte**, not by JavaScript at the moment of the cut. The frame never had network access. The cable stands for the host page, which had it and loses it.
- **A small token classifier, not a chat model.** It fits in 14.7 MB, runs on a CPU and gives the same result twice.
- **The leak rate first.** A missed name costs more than a word masked for nothing, so that is the number on the page.
- **« Masquer », never « anonymiser ».** A text without names can still point to someone.
- **No interface framework.** The frame is one file whose script hash is in its own policy.

## Limits

- The claim is: the browser blocks anything the code of this page tries to send. Browser extensions, screenshots and copy and paste are out of reach of a web page.
- It misses things. See the table above, and read the text again before sending it.
- French paperwork first. The interface exists in English, the rules do not.
- Text only: no OCR, and the layout of Word and PDF files is lost.
- Tested automatically in Chromium only.

## Run it

Node 22.18 or later, pnpm.

```
pnpm install
node scripts/fetch-assets.mjs all   # weights and dataset, pinned revision, sha256 checked
pnpm build
pnpm preview                        # http://127.0.0.1:5182, applies public/_headers
pnpm test                           # rules, merge, labels, round trip
pnpm e2e                            # reveal, request log, canary, files, offline
pnpm eval                           # rewrites src/data/eval.json
```

`pnpm dev` does not exist on purpose: the policy of the frame depends on the hash of the built script, so the page is always tested as it ships.

## Licences

Code: MIT. Model, fonts, dataset and libraries: see [NOTICE.md](NOTICE.md).
