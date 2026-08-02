export interface DependencyProbeResult {
  readonly name: string;
  readonly ok: boolean;
}

export interface ReadinessSummary {
  readonly status: 'ok' | 'degraded';
  readonly checks: readonly DependencyProbeResult[];
}

export function summarizeReadiness(checks: readonly DependencyProbeResult[]): ReadinessSummary {
  return {
    status: checks.every((check) => check.ok) ? 'ok' : 'degraded',
    checks,
  };
}
