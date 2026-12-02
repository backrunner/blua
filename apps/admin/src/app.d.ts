import type { Locale } from '@blua/embed';
import type { Fetcher as CloudflareFetcher } from '@cloudflare/workers-types';
import '../worker-configuration.d.ts';

declare global {
  type Fetcher = CloudflareFetcher;

  namespace App {
    interface Locals {
      locale: Locale;
    }
    interface Platform {
      req?: { bluaApiFetch?: (request: Request) => Response | Promise<Response> };
    }
  }
}

export {};
