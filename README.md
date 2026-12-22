# Coffre

A document assistant that finds and masks personal data in French letters, entirely in the browser. You pull the network cable yourself, the browser enforces the cut, and it keeps working.

Personal project, built with AI assistance in December 2026. The letter, the people and the town on the page are invented.

![The letter once the plug is pulled](docs/coffre-1280.png)

Live demo: https://coffre.longtang.workers.dev/ (Cloudflare Workers static assets).

## The problem

People paste letters, contracts and medical notes into online assistants. The names, the social security number and the IBAN go with them. A tool that promises to clean the text first has the same problem if it has to receive the text to do it. Coffre does the cleaning on the visitor's machine and lets the visitor check that nothing leaves.

## What you see

1. A letter lies on the page with a cable plugged into it. The cable is the loading bar: it fills with the bytes of the model.
2. You pull the plug, or turn off your Wi-Fi.
3. The page tries to send the letter out in four ways: `fetch`, WebSocket, image, form. The attempts run again with your own text, once the first round has been refused in full. The browser refuses each one, and the directive on screen is the one named in its `securitypolicyviolation` event.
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
- A label is given once and never changes while the document is open. Words masked by hand get a neutral label, `[MASQUÉ_1]`, numbered apart, so an answer written for an earlier copy still comes back with the right names.
- `src/core/restore.ts` puts the names back, even when the assistant moved, repeated, translated or reformatted the labels.

## Results

`node scripts/eval.mjs` runs the code of the page in Node, with the same WebAssembly runtime, and writes `src/data/eval.json`. The page reads that file.

Share of personal characters still visible after masking:

| Test set | Rules alone | Model alone | Both | Precision | Ordinary characters masked | Documents with no leak |
|---|---|---|---|---|---|---|
| 443 synthetic French documents (gretelai/synthetic_pii_finance_multilingual, whole test split) | 60.7 % | 14.9 % | **7.3 %** | 64.8 % | 2.5 % | 320 of 443 |
| 15 invented administrative letters, written for this project | 25.6 % | 20.8 % | **2.9 %** | 96.4 % | 1.4 % | 10 of 15 |

The second set is easier and comes from the same hand as the rules. It is there for the French identifiers that the public set lacks, not as proof.

By type, on the public set, rules and model together:

| Type | Items | Fully masked | Partly masked | Characters still visible |
|---|---|---|---|---|
| Person | 544 | 420 | 92 | 9.2 % |
| Address | 340 | 272 | 54 | 4.8 % |
| File, customer or foreign number | 96 | 85 | 2 | 11.5 % |
| Phone | 71 | 68 | 0 | 3.4 % |
| E-mail | 34 | 34 | 0 | 0.0 % |
| IBAN | 23 | 17 | 4 | 9.6 % |
| Birth date | 21 | 18 | 0 | 12.8 % |
| Bank card | 14 | 11 | 3 | 4.3 % |

The precision is a floor: the public set leaves many real names, phone numbers and e-mails without an annotation, and masking them counts as an error here.

A leak is a letter or digit of a personal item that stays visible. Threshold and window size were chosen on the training split with `node scripts/tune.mjs`; the test split is only used to report. 61 annotations that hold no value (« [Nom du client] », « BBAN ») are skipped. Organisations, plain dates, passwords and network addresses are out of scope and listed in `eval.json`.

## Decisions

- **Sealed by header from the first byte**, not by JavaScript at the moment of the cut. The header refuses requests, images, forms and scripts by URL. It does not stop the frame from navigating itself to another address of the site, so the host adds `frame-src 'none'` as soon as the frame is loaded, before any document is opened. The cable stands for the host page, which has the network and loses it.
- **A small token classifier, not a chat model.** It fits in 14.7 MB, runs on a CPU and gives the same result twice.
- **The leak rate first.** A missed name costs more than a word masked for nothing, so that is the number on the page.
- **« Masquer », never « anonymiser ».** A text without names can still point to someone.
- **No interface framework.** The frame is one file whose script hash is in its own policy.

## Limits

- The claim is: the browser blocks anything the code of this page tries to send. Browser extensions, screenshots and copy and paste are out of reach of a web page.
- `connect-src` does not cover WebRTC. The page removes `RTCPeerConnection` from the frame by script, before any document is opened. That stops an accident, not a hostile script: a new empty inner frame would bring the function back.
- It misses things. See the table above, and read the text again before sending it.
- Known errors, left as they are:
  - The model takes some trades for surnames: « boulanger » and « boulangère » get a bar. In one of our own trials it also masked a « Merci » at the end of a message.
  - The model sometimes swallows the word after a name: « Karim Benali habite » is one bar.
  - The model misses a surname that is also a common word when it starts a sentence without « M. » or « Mme »: « Petit vit chez Olivier » masks only « Olivier ».
  - Labels: someone named only by a surname is taken for the one person of the text who carries it. « Madame Petit vit chez Olivier Petit » gives both the number 1. The names come back right, but the assistant may read one person where there are two.
- It does not look for health, opinions or nicknames, nor for a password inside a sentence. « Mot de passe : … » is covered.
- French paperwork first. The interface exists in English, the rules do not.
- Text only: no OCR, and the layout of Word and PDF files is lost.
- Tested automatically in Chromium only, on a desktop computer. The phone layout is tested at 375 px in the same browser, not on a real phone.
- No service worker: opening the page itself needs the network, only the work after the cut does not.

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
