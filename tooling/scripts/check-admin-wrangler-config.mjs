import { resolve } from 'node:path';
import { unstable_readConfig } from 'wrangler';

const deploymentPath = resolve('apps/admin/wrangler.jsonc');
const typesPath = resolve('apps/admin/wrangler.types.jsonc');
const deployment = unstable_readConfig({ config: deploymentPath });
const types = unstable_readConfig({ config: typesPath });

function comparable(config) {
  return {
    assetsBinding: config.assets?.binding,
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags,
    services: config.services,
    vars: config.vars,
  };
}

if (JSON.stringify(comparable(deployment)) !== JSON.stringify(comparable(types))) {
  throw new Error('Admin deployment and type-generation Wrangler bindings have drifted.');
}

console.log('Admin Wrangler type-generation bindings verified.');
