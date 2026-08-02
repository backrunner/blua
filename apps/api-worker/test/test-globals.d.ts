import type { ExpectStatic } from '@vitest/expect';
import type { SuiteAPI, TestAPI } from '@vitest/runner';
import type { beforeEach as vitestBeforeEach } from 'vitest';

declare global {
  const describe: SuiteAPI;
  const expect: ExpectStatic;
  const it: TestAPI;
  const beforeEach: typeof vitestBeforeEach;
}

export {};
