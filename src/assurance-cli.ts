import { validatorFor, validatorList } from './validators/registry.js';
import type { Command } from 'commander';
import { assurance, capture, evaluate } from './assurance.js';
import { requestSchema } from './assurance-schema.js';
import { readWorkspace, update, upsert } from './workspace.js';

export function registerAssurance(cli: Command, evidence: Command, dir: () => string, dry: () => boolean,
  stdin: () => unknown, send: (value: unknown) => void) {
  const read = () => assurance(readWorkspace(dir()));
  const requests = evidence.command('requirements').description('Evidence questions and validator inputs');
  requests.command('list').description('List evidence requirements').action(() => send(read().requirements));
  requests.command('put').description('Insert or replace an evidence requirement from stdin').action(() => {
    const request = requestSchema.parse(stdin());
    update(dir(), dry(), ws => {
      const a = assurance(ws);
      return { ...ws, assurance: { ...a, requirements: upsert(a.requirements, request, 'request_id') } };
    });
    send(request);
  });
  const artifacts = cli.command('artifacts').description('Local evidence snapshots');
  artifacts.command('capture <evidence-id>').description('Snapshot a workspace attachment').action(id => {
    const root = dir();
    const preview = dry();
    const result = update(root, preview, ws => {
      const a = assurance(ws);
      return { ...ws, assurance: { ...a, artifacts: [...a.artifacts, capture(root, ws, id, preview)] } };
    });
    send(result.assurance!.artifacts.at(-1));
  });
  artifacts.command('list').description('List captured artifact metadata').action(() => send(read().artifacts));
  const validators = cli.command('validators').description('Evidence validation rules');
  validators.command('list').description('List supported rules and input roles').action(() => send(validatorList));
  validators.command('get <id>').description('Explain a rule, its inputs and evidence limits')
    .action(id => send(validatorFor(id).description));
  validators.command('run <request-id>').description('Evaluate latest captures and append a validation run').action(id => {
    const root = dir();
    const result = update(root, dry(), ws => {
      const a = assurance(ws);
      return { ...ws, assurance: { ...a, runs: [...a.runs, evaluate(root, ws, id)] } };
    });
    send(result.assurance!.runs.at(-1));
  });
  const validations = cli.command('validations').description('Historical validation outcomes');
  validations.command('list').description('List past runs').option('--request <id>', 'Filter by evidence requirement')
    .action(flags => send(read().runs.filter(r => flags.request === undefined || r.request.request_id === flags.request)));
  validations.command('get <run-id>').description('Show pinned inputs and observations').action(id => {
    const run = read().runs.find(r => r.run_id === id);
    if (!run) throw new Error('Unknown validation run: ' + id);
    send(run);
  });
}
