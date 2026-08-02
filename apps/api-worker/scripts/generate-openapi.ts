import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { format, resolveConfig } from 'prettier';

import { createApiApp } from '../src/app.js';

const document = createApiApp().getOpenAPIDocument({
  openapi: '3.1.0',
  info: {
    title: 'Blua API',
    version: '0.0.0',
    description: 'Cloudflare-native comment service API',
  },
});

const outputDirectory = resolve(import.meta.dirname, '../openapi');
const outputPath = resolve(outputDirectory, 'openapi.json');
const prettierConfig = await resolveConfig(outputPath);
const serializedDocument = await format(JSON.stringify(document), {
  ...prettierConfig,
  filepath: outputPath,
});

if (process.argv.includes('--check')) {
  const currentDocument = await readFile(outputPath, 'utf8');
  if (currentDocument !== serializedDocument) {
    throw new Error('OpenAPI artifact is stale. Run `pnpm openapi:generate`.');
  }
} else {
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(outputPath, serializedDocument, 'utf8');
}
