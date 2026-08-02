import type { ExpectStatic } from '@vitest/expect';
import type { SuiteAPI, TestAPI } from '@vitest/runner';

declare global {
  const describe: SuiteAPI;
  const expect: ExpectStatic;
  const it: TestAPI;
}

export {};
