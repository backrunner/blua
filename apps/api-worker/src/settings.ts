import type { ModerationConfig } from '@blua/services';

declare global {
  interface Env extends ModerationConfig {
    BETTER_AUTH_SECRET?: string;
    PUBLIC_ORIGIN?: string;
    ADMIN_USER_ID?: string;
    GITHUB_CLIENT_ID?: string;
    GITHUB_CLIENT_SECRET?: string;
    BACKUP_KEY?: string;
    MAINTENANCE_MODE?: string;
  }
}
export function publicOrigin(env: Env): string | null {
  return env.PUBLIC_ORIGIN ? new URL(env.PUBLIC_ORIGIN).origin : null;
}
