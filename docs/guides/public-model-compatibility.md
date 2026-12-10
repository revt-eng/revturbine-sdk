# Public model compatibility

Applications upgrading from SDK 0.19.0 can keep constructing the public
TypeScript, Python and Rust models with
their existing field names and constructor arguments. For example,
`UserContext` takes the same inputs even when the service stores environment
metadata alongside it. Use the SDK initialization option `environmentId` to
select an environment.

The public Playbook models retain `one_time_grant`, optional placement-slot
`placement_handle`, and `slot_default`. The published cash reporting models
and the invoice field `invoice_link_source` retain their published names.

TypeScript exposes model types through `@revturbine/sdk/headless` and the React
root entry. Import the `Placement` data model from the headless entry. The
root exports the React component under that name. In Python use
`revturbine.types`, and in Rust use `revturbine::types`. Python's root
`UserContext` and Rust's `sdk::UserContext` remain separate app-facing APIs.

Renderers from SDK 0.18.0 can consume a decision containing
newer button settings and follow the existing action path. Current renderers
also accept older decisions that omit those settings. They pass an empty
`context.config` to the click resolver in that case.
