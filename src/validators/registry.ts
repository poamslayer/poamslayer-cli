import { z } from 'zod';
import { coverageSchema } from '../coverage.js';
import { objectiveId, objectives, text, uniqueList } from '../data.js';
import { screeningInput, screeningOrder, screeningObservations } from '../screening.js';

const knownObjective = objectiveId.refine(id => objectives.some(o => o.objective_id === id), 'Unknown objective');
const result = z.enum(['pass', 'fail', 'inconclusive', 'error']);

function define<const Id extends string, const Version extends number, const Fields extends Record<string, typeof text>,
  Observations extends z.ZodType<unknown[]>>(spec: {
  validator: Id;
  version: Version;
  statement: string;
  role: 'completeness' | 'integrity' | 'configuration' | 'process';
  support: 'supporting' | 'substantive';
  objective: string;
  inputs: Fields;
  observations: Observations;
  evaluate: (read: (role: keyof Fields & string) => Buffer) => {
    result: z.infer<typeof result>; reasons: string[]; observations: z.output<Observations>;
  };
}) {
  const { validator, version, statement, role, support, objective } = spec;
  const request = z.strictObject({
    coverage: coverageSchema.optional(), request_id: text, question: text, scope: text,
    max_age_days: z.number().int().positive().optional(),
    objective_id: objective === '*' ? knownObjective : z.literal(objective),
    validator: z.literal(validator), inputs: z.strictObject(spec.inputs),
  }).refine(r => new Set(Object.values(r.inputs)).size === Object.keys(r.inputs).length, 'Use distinct evidence IDs');
  const run = z.strictObject({
    run_id: text, evaluated_at: z.string().refine(v => z.iso.datetime().safeParse(v).success, 'Expected UTC timestamp'),
    validator_version: z.literal(version), request, artifact_ids: uniqueList(text, 0),
    result, reasons: z.array(text), observations: spec.observations,
  });
  const summary = { validator, version, inputs: Object.keys(spec.inputs) };
  return {
    summary, description: { ...summary, method: 'automated', statement, role, support, objective }, request, run,
    evaluate(inputs: ReadonlyMap<string, Buffer>) {
      return spec.evaluate(role => {
        const value = inputs.get(role);
        if (!value) throw new Error('Missing validator input: ' + role);
        return value;
      });
    },
  };
}

const definitions = [
  define({
    validator: 'nonempty', version: 1, role: 'completeness', support: 'supporting',
    statement: 'The captured file contains at least one byte. Contents and population are unverified.',
    objective: '*', inputs: { file: text }, observations: z.array(z.never()).max(0),
    evaluate(read) {
      const populated = read('file').length > 0;
      return { result: populated ? 'pass' : 'fail', reasons: populated ? [] : ['empty_file'], observations: [] };
    },
  }),
  define({
    validator: 'screening-order', version: 1, role: 'process', support: 'substantive',
    statement: 'Screening preceded authorization for the supplied roster and grants.',
    objective: '3.9.1[a]', inputs: { roster: text, grants: text, screenings: text },
    observations: screeningObservations,
    evaluate(read) {
      try {
        return screeningOrder(screeningInput(read('roster')), screeningInput(read('grants')), screeningInput(read('screenings')));
      } catch {
        return { result: 'error', reasons: ['invalid_screening_input'], observations: [] };
      }
    },
  }),
];

type Definition = typeof definitions[number];
const active = new Map<string, Definition>();
const versions = new Map<string, Definition>();
for (const definition of definitions) {
  const { validator, version, objective } = definition.description;
  const key = validator + '@' + version;
  if (versions.has(key)) throw new Error('Duplicate validator: ' + key);
  if (objective !== '*') knownObjective.parse(objective);
  versions.set(key, definition);
  if ((active.get(validator)?.summary.version ?? 0) < version) active.set(validator, definition);
}

export function validatorFor(id: string, version?: number) {
  const definition = version === undefined ? active.get(id) : versions.get(id + '@' + version);
  if (!definition) throw new Error('Unknown validator: ' + id);
  return definition;
}

export const validatorList = [...active.values()].map(d => d.summary);
const [first, ...rest] = [...active.values()].map(d => d.request);
export const requestSchema = z.discriminatedUnion('validator', [first, ...rest]);
export const runSchema = z.union(definitions.map(d => d.run));
