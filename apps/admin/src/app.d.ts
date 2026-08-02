import type { Fetcher as CloudflareFetcher } from '@cloudflare/workers-types';
import '../worker-configuration.d.ts';

declare global {
  type Fetcher = CloudflareFetcher;

  namespace App {
    interface Platform {
      env: Env;
    }
  }
}

export {};
