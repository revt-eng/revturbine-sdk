import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import react from '@astrojs/react';
import starlightTypeDoc, { typeDocSidebarGroup } from 'starlight-typedoc';
import starlightLlmsTxt from 'starlight-llms-txt';
import { mdxToMarkdown } from './src/lib/mdx-to-md';
import remarkGfm from 'remark-gfm';
import { join, resolve } from 'node:path';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolveSdkVersion } from './scripts/resolve-sdk-version.mjs';
import { docsAnalyticsEnabled, docsTagManagerId } from './src/lib/docs-analytics';

const analyticsEnabled = docsAnalyticsEnabled(process.env);

// PAGES_BASE can be set by the deploy workflow.
const repoName = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? '';
const isGithubActions = process.env.GITHUB_ACTIONS === 'true';
const base = process.env.PAGES_BASE
  ?? (isGithubActions && repoName ? `/${repoName}/` : '/');

// PAGES_SITE is the public origin the build is served from. It must match the
// deployment host so the generated sitemap, llms.txt, and robots.txt emit
// absolute URLs on the right domain. Defaults to the GitHub Pages origin; the
// Vercel /docs build sets PAGES_SITE=https://revturbine.com (with PAGES_BASE=/docs).
const site = process.env.PAGES_SITE ?? 'https://revt-eng.github.io';

// Social crawlers need og:image / twitter:image as an ABSOLUTE URL on the host
// and base the page is served from (BUG-1157): `<site><base>logo.webp`, which is
// `https://revturbine.com/docs/logo.webp` on the /docs build. A root-absolute
// `/logo.webp` in a meta `content` attribute is neither absolute nor base-prefixed
// (the post-build link pass rewrites only href / src).
const socialImage = `${site.replace(/\/+$/, '')}${base.replace(/\/*$/, '/')}logo.webp`;

// Resolve @revt-eng/* packages from the isolated pages-build install so Vite
// uses this docs workspace's exact registry pins, not an outer workspace tree.
const pagesNodeModules = resolve(import.meta.dirname, 'node_modules');

// The Sandpack playground sandboxes install the real, published `@revturbine/sdk`
// from npm. Prefer the version the sibling web-sdk source declares — so the docs
// demos match the SDK the docs describe — but fall back to npm's latest published
// version when that declared version isn't on npm yet, so a failed release can't
// pin a 404ing version and blank every embed. Resolved at config-eval time and
// exposed to client code via Vite `define` (see the vite block below).
const sdkVersion = await resolveSdkVersion();

// Starlight base-prefixes its own sidebar/asset links, but NOT authored links in
// markdown content or hero `actions` frontmatter — those stay as raw `/getting-started/…`
// and break under any subpath mount (GitHub Pages /revturbine-sdk, or the proxied
// /docs). Post-build, prefix every internal root-absolute href/src that isn't already
// under the base. Base-aware (uses whatever `base` the build ran with), so it fixes
// both the GitHub Pages and the /docs (Vercel) builds. No trailing-slash dependency.
function baseAbsoluteInternalLinks(base, site) {
  const b = base.replace(/\/+$/, ''); // '/docs' or '/revturbine-sdk' (or '' at root)
  return {
    name: 'base-absolute-internal-links',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        if (!b) return; // nothing to do when served at the root
        const root = fileURLToPath(dir);
        const prefix = (p) =>
          p === b || p.startsWith(b + '/') ? null : b + p; // null = already based
        const rewrite = (html) =>
          html
            // Astro's redirect template uses an absolute canonical URL. Update it
            // only when it matches the same root-relative redirect destination.
            .replace(
              /(<meta http-equiv="refresh" content="\d+;url=(\/(?!\/)[^"]*)">\s*<meta name="robots" content="noindex">\s*<link rel="canonical" href=")([^"]*)"/g,
              (m, pre, destination, canonical) => {
                const based = prefix(destination);
                if (!based || canonical !== new URL(destination, site).href) return m;
                return `${pre}${new URL(based, site).href}"`;
              },
            )
            // href/src links
            .replace(/(href|src)="(\/(?!\/)[^"]*)"/g, (m, attr, p) => {
              const np = prefix(p);
              return np ? `${attr}="${np}"` : m;
            })
            // meta-refresh redirect targets, e.g. <meta http-equiv="refresh"
            // content="0;url=/api/readme/"> (Astro `redirects` destinations aren't
            // base-prefixed, so they'd 404 under a subpath mount)
            .replace(/(content="\d+;\s*url=)(\/(?!\/)[^"]*)"/gi, (m, pre, p) => {
              const np = prefix(p);
              return np ? `${pre}${np}"` : m;
            });
        // The llms artifacts are MARKDOWN, not HTML, and they bypass the render
        // pass entirely: `starlightLlmsTxt` runs with `rawContent: true` (see
        // its config below for why), so authored links reach them exactly as
        // written — 187 root-absolute `](/guides/…)` links that 404 under any
        // subpath mount. These are the files written FOR agents, which makes a
        // dead link in them worse than one on a page a human can navigate
        // around. The same pass strips the MDX-isms rawContent leaves behind
        // (imports, `export const code = …`, <Aside>/<Tabs>/<LiveExample>) —
        // see src/lib/mdx-to-md.ts.
        const rewriteMarkdown = (text) =>
          mdxToMarkdown(text).replace(/\]\((\/(?!\/)[^)\s]*)\)/g, (m, p) => {
            const np = prefix(p);
            return np ? `](${np})` : m;
          });
        const walk = async (d) => {
          for (const e of await readdir(d, { withFileTypes: true })) {
            const p = join(d, e.name);
            if (e.isDirectory()) await walk(p);
            else if (e.name.endsWith('.html'))
              await writeFile(p, rewrite(await readFile(p, 'utf8')));
            else if (/^llms.*\.txt$/.test(e.name))
              await writeFile(p, rewriteMarkdown(await readFile(p, 'utf8')));
          }
        };
        await walk(root);
      },
    },
  };
}

export default defineConfig({
  site,
  base,
  // MDX does not inherit Astro's `gfm` shorthand, so `.mdx` pages lose GFM
  // tables (plus strikethrough, task lists, autolinks) that `.md` pages get for
  // free — which rendered every `.mdx` table as raw `| … |` text. Register
  // remark-gfm explicitly so it applies to both `.md` and `.mdx`.
  markdown: {
    remarkPlugins: [remarkGfm],
  },
  redirects: {
    '/concepts/integration-points/': '/guides/placements/',
    '/api/': '/api/readme/',
    // The Quickstart merged into Start (one happy path); keep old links working.
    '/getting-started/quickstart/': '/',
    // ST-447: standalone upgrade article retired; closest current guide is Placements.
    '/guides/sdk-upgrades/': '/guides/placements/',
    '/guides/paywall-host/': '/guides/placements/',
  },
  vite: {
    define: {
      'import.meta.env.PUBLIC_SDK_VERSION': JSON.stringify(sdkVersion),
      'import.meta.env.PUBLIC_DOCS_ANALYTICS': JSON.stringify(String(analyticsEnabled)),
    },
    resolve: {
      alias: {
        '@revt-eng/core': resolve(pagesNodeModules, '@revt-eng/core'),
        '@revt-eng/schema': resolve(pagesNodeModules, '@revt-eng/schema'),
        '@revt-eng/schema-external': resolve(pagesNodeModules, '@revt-eng/schema-external'),
      },
    },
  },
  integrations: [
    baseAbsoluteInternalLinks(base, site),
    starlight({
      title: 'RevTurbine Docs',
      description: 'Placement decisioning, entitlement checks, and usage tracking for web applications.',
      logo: {
        src: './public/logo.webp',
        alt: 'RevTurbine',
        replacesTitle: false,
      },
      favicon: '/favicon.png',
      customCss: ['./src/styles/custom.css'],
      components: {
        SiteTitle: './src/components/SiteTitle.astro',
        SkipLink: './src/components/DocsSkipLink.astro',
      },
      social: [
        { icon: 'github', label: 'GitHub', href: 'https://github.com/revt-eng/revturbine-sdk' },
      ],
      head: [
        ...(analyticsEnabled ? [{
          tag: 'script',
          content: `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${docsTagManagerId}');`,
        }] : []),
        // OpenGraph defaults
        { tag: 'meta', attrs: { property: 'og:type', content: 'website' } },
        { tag: 'meta', attrs: { property: 'og:site_name', content: 'RevTurbine Docs' } },
        { tag: 'meta', attrs: { property: 'og:image', content: socialImage } },
        { tag: 'meta', attrs: { name: 'twitter:image', content: socialImage } },
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary' } },
        { tag: 'meta', attrs: { name: 'twitter:site', content: '@revturbine' } },
      ],
      pagefind: {
        // Pagefind is enabled by default in Starlight; configure ranking
      },
      plugins: [
        // Auto-generates /llms.txt (curated index), /llms-full.txt (all docs as a
        // single markdown file), and /llms-small.txt from the actual page content —
        // so they never drift from the docs the way a hand-maintained file does.
        starlightLlmsTxt({
          projectName: 'RevTurbine SDK',
          description:
            'Placement decisioning, entitlement checks, and usage tracking for web applications.',
          details:
            'RevTurbine is the monetization engine for product-led SaaS: show upgrade ' +
            'prompts, gate features, enforce usage limits, and run the full decision ' +
            'engine client-side with no backend.',
          // Emit the raw markdown source rather than rendering each page through the
          // plugin's Astro container. Required because ~20 docs pages (components/*,
          // playground/*) embed slot-gallery / Sandpack React components via
          // `client:only="react"`, and the plugin's container only registers the
          // astro:jsx renderer — so rendering them throws NoMatchingRenderer and
          // fails the whole /llms-full.txt route. rawContent skips that render pass.
          // Trade-off: llms-full/llms-small carry raw MDX (import lines, JSX tags)
          // instead of cleaned markdown. See the plugin's rawContent option docs.
          rawContent: true,
          // rawContent also skips minification, so without an exclude list
          // llms-small.txt came out the same size as llms-full.txt. Leave the
          // generated API reference out of the abridged bundle; it stays in
          // llms-full.txt and on the /api/ pages.
          exclude: ['api', 'api/**'],
        }),
        starlightTypeDoc({
          entryPoints: ['../web-sdk/index.ts'],
          tsconfig: './tsconfig.typedoc.json',
          typeDoc: {
            skipErrorChecking: true,
            excludePrivate: true,
            excludeProtected: true,
            excludeInternal: true,
            excludeExternals: true,
            excludeNotDocumented: true,
            disableSources: true,
            externalPattern: ['**/node_modules/**'],
          },
          sidebar: {
            label: 'API Reference',
            collapsed: true,
          },
        }),
      ],
      sidebar: [
        {
          label: 'Start',
          items: [
            { label: 'Start here', link: '/' },
            { label: 'Recommended API Path', slug: 'getting-started/api-overview' },
            { label: 'Connect Your Existing Users', slug: 'getting-started/existing-users' },
            { label: 'Installation', slug: 'getting-started/installation' },
            { label: 'Initialize the SDK', slug: 'getting-started/initialization' },
            { label: 'React Integration', slug: 'getting-started/react' },
            { label: 'Server-Side Integration', slug: 'getting-started/server-side' },
            { label: 'Cloud and Edge Examples', slug: 'guides/cloud-entitlements' },
            { label: 'Python SDK', slug: 'getting-started/python' },
            { label: 'Rust SDK', slug: 'getting-started/rust' },
          ],
        },
        { label: 'RevTurbineUserContext', slug: 'user-context' },
        {
          label: 'Concepts',
          items: [
            { label: 'Core Concepts', slug: 'concepts/core-concepts' },
            { label: 'Entitlements and Permissions', slug: 'concepts/entitlements-and-permissions' },
            { label: 'Runtime and Playbook', slug: 'concepts/runtime-and-playbook' },
            { label: 'Client vs Server Enforcement', slug: 'concepts/enforcement' },
            { label: 'What Owns What', slug: 'concepts/source-of-truth' },
          ],
        },
        {
          label: 'Guides',
          items: [
            { label: 'Replace Plan Checks', slug: 'guides/migrate-plan-checks' },
            { label: 'Billing & Stripe', slug: 'guides/billing' },
            { label: 'Client Sessions', slug: 'guides/client-sessions' },
            { label: 'Runtime Modes', slug: 'guides/runtime-modes' },
            { label: 'Entitlements', slug: 'guides/entitlements' },
            { label: 'Placements', slug: 'guides/placements' },
            { label: 'Placement Cookbook', slug: 'guides/placement-cookbook' },
            { label: 'Interactive Playground', slug: 'playground' },
            { label: 'Events & Analytics', slug: 'guides/events' },
            { label: 'Run an Experiment', slug: 'guides/experiments' },
            { label: 'Beyond Gating', slug: 'guides/beyond-gating' },
            { label: 'Add RevTurbine with a Coding Agent', slug: 'guides/coding-agent' },
            { label: 'Error Handling', slug: 'guides/error-handling' },
            { label: 'Headless API', slug: 'guides/headless-api' },
            // Tutorials (step-by-step) folded in from the former standalone Tutorials section.
            { label: 'Tutorial: Add an Upgrade Button', slug: 'tutorials/upgrade-button' },
            { label: 'Tutorial: Protect a Cloud Export', slug: 'tutorials/vercel-edge-entitlements' },
            { label: 'Tutorial: Show a Banner Placement', slug: 'tutorials/banner-placement' },
            { label: 'Tutorial: Gate a Premium Feature', slug: 'tutorials/gate-premium-feature' },
            { label: 'Tutorial: Track Usage & Quota Meter', slug: 'tutorials/usage-quota-meter' },
            { label: 'Tutorial: Warn About Low Credits', slug: 'tutorials/low-credits-warning' },
            { label: 'Tutorial: Trial-Ending Countdown', slug: 'tutorials/trial-ending-nudge' },
            { label: 'Tutorial: Recover a Failed Payment', slug: 'tutorials/payment-recovery' },
          ],
        },
        {
          label: 'Operate',
          items: [
            { label: 'Production Readiness', slug: 'operate/production-readiness' },
            { label: 'Debugging Decisions', slug: 'operate/debugging' },
            { label: 'Troubleshooting', slug: 'guides/troubleshooting' },
          ],
        },
        {
          label: 'Advanced',
          collapsed: true,
          items: [
            { label: 'Provider Architecture', slug: 'concepts/providers' },
            { label: 'Custom Slot Types', slug: 'guides/custom-slots' },
            { label: 'Theming', slug: 'guides/theming' },
          ],
        },
        {
          label: 'Reference',
          items: [
            { label: 'Configuration', slug: 'reference/configuration' },
            { label: 'Playbook Field Map', slug: 'reference/playbook-map' },
            { label: 'CLI', slug: 'reference/cli' },
            { label: 'Error Codes', slug: 'reference/errors' },
            { label: 'Compatibility Matrix', slug: 'reference/compatibility' },
            { label: 'Changelog', link: 'https://github.com/revt-eng/revturbine-sdk/blob/main/CHANGELOG.md' },
          ],
        },
        typeDocSidebarGroup,
      ],
    }),
    react(),
  ],
});
