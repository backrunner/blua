import { access } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const workers = ['admin', 'api-worker', 'assets-worker', 'jobs-worker'];
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const valueAfter = (flag) => {
  const index = args.indexOf(flag);
  return index === -1 ? undefined : args[index + 1];
};

if (has('--list')) {
  for (const worker of workers) console.log(worker);
  process.exit(0);
}

const selected = has('--all') ? workers : [valueAfter('--worker')].filter(Boolean);
if (selected.length === 0) {
  throw new Error('Use --list, --all, or --worker <name>.');
}

for (const worker of selected) {
  if (!workers.includes(worker) || !/^[a-z][a-z0-9-]+$/.test(worker)) {
    throw new Error(`Unknown or unsafe worker name: ${worker}`);
  }
}

if (!has('--dry-run')) {
  throw new Error('Remote deployment is intentionally disabled until M0 staging resources exist.');
}

for (const worker of selected) {
  const config = resolve(`apps/${worker}/wrangler.jsonc`);
  await access(config);

  await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(
      'pnpm',
      [
        'exec',
        'wrangler',
        'deploy',
        '--dry-run',
        '--config',
        config,
        '--outdir',
        resolve(`apps/${worker}/dist`),
      ],
      { stdio: 'inherit' },
    );
    child.on('error', rejectPromise);
    child.on('exit', (code) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`${worker} dry-run exited with code ${String(code)}`));
    });
  });
}
