#!/usr/bin/env node
// Run beside packed-consumer fixtures without importing the current SDK renderer.
// argv: consumer-root candidate-dir historic-dir canonical-dir sdk-tarball receipt
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const { execFileSync } = require('node:child_process');
const [consumerRoot, candidateDir, historicDir, canonicalDir, tarball, receiptPath] = process.argv.slice(2);
assert(receiptPath, 'Expected six explicit fixture/artifact paths');
const load = createRequire(path.resolve(consumerRoot, 'package.json'));
const sdkRoot = path.dirname(load.resolve('@revturbine/sdk/package.json'));
const sdkPackage = JSON.parse(fs.readFileSync(path.join(sdkRoot, 'package.json')));
assert.equal(sdkPackage.name, '@revturbine/sdk');
assert.equal(sdkPackage.version, '0.18.0');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const archiveEntries = execFileSync('tar', ['-tzf', tarball], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }).trim().split('\n');
const runtimeEntries = archiveEntries.filter(file => /^package\//.test(file) && (file.endsWith('.js') || file.endsWith('.cjs') || file.endsWith('.mjs') || file === 'package/package.json'));
const runtimeFiles = runtimeEntries.map(file => {
  const original = execFileSync('tar', ['-xOzf', tarball, file], { maxBuffer: 32 * 1024 * 1024 });
  const installed = fs.readFileSync(path.join(sdkRoot, file.slice('package/'.length)));
  assert(original.equals(installed), 'Installed archived implementation differs from original tarball');
  return { file: file.slice('package/'.length), sha256: digest(installed) };
});
let networkAttempts = 0;
const refuseNetwork = () => { networkAttempts += 1; throw new Error('Network is forbidden in archived renderer proof'); };
global.fetch = refuseNetwork;
for (const module of ['node:http', 'node:https']) {
  const transport = require(module);
  transport.request = refuseNetwork;
  transport.get = refuseNetwork;
}
const { JSDOM } = load('jsdom');
const dom = new JSDOM('<body/>', { url: 'https://renderer.example.invalid' });
global.window = dom.window;
global.document = dom.window.document;
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = load('react');
const { createRoot } = load('react-dom/client');
const { PlacementRenderer, PlacementTypeRegistry, CtaResolverRegistry } = load('@revturbine/sdk');
const h = React.createElement;
function LegacySlot({ content, uiPath, onCtaClick, onSecondaryCtaClick }) {
  return h('section', { 'data-action': uiPath.type },
    h('button', { onClick: onCtaClick }, content.cta_label),
    content.secondary_cta_label ? h('button', { onClick: onSecondaryCtaClick }, content.secondary_cta_label) : null);
}
async function render(placement) {
  const before = JSON.stringify(placement);
  const registry = new PlacementTypeRegistry();
  registry.register({ id: placement.surface.template, componentType: placement.surface.type,
    label: 'Legacy consumer', description: 'Archived reader compatibility', component: LegacySlot });
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container), actions = [], indexes = [];
  try {
    await React.act(async () => root.render(h(PlacementRenderer, { placement, registry,
      ctaResolvers: new CtaResolverRegistry(), onCtaClick: value => actions.push(value),
      onSecondaryCtaClick: value => actions.push(value), onCtaActivate: value => indexes.push(value) })));
    const html = container.innerHTML;
    const labels = [...container.querySelectorAll('button')].map(button => button.textContent);
    for (const button of container.querySelectorAll('button')) await React.act(async () => button.click());
    assert.equal(JSON.stringify(placement), before, 'Archived rendering mutated input');
    return { html, labels, actions, indexes };
  } finally {
    await React.act(async () => root.unmount());
    container.remove();
  }
}
function read(directory, name) {
  const file = path.join(directory, name + '.ts.json'), bytes = fs.readFileSync(file);
  return { file, sha256: digest(bytes), decisions: JSON.parse(bytes) };
}
function legacyProjection(decisions) {
  const projected = structuredClone(decisions);
  for (const entry of projected) {
    assert(Array.isArray(entry.result?.output?.ctas));
    for (const cta of entry.result.output.ctas) {
      assert(cta.config && typeof cta.config === 'object' && !Array.isArray(cta.config), 'Actual new output must contain config');
      delete cta.config;
    }
  }
  return projected;
}
(async () => {
  const results = [];
  for (const name of ['placement_secondary_cta', 'placement_legacy_consumer_compat', 'placement_cta_config_passthrough']) {
    const current = read(candidateDir, name);
    const projected = legacyProjection(current.decisions);
    const hasHistorical = name !== 'placement_cta_config_passthrough';
    const historic = hasHistorical ? read(historicDir, name) : null;
    if (historic) {
      const expected = name === 'placement_secondary_cta'
        ? '53ad5b59e6d078e2d1fb701e5bddb65b9a1482377520d8ce39f69f8fd37c7fce'
        : '2ad9dc08192ab09c26f28112edf57591bae1c0f7efde17997baf7d068224b586';
      assert.equal(historic.sha256, expected, 'Immutable historical oracle changed');
      assert.deepEqual(projected, historic.decisions, 'Complete historical projection changed');
      assert.equal(JSON.stringify(projected), JSON.stringify(historic.decisions), 'Historical ordered JSON changed');
    }
    const canonical = name === 'placement_secondary_cta' ? null : read(canonicalDir, name);
    const calls = [];
    for (let i = 0; i < current.decisions.length; i += 1) {
      const currentRender = await render(current.decisions[i].result.output);
      const oldRender = await render((historic?.decisions ?? projected)[i].result.output);
      assert.deepEqual(currentRender, oldRender, 'Extra config changed archived labels/paths/callbacks/indexes/markup');
      if (canonical) assert.deepEqual(await render(canonical.decisions[i].result.output), currentRender, 'Canonical producer artifact renderer result differs');
      calls.push({ index: i, labels: currentRender.labels, paths: currentRender.actions,
        activationIndexes: currentRender.indexes, markupSha256: digest(currentRender.html) });
    }
    results.push({ name, candidateSha256: current.sha256, historicalSha256: historic?.sha256 ?? null,
      canonicalSha256: canonical?.sha256 ?? null, comparison: historic ? 'immutable complete historical output' : 'config-only omission control', calls });
  }
  assert.equal(networkAttempts, 0);
  const receipt = { schema: 'revt.archived-cta-renderer/2', observedAt: new Date().toISOString(), node: process.version,
    sdk: { name: sdkPackage.name, version: sdkPackage.version, tarballSha256: digest(fs.readFileSync(tarball)), runtimeFiles },
    react: load('react/package.json').version, reactDom: load('react-dom/package.json').version,
    jsdom: load('jsdom/package.json').version, networkAttempts, cases: results,
    classification: 'archived renderer applied to the supplied candidate and historical decision fixtures' };
  fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({ version: sdkPackage.version, scenarios: results.length,
    calls: results.reduce((sum, row) => sum + row.calls.length, 0), networkAttempts, receiptPath }));
  dom.window.close();
})().catch(error => { console.error(error); process.exitCode = 1; dom.window.close(); });
