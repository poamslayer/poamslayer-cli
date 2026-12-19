# Contributing to poamslayer

Use Node.js 22.12 or later. Run `npm ci` and `npm test` from a clean checkout
before changing code or data. Use synthetic configurations and evidence in
examples and tests.

## Add a vendor stack profile

Profiles map a product's technical capabilities to existing vendor-neutral
categories. The 320 objective rows in `data/cmmc-l2.json` already map those
categories to enforcer, supporting, target, and inherited roles. For a new
vendor profile, add an entry to [`data/stack-profiles.json`](data/stack-profiles.json)
and leave the objective rows intact.

1. Pick a specific product or service. For Google Workspace, Okta, Jamf, or AWS
   GovCloud, name the edition or service when its capabilities depend on that
   choice. AWS GovCloud generally needs service-level entries because the region
   itself covers many distinct services.
2. Choose existing categories that the product can support in a documented
   configuration. Find category names in the existing profiles or the
   objective `roles` maps. For example, an Okta identity profile could start
   with `idp_directory` and `mfa` if both are supported by the named offering.
3. Run the full test suite and inspect the product on its own. Review which
   objectives match by role and which technology objectives remain uncovered.
   If the profile is relevant to a graph dependency, preview a scaffold with
   that product and check that the resulting plane and asset references make sense.

   ```bash
   npm test
   node dist/cli.js stack inspect "Okta Workforce Identity" --role E
   node dist/cli.js init "Profile review" --stack "Okta Workforce Identity" --dry-run
   npm pack --dry-run
   ```

4. In the PR, list the product and categories, link vendor documentation for
   each capability, and describe any configuration, licensing, or service
   conditions. Include a small excerpt from `stack inspect` showing a representative
   objective match. Keep assessment responsibility and inheritance tied to the
   customer's evidence and agreements.

The checked-in data is sufficient for profile PRs. Maintainers can regenerate
the objective bundle with
`npm run build:data -- /path/to/cmmc-cam /path/to/src/content/requirements`
when updating the underlying assessment data. See
[ARCHITECTURE.md](ARCHITECTURE.md) for the input model and role definitions.

## Review a definition

Edit `data/definitions.json` directly. Use one stable slug per concept and add
aliases for common search terms. Keep the version at 1 for additions that use
the current format.

1. Compare `official_definition.text` with the cited edition and section. Keep
   the wording verbatim. Label a partial quotation as an excerpt and distinguish
   requirements and discussion from glossary definitions. Record the review
   date on each source. Use `references` for related authorities.
2. Write the brief, practical example, misconception and discovery questions
   in your own words. Keep the default objective context short. A definition
   can prompt investigation but cannot decide a customer's applicability.
3. Verify each linked objective against its assessment text. Use
   `node dist/cli.js definitions get remote-access` and
   `node dist/cli.js objectives get '3.1.12[a]'` as examples after building.
4. Run `npm test` to check source metadata, objective IDs, search ranking
   and the agent walkthrough. Tests run offline, so reviewers still need to
   compare quotations and the meaning of each link with the source.
