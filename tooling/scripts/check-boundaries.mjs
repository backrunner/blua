import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const packageRoots = ['apps', 'packages'];

const forbiddenDependencies = new Map([
  [
    '@blua/domain',
    [/^hono$/, /^drizzle-/, /^@sveltejs\//, /^svelte$/, /^@cloudflare\//, /^wrangler$/],
  ],
  [
    '@blua/contracts',
    [/^hono$/, /^drizzle-/, /^@sveltejs\//, /^svelte$/, /^@cloudflare\//, /^wrangler$/],
  ],
]);

const manifests = [];
for (const packageRoot of packageRoots) {
  const directory = join(root, packageRoot);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestPath = join(directory, entry.name, 'package.json');
    try {
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      manifests.push({ manifest, manifestPath });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') continue;
      throw error;
    }
  }
}

const failures = [];
for (const { manifest, manifestPath } of manifests) {
  const rules = forbiddenDependencies.get(manifest.name);
  if (!rules) continue;

  const dependencies = {
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.peerDependencies,
  };
  for (const dependency of Object.keys(dependencies)) {
    if (rules.some((rule) => rule.test(dependency))) {
      failures.push(`${manifest.name} must not depend on ${dependency} (${manifestPath})`);
    }
  }
}

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Dependency boundaries verified for ${manifests.length} workspace packages.`);
}
