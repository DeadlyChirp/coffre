"""Reference token ids from Hugging Face `tokenizers`, to check src/core/model/wordpiece.ts.

Usage: python scripts/reference-tokens.py   (pip install tokenizers)
The model card says the training text went through NFKD before tokenization, so the reference does too.
Writes tests/fixtures/wordpiece.json, which is committed: the test itself needs no Python.
"""
import json
import unicodedata
from pathlib import Path

from tokenizers import Tokenizer

root = Path(__file__).resolve().parent.parent
tok = Tokenizer.from_file(str(root / "models/rampart/tokenizer.json"))
texts = [
    "Mme Claire Morel, née le 3 mai 2019, habite 27 bis rue des Tanneurs.",
    "L’assurée : MOREL-LEFÈVRE Anne-Sophie (n° 00458812K) — 1 412,36 €",
    "FR76 3000 6000 0112 3456 7890 189 / claire.morel@exemple.fr",
    "Dragan Petrović, Kübra Öztürk, Nguyễn Thị Hoa, François-Xavier d'Aubigny",
    "œuvre, cœur, 1er étage, 2ème, « bonjour » … fin\n\n\tTabulation",
]
for line in (root / "eval/lettres.jsonl").read_text(encoding="utf-8").splitlines():
    texts.append(json.loads(line)["text"])
out = [{"text": t, "ids": tok.encode(unicodedata.normalize("NFKD", t), add_special_tokens=False).ids} for t in texts]
target = root / "tests/fixtures/wordpiece.json"
target.write_text(json.dumps(out, ensure_ascii=False) + "\n", encoding="utf-8")
print(len(out), "texts,", sum(len(o["ids"]) for o in out), "tokens")
