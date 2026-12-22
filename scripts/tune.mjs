// Chooses the threshold and the window size on the TRAINING split (never on the test split).
// Usage: node scripts/tune.mjs [documents=250]
import { loadClassifier, root } from './lib/ort.mjs';
import { readSplit } from './lib/dataset.mjs';
import { sample, Score } from './lib/metrics.mjs';
import { toSpans, windows } from '../src/core/model/classify.ts';
import { merge, repeat } from '../src/core/merge.ts';
import { runRules } from '../src/core/rules/index.ts';

const docs = sample(await readSplit(root, 'train'), Number(process.argv[2] ?? 250), 20261222);
const { classifier } = await loadClassifier();
for (const size of (process.argv[3] ?? '120,200,400').split(',').map(Number)) {
  const t = performance.now();
  const words = [];
  for (const doc of docs) {
    const list = [];
    for (const win of windows(classifier.tokens(doc.text), doc.text, size)) list.push(...(await classifier.read(win)));
    words.push(list);
  }
  console.log(`window ${size}: ${((performance.now() - t) / 1000).toFixed(0)} s for ${docs.length} documents`);
  for (const floor of [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8]) {
    const score = new Score();
    docs.forEach((doc, i) => {
      const spans = [...runRules(doc.text), ...toSpans(words[i], doc.text, floor)];
      score.add(doc, repeat(doc.text, merge(doc.text, spans)));
    });
    const r = score.result();
    console.log(`  floor ${floor}  leak ${(100 * r.leakRate).toFixed(2)} %  over-masking ${(100 * r.overMasking).toFixed(2)} %  precision ${(100 * r.precision).toFixed(1)} %`);
  }
}
