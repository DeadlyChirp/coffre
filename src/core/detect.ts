import type { Classifier } from './model/classify.ts';
import { merge, repeat } from './merge.ts';
import { runRules } from './rules/index.ts';
import type { Span } from './types.ts';

export type Mode = 'rules' | 'model' | 'both';

/**
 * The whole detection: rules, model, merge, then every other mention of a name already found.
 * The page and scripts/eval.mjs both call this function, so the published numbers are those of the page.
 */
export async function detect(
  text: string,
  classifier: Classifier | null,
  mode: Mode = 'both',
  onProgress?: (spans: Span[], readUpTo: number) => void | Promise<void>,
): Promise<Span[]> {
  const rules = mode === 'model' ? [] : runRules(text);
  let model: Span[] = [];
  if (mode !== 'rules' && classifier) {
    model = await classifier.run(text, onProgress);
  }
  return repeat(text, merge(text, [...rules, ...model]));
}
