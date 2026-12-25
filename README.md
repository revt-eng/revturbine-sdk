# RevTurbine SDK

Monetization for product-led and agent-led software in one SDK: plans, entitlements, usage limits, trials and the upgrade prompts that convert, decided per user inside your app from a Playbook you keep. The SDK evaluates your Playbook locally, so decisions never wait on our servers.

[Docs](https://revturbine.com/docs) · [Changelog](CHANGELOG.md) · [Website](https://revturbine.com)

## Packages

| Language | Package | Install |
|---|---|---|
| TypeScript / JavaScript (React or headless) | [`@revturbine/sdk`](https://www.npmjs.com/package/@revturbine/sdk) | `npm install @revturbine/sdk` |
| Python | [`revturbine`](https://pypi.org/project/revturbine/) | `pip install revturbine` |
| Rust | [`revturbine`](https://crates.io/crates/revturbine) | `cargo add revturbine` |

The three packages always ship the same version number and give the same decisions for the same Playbook.

## Quick start

The fastest start scaffolds everything: the SDK, the command-line tool pinned to your project, a starter Playbook and the agent skills for your coding agent.

```bash
npx revturbine create
```

Then wrap your app and gate a feature. This runs in local mode, with no account:

```tsx
import { RevTurbineProvider, Gate } from '@revturbine/sdk';
import playbook from './revturbine.playbook.json';

const options = {
  localRuntime: { playbook },
  user: { id: 'user_123', plan_handle: 'free' },
};

export default function App() {
  return (
    <RevTurbineProvider options={options}>
      <Gate id="export_gate" can="advanced_export">
        <ExportButton />
      </Gate>
    </RevTurbineProvider>
  );
}
```

`<Gate>` renders its children when the user is entitled. Otherwise it renders the upgrade prompt your Playbook sets for that gate, or a plain "You don't have access to this feature" notice when it sets none, as the starter does. Change `plan_handle` to `'pro'` and the button appears. The full walkthrough, including server-side checks and connecting Stripe, is at [revturbine.com/docs](https://revturbine.com/docs).

## In this repo

| Folder | What it is |
|---|---|
| `web-sdk/` | `@revturbine/sdk` for the browser and Node, with React bindings |
| `server-python/` | The Python SDK, published as `revturbine` on PyPI |
| `server-rust/` | The Rust SDK, published as `revturbine` on crates.io |
| `server-node/` | A Node server SDK, not published yet |
| `pages-build/` | The docs site served at revturbine.com/docs |
| `examples/` | Example integrations |

Most of this repo is mirrored from RevTurbine's internal repository on each release, so changes to mirrored folders are made there.

## License

MIT. See [LICENSE](LICENSE).
