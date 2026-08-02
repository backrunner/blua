export interface SafeErrorLog {
  readonly event: string;
  readonly requestId: string;
  readonly errorClass: string;
  readonly method?: string;
  readonly route?: string;
}

export function classifyError(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}

export function logSafeError(entry: SafeErrorLog): void {
  console.error(JSON.stringify(entry));
}
