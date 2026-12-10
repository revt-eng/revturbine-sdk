import type { ConfigTargetDefaults, LegacyConfigTargetDefaults } from './headless';

const explicit: ConfigTargetDefaults = { environmentId: 'production' };
const implicit: ConfigTargetDefaults = { environmentId: 'production', environmentIdDefaulted: true };
const legacy: LegacyConfigTargetDefaults = implicit;
const current: ConfigTargetDefaults = legacy;
void explicit;
void current;
