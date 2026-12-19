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
