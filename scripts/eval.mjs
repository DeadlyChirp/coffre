// Measures what stays visible after masking, with the same code as the page.
//   node scripts/eval.mjs            writes src/data/eval.json
//   node scripts/eval.mjs --check    measures again and fails if the result is worse than the published one
// Two sets, reported apart:
//   gretel   the whole French test split of gretelai/synthetic_pii_finance_multilingual (Apache-2.0)
//   letters  eval/lettres.jsonl, invented administrative letters written for this project
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadClassifier, root } from './lib/ort.mjs';
import { readSplit } from './lib/dataset.mjs';
import { MAP, OUT, Score } from './lib/metrics.mjs';
import { DEFAULTS } from '../src/core/model/classify.ts';
import { merge, repeat } from '../src/core/merge.ts';
import { runRules } from '../src/core/rules/index.ts';

const check = process.argv.includes('--check');
const target = join(root, 'src/data/eval.json');
const pins = JSON.parse(await readFile(join(root, 'scripts/assets.lock.json'), 'utf8')).groups;

const letters = (await readFile(join(root, 'eval/lettres.jsonl'), 'utf8'))
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line))
  .map(({ text, items }) => {
    const spans = [];
    for (const [kind, value] of items) {
      let from = 0;
      let found = false;
      for (let at = text.indexOf(value, from); at >= 0; at = text.indexOf(value, from)) {
        spans.push({ start: at, end: at + value.length, kind, label: kind });
        from = at + value.length;
        found = true;
      }
      if (!found) throw new Error(`gold value not in its letter: ${value}`);
    }
    return { text, spans };
  });

const { classifier } = await loadClassifier();
const sets = { gretel: await readSplit(root, 'test'), letters };
const report = {
  floor: DEFAULTS.floor,
  window: DEFAULTS.window,
  model: pins.find((g) => g.dir === 'models/rampart').repo + '@' + pins.find((g) => g.dir === 'models/rampart').revision.slice(0, 8),
  dataset: pins.find((g) => g.kind === 'dataset').repo.replace('datasets/', '') + '@' + pins.find((g) => g.kind === 'dataset').revision.slice(0, 8),
  mapped: MAP,
  excluded: OUT,
};
for (const [name, docs] of Object.entries(sets)) {
  const t0 = performance.now();
  const scores = { rules: new Score(), model: new Score(), both: new Score() };
  for (const doc of docs) {
    // One pass of the network, three combinations: same steps as detect() in src/core/detect.ts.
    const rules = runRules(doc.text);
    const model = await classifier.run(doc.text);
    const finish = (spans) => repeat(doc.text, merge(doc.text, spans));
    scores.rules.add(doc, finish(rules));
    scores.model.add(doc, finish(model));
    scores.both.add(doc, finish([...rules, ...model]));
  }
  report[name] = Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, v.result()]));
  report[name].skippedAnnotations = scores.both.placeholders;
  const r = report[name];
  console.log(`${name}: ${docs.length} documents in ${((performance.now() - t0) / 1000).toFixed(0)} s, ${r.skippedAnnotations} empty annotations skipped`);
  for (const mode of ['rules', 'model', 'both']) {
    console.log(`  ${mode.padEnd(6)} leak ${(100 * r[mode].leakRate).toFixed(2)} %  precision ${(100 * r[mode].precision).toFixed(1)} %  over-masking ${(100 * r[mode].overMasking).toFixed(2)} %`);
  }
  console.table(r.both.byKind);
}

if (check) {
  const published = JSON.parse(await readFile(target, 'utf8'));
  const worse = ['gretel', 'letters'].filter((n) => report[n].both.leakRate > published[n].both.leakRate + 0.002 || report[n].both.precision < published[n].both.precision - 0.01);
  if (worse.length) {
    console.error(`worse than the published result: ${worse.join(', ')}`);
    process.exit(1);
  }
  console.log('not worse than the published result');
} else {
  await writeFile(target, JSON.stringify(report, null, 2) + '\n');
  console.log(`written ${target}`);
}
