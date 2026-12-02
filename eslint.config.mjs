import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const typeChecked = tseslint.configs.recommendedTypeChecked.map((config) => ({
  ...config,
  files: ['**/*.ts'],
}));

const stylistic = tseslint.configs.stylisticTypeChecked.map((config) => ({
  ...config,
  files: ['**/*.ts'],
}));

export default tseslint.config(
  {
    ignores: [
      '.agents/**',
      'apps/api-worker/public/embed.js',
      'apps/api-worker/public/embed/**',
      '**/.svelte-kit/**',
      '**/.turbo/**',
      '**/.wrangler/**',
      '**/build/**',
      '**/coverage/**',
      '**/dist/**',
      '**/openapi/openapi.json',
      '**/worker-configuration.d.ts',
      '**/node_modules/**',
      'tooling/eslint-default-project.ts',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.cjs', '**/*.js', '**/*.mjs'],
    languageOptions: {
      globals: globals.node,
    },
  },
  ...typeChecked,
  ...stylistic,
  ...svelte.configs.recommended,
  {
    files: ['**/*.ts', '**/*.svelte'],
    plugins: {
      '@typescript-eslint': tseslint.plugin,
    },
    languageOptions: {
      parserOptions: {
        extraFileExtensions: ['.svelte'],
        projectService: {
          allowDefaultProject: ['apps/*/scripts/*.ts', 'apps/*/vitest.config.ts'],
          defaultProject: 'tooling/tsconfig.eslint.json',
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/only-throw-error': 'error',
    },
  },
  {
    files: ['**/*.svelte'],
    languageOptions: {
      globals: globals.browser,
      parserOptions: {
        parser: tseslint.parser,
      },
    },
  },
  {
    files: ['packages/*/test/*.ts'],
    languageOptions: {
      parserOptions: {
        project: ['packages/*/tsconfig.test.json'],
        projectService: false,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  prettier,
);
