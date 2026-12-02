import { build } from 'esbuild';
import { copyFile, cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';

const out = 'dist/package';
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const entries = [
  'index',
  'register',
  'account-panel',
  'blua-comments',
  'ssr',
  'adapters/react',
  'adapters/vue',
  'adapters/props',
  'plugins/callouts',
];
await build({
  entryPoints: entries.map((n) => 'src/' + n + '.ts'),
  outdir: out,
  outbase: 'src',
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'neutral',
  mainFields: ['module', 'main'],
  conditions: ['browser', 'module'],
  external: ['react', 'vue', 'svelte', 'lit', 'lit/*'],
  target: 'es2022',
  minify: true,
});
for (const path of await readdir('dist', { recursive: true })) {
  if (!path.startsWith('package/') && (path.endsWith('.d.ts') || path.endsWith('.d.ts.map'))) {
    await mkdir(dirname(join(out, path)), { recursive: true });
    await copyFile(join('dist', path), join(out, path));
  }
}
await copyFile('src/adapters/BluaComments.svelte', out + '/adapters/BluaComments.svelte');
await writeFile(
  out + '/adapters/BluaComments.svelte.d.ts',
  [
    "import type { Component } from 'svelte';",
    "import type { HTMLAttributes } from 'svelte/elements';",
    "import type { CommentProps } from './props.js';",
    "export type BluaCommentsSvelteProps = CommentProps & Pick<HTMLAttributes<HTMLElement>, 'id' | 'class' | 'style'>;",
    'declare const BluaComments: Component<BluaCommentsSvelteProps>;',
    'export default BluaComments;',
    '',
  ].join('\n'),
);
await cp('dist/browser/embed', out + '/browser/embed', { recursive: true });
await copyFile('dist/browser/embed.js', out + '/browser/embed.js');
const { name, version, peerDependencies, peerDependenciesMeta, dependencies } = JSON.parse(
  await readFile('package.json', 'utf8'),
);
const entry = (path) => ({ types: path + '.d.ts', default: path + '.js' });
await writeFile(
  out + '/package.json',
  JSON.stringify(
    {
      name,
      version,
      type: 'module',
      sideEffects: [
        './register.js',
        './browser/embed.js',
        './browser/embed/*.js',
        './account-panel.js',
        './chunk-*.js',
      ],
      peerDependencies,
      peerDependenciesMeta,
      dependencies: { lit: dependencies.lit },
      exports: {
        '.': entry('./index'),
        './register': entry('./register'),
        './account-panel': entry('./account-panel'),
        './browser/lazy': { types: './lazy.d.ts', default: './browser/embed/lazy.js' },
        './browser/account': {
          types: './account-panel.d.ts',
          default: './browser/embed/account.js',
        },
        './browser': { types: './register.d.ts', default: './browser/embed.js' },
        './browser/frame': { types: './frame-client.d.ts', default: './browser/embed/frame.js' },
        './browser/host': { types: './frame.d.ts', default: './browser/embed/host.js' },
        './browser/callouts': {
          types: './plugins/callouts.d.ts',
          default: './browser/embed/callouts.js',
        },
        './plugins/callouts': entry('./plugins/callouts'),
        './element': entry('./blua-comments'),
        './react': entry('./adapters/react'),
        './vue': entry('./adapters/vue'),
        './svelte': {
          types: './adapters/BluaComments.svelte.d.ts',
          svelte: './adapters/BluaComments.svelte',
          default: './adapters/BluaComments.svelte',
        },
      },
    },
    null,
    2,
  ),
);
execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', '..', '--silent'], {
  cwd: out,
  stdio: 'inherit',
});
