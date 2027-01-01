import { Ajv2020 } from 'ajv/dist/2020.js';
import { expect, test } from 'vitest';
import { schema, schemas } from '../src/catalog.js';
import { elementTypes } from '../src/capabilities.js';
import { capabilities, definitions, objectives, requirements } from '../src/data.js';

test('publish the reference, workspace and CAM schemas', () => {
  expect(schema()).toEqual({ schemas: [
    'requirement', 'objective', 'definition', 'citation', 'workspace',
    'component', 'implementation', 'evidence', 'evidence-link', 'poam', 'cam-row', 'capability', 'element-type', 'topology',
    'evidence-requirement', 'artifact', 'validation', 'assessment', 'remediation', 'policy', 'writer',
  ] });
  for (const name of ['scenario', 'environment', 'contract', 'constructor']) {
    expect(() => schema(name)).toThrow('Unknown schema');
  }
});

test('all published schemas compile and describe the bundled reference data', () => {
  const ajv = new Ajv2020({ strict: true, formats: { date: true, uri: true } });
  for (const name of Object.keys(schemas)) {
    const validate = ajv.compile(schema(name));
    const rows = name === 'capability' ? capabilities : name === 'element-type' ? elementTypes :
      name === 'requirement' ? requirements : name === 'objective' ? objectives :
      name === 'definition' ? definitions : name === 'citation' ? definitions.map(d => d.citation) : [];
    for (const row of rows) expect(validate(row)).toBe(true);
  }
});
