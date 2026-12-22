# Third-party material

| What | Used for | Source | Licence |
|---|---|---|---|
| Rampart, `model_q4.onnx`, `vocab.txt`, revision `b1993e4e` | token classification, shipped to the browser unchanged | https://huggingface.co/nationaldesignstudio/rampart | CC BY 4.0, National Design Studio |
| ONNX Runtime Web 1.31.1 | runs the model in WebAssembly | https://github.com/microsoft/onnxruntime | MIT |
| pdf.js 6.5.438 | text of PDF files | https://github.com/mozilla/pdf.js | Apache-2.0 |
| fflate 0.8.4 | opens .docx files | https://github.com/101arrowz/fflate | MIT |
| Redaction, Redaction 35, Redaction 50 | the letter and the headings | https://www.redaction.us, packaged by Fontsource | OFL-1.1 |
| Atkinson Hyperlegible Next | the interface | Braille Institute, packaged by Fontsource | OFL-1.1 |
| synthetic_pii_finance_multilingual, French split, revision `7b844d16` | evaluation only, not redistributed | https://huggingface.co/datasets/gretelai/synthetic_pii_finance_multilingual | Apache-2.0, Gretel |

The weights and the dataset are not in this repository. `scripts/fetch-assets.mjs` downloads them at a pinned revision and refuses a file whose sha256 differs from `scripts/assets.lock.json`.

The sample letter (`src/content/letter.ts`) and the fifteen evaluation letters (`eval/lettres.jsonl`) are invented and under the licence of the code. Most phone numbers come from the ranges Arcep keeps for works of fiction, the social security numbers use commune codes that do not exist, and the sample IBAN is the documented example account.
