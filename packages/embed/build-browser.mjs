import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, basename } from 'node:path';
import { gzipSync } from 'node:zlib';

// Preserve the public module URLs. Each entry is standalone so a visible
// widget can start fetching its discussion after one runtime request.
const { outputFiles } = await build({
  entryPoints: {
    embed: 'src/register.ts',
    'embed/lazy': 'src/lazy.ts',
    'embed/account': 'src/account-panel.ts',
    'embed/frame': 'src/frame-client.ts',
    'embed/host': 'src/frame.ts',
    'embed/callouts': 'src/plugins/callouts.ts',
  },
  plugins: [
    {
      name: 'hosted-module-urls',
      setup(builder) {
        builder.onResolve({ filter: /^\.\/(?:account-panel|register)\.js$/ }, ({ kind, path }) => {
          if (kind !== 'dynamic-import') return;
          return {
            path: path === './register.js' ? '../embed.js' : './embed/account.js',
            external: true,
          };
        });
      },
    },
  ],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  charset: 'utf8',
  minify: true,
  outdir: 'dist/browser',
  write: false,
});

for (const file of outputFiles) {
  const bytes = gzipSync(file.contents).length;
  const name = basename(file.path);
  if ((name === 'embed.js' && bytes > 45 * 1024) || (name === 'lazy.js' && bytes > 1024)) {
    throw new Error(`${name} exceeds the initial transfer budget (${bytes} bytes gzip)`);
  }
  await mkdir(dirname(file.path), { recursive: true });
  await writeFile(file.path, file.contents);
}
