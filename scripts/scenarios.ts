import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { snapshot } from '../src/scenarios.js';
import type { Dataset } from '../src/data.js';

export function buildScenarios(dir: string, data: Dataset) {
  const ids = new Set(data.controls.flatMap((c) => c.objectives.map((o) => o.objective_id)));
  const slugs = new Set<string>();
  const entries = readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((file) => {
      const [, header, body] = readFileSync(join(dir, file), 'utf8').replaceAll('\r', '').split(/^---$/m);
      const { slug, title, description, relatedControls } = parse(header);
      if (slugs.has(slug) || file !== slug + '.md') throw new Error('Invalid scenario slug in ' + file);
      slugs.add(slug);
      const sections = new Map(
        body
          .split(/^## /m)
          .slice(1)
          .map((section) => {
            const [key, ...lines] = section.split('\n');
            return [key.trim(), lines.join('\n').trim()];
          }),
      );
      const proof = sections
        .get('What to show')!
        .split(/^- /m)
        .map((line) => line.trim())
        .filter(Boolean);
      const objective_ids = relatedControls.flatMap((key: string) => {
        const id = key.replaceAll('-', '.');
        const control = data.controls.find((c) => c.id === id);
        if (!control) throw new Error(file + ': unknown control ' + id);
        const explicit = new Set<string>();
        for (const m of body.matchAll(/(3\.\d+\.\d+)\[([a-z])(?:[–-]([a-z]))?\]/g)) {
          if (m[1] !== id) continue;
          for (let n = m[2].charCodeAt(0); n <= (m[3] ?? m[2]).charCodeAt(0); n++) {
            const ref = id + '[' + String.fromCharCode(n) + ']';
            if (!ids.has(ref)) throw new Error(file + ': invalid objective ' + ref);
            explicit.add(ref);
          }
        }
        return explicit.size ? [...explicit] : control.objectives.map((o) => o.objective_id);
      });
      return {
        slug,
        title,
        applicability: description,
        objective_ids,
        questions: [title],
        acceptable_proof: proof,
        common_trap: sections.get('What falls short'),
        source: 'https://poamslayer.com/scenarios/' + slug + '/',
      };
    });
  return snapshot.parse({ version: 1, entries });
}
