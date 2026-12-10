---
title: CLI Reference
description: Install and pin @revturbine/cli, move a Playbook from draft to Release, select config versions, and generate typed handles.
sidebar:
  order: 1
---

The public `@revturbine/cli` package installs the `revturbine` command. It
validates Playbooks offline, manages drafts and Releases, evaluates decisions,
generates typed handles, and exposes hosted analytics and ingest-key workflows.

## Install and pin it

RevTurbine requires Node.js **22.13 or newer**. Pin the CLI in each repository
that owns a Playbook; its version-stamped schema snapshot then travels with the
lockfile into local development, CI, and coding-agent sandboxes.

```bash
npm install -D --save-exact @revturbine/cli
npx revturbine --version
```

Use `pnpm add -D --save-exact @revturbine/cli` or
`yarn add -D --exact @revturbine/cli` for those package managers. A global
install is optional for ad-hoc work. The pinned CLI warns when another
`revturbine` version is running inside the repository.

## The default Playbook loop

The canonical filename is `revturbine.playbook.json`. `launch <file>` performs
the guarded file-to-Release path in one operation: validate, stage, and launch.

```bash
revturbine download --live --save ./revturbine.playbook.json
# edit ./revturbine.playbook.json
revturbine validate ./revturbine.playbook.json
revturbine diff ./revturbine.playbook.json --live
revturbine launch ./revturbine.playbook.json
```

For a separately reviewable draft, use the two-step form:

```bash
revturbine upload ./revturbine.playbook.json
revturbine preview
revturbine validate --draft
revturbine launch --draft
```

`diff <file> --live` uses live as the base. A `+` is created on launch; a `-`
is pruned on launch unless `--no-prune` is selected.

## First upload of a starter Playbook

A starter file may contain a placeholder or origin tenant. After login, select
the intended tenant explicitly for the first upload:

```bash
revturbine validate --offline ./revturbine.playbook.json
revturbine upload ./revturbine.playbook.json -t YOUR_TENANT_ID
revturbine validate --draft -t YOUR_TENANT_ID
```

Review the resulting draft before launching. `upload` stages a draft; it does
not launch it. `-t`/`--tenant-id` selects the destination but does not grant
permission to a tenant your credential cannot access. Do not confuse an SDK
public key with a CLI login credential.

## Environments and price links

```bash
revturbine environments list --json
revturbine environments create sandbox --label Sandbox
revturbine environments price-links get sandbox --json
revturbine environments price-links set sandbox ./price-links.json
revturbine ingest-keys mint --environment sandbox --origin https://app.example.com
```

Review the complete settings before running `price-links set`. It replaces the environment’s grouped price links immediately and removes omitted links. Save the new key when `ingest-keys mint` prints its one-time value.

For `plans` and `plan-variations` list/get, specify `--environment production` or a named handle and exactly one shared Playbook source with `--live`, `--draft`, or `--release <id>`. Named environments support catalog reads. Catalog creates and analytics commands retain their production scope. For customer account and user reads, omitting the optional environment selects production.

```bash
revturbine plans list --environment sandbox --live --all --json
revturbine plan-variations get pro_monthly --environment sandbox --draft --json
```

## Downloading environment settings

Use `--environment` to include a sandbox’s price links alongside a shared Playbook version.

```bash
revturbine download --live --environment sandbox --save ./sandbox.playbook.json
```

A plain download omits the optional `environments` section. If you upload a
file containing that section where environment price settings are enabled,
the named settings take effect immediately. Review its environment names and
price links before uploading. Changes to the shared Playbook still follow the
normal draft and launch process.

## Evaluate without confusing it with the application

`evaluate` fetches the selected Playbook and runs the engine locally; RevTurbine
does not host a decision endpoint. Supply a user-context file and one version
selector, such as `--draft --user ./user.json --entitlement data_export`.
Use `--slot` and, when needed, `--component-type` for placement checks.

This is a clean evaluation with no live browser suppression or impression
history. It does not render React, execute a CTA, or reproduce a mounted Gate's
complete denial-and-placement lifecycle. There is no `--gate-placement` option:
verify the entitlement and placement inputs separately, then test the real Gate
in your application. Use the installed version's `evaluate --help` for its
supported flags.

## Version selectors and positional files

Commands never guess which config version you mean.

| Command | Accepted config input |
|---|---|
| `download` | exactly one of `--draft`, `--live`, `--release <id>`; `--save <file>` writes it |
| `validate` | one or more positional files, or `--draft` |
| `diff` | exactly two from positional files, `--draft`, `--live`, `--release <id>` |
| `show <kind>` | one positional file or one server selector |
| `upload <config>` | one required positional Playbook file |
| `launch [file]` | one positional file or `--draft` |
| `generate types [file...]` | one positional file or one server selector |
| `preview` | the open draft; it takes no config file |
| `evaluate` | `--draft`, `--live`, or `--release <id>`; `--user <file>` is user context, not a Playbook |

Run `revturbine <command> --help` for the complete option set from the version
your repository pins.

## Command inventory

| Command | Purpose |
|---|---|
| `init` (`create`) | Detect the app, install the SDK, pin the CLI, add a starter Playbook, and install agent skills |
| `signup`, `login`, `logout`, `whoami` | Create an account and manage device-flow credentials |
| `schema`, `docs` | Emit the bundled schema or print the canonical docs URL |
| `download`, `validate`, `diff` | Retrieve and inspect Playbook versions without launching |
| `show <kind>` | Summarize plans, entitlements, segments, placements, or trials |
| `upload`, `preview`, `launch`, `discard` | Manage the open draft and produce a Release |
| `restore`, `status`, `history` | Restore or inspect Releases and draft state |
| `evaluate` | Evaluate entitlement or placement decisions locally against a selected server version |
| `generate types` | Generate typed Playbook handle objects and literal unions |
| `analytics catalog`, `templates`, `views`, `view` | Inspect the hosted Semantic Catalog and accessible analytics views |
| `analytics create`, `preview`, `query` | Save, validate, preview, or run canonical analytics-view documents |
| `environments list`, `create`, `price-links get`, `price-links set` | List or create environments and read or replace their grouped price links |
| `ingest-keys create` (alias `mint`), `list`, `revoke` | Manage public SDK telemetry keys; creation prints the secret once |

Read commands support `--json` where documented. Results go to stdout and
diagnostics go to stderr, so scripts can consume output safely.

## Generate typed handles

Generate after authoring a Playbook and again after a launch changes its
handles:

```bash
revturbine generate types ./revturbine.playbook.json \
  --out src/revturbine-handles.ts
```

The generated module contains five families:

- `Entitlements`, grouped by entitlement type, plus the `EntitlementHandle`
  union used by `can()`, `gate()`, and `checkEntitlement()`;
- `Plans` and `PlanHandle`;
- `Segments` and `SegmentHandle`;
- `SurfaceTemplates` and `SurfaceTemplateId`;
- `UiPathActionTypes` and `UiPathActionType`.

They are `as const` objects plus literal-union types, deliberately not enums.
The values are the runtime strings the SDK accepts, so no mapping layer is
needed:

```ts
import { Entitlements } from './revturbine-handles';

const handle = Entitlements.feature.data_export;
const result = await rt.can(handle);
```

The generated header records the exact regeneration command and source
selector. Use `--live`, `--draft`, or `--release <id>` instead of a file when
you want types from a hosted version.

## Related

- [Installation](/getting-started/installation/) — SDK and CLI setup
- [Entitlements](/guides/entitlements/) — use generated handles in checks
- [Runtime modes](/guides/runtime-modes/) — local and connected mode SDK behavior
