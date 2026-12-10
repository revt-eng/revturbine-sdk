// Load the released and candidate packages through each public module system.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
for (const entry of ['', '/headless']) {
  for (const [how, load] of [['import', name => import(name)], ['require', require]]) {
    const current = await load('@revturbine/sdk' + entry);
    const released = await load('@revturbine/sdk-baseline' + entry);
    for (const name of Object.keys(released)) {
      assert.ok(name in current, `${how} ${entry}: missing published export ${name}`);
      assert.equal(typeof current[name], typeof released[name], `${how} ${entry}: changed export ${name}`);
    }
    if (entry === '/headless') {
      const server = new current.RevTurbineServer({
        tenantId: 't', apiKey: 'rtk_server_key', endpoint: 'https://revturbine.com/app',
      });
      assert.equal(typeof server.createClientSession, 'function');
    }
  }
}

// The original app-supplied trial record carries no storage environment key.
const { records, nowIso, tenantId, userId, playbook } = JSON.parse(
  readFileSync(new URL('./trial-input.json', import.meta.url), 'utf8'),
);
assert.equal(Object.hasOwn(records[0], 'environment_id'), false);
const results = [];
for (const name of ['@revturbine/sdk-baseline/headless', '@revturbine/sdk/headless']) {
  const mod = await import(name);
  const sdk = new mod.RevTurbineCustomerSdk({
    runtimeMode: mod.RuntimeMode.LocalOnly,
    tenantId,
    user: { id: userId },
    localRuntime: { playbook },
    enableTrialAutoTriggers: false,
  });
  const status = await sdk.setTrialInstances(records, { nowIso });
  assert.equal(status.in_trial, true);
  results.push(status);
  sdk.dispose();
}
assert.deepEqual(results[1], results[0]);
console.log('Published runtime exports and trial behavior match through the public package.');
