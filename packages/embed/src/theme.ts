// Sakura-pink + cream theme tokens ("tidy & cute") shared with the admin
// console. The component maps each `--blua-*` token to an internal
// `--blua-auto-*` variable: user-set `--blua-*` always wins, otherwise the
// auto value follows `prefers-color-scheme` (light default, dark override).
export const BLUA_DEFAULT_THEME = {
  '--blua-color-canvas': 'oklch(0.982 0.009 90)',
  '--blua-color-surface': 'oklch(1 0 0)',
  '--blua-color-surface-soft': 'oklch(0.968 0.012 85)',
  '--blua-color-surface-hover': 'oklch(0.955 0.018 60)',
  '--blua-color-text': 'oklch(0.33 0.02 60)',
  '--blua-color-text-muted': 'oklch(0.5 0.02 60)',
  '--blua-color-text-subtle': 'oklch(0.57 0.018 60)',
  '--blua-color-border': 'oklch(0.915 0.014 75)',
  '--blua-color-primary': 'oklch(0.68 0.14 12)',
  '--blua-color-primary-hover': 'oklch(0.62 0.155 12)',
  '--blua-color-primary-soft': 'oklch(0.955 0.028 12)',
  '--blua-color-primary-ink': 'oklch(1 0 0)',
  '--blua-color-accent': 'oklch(0.6 0.13 12)',
  '--blua-color-focus': 'oklch(0.62 0.14 12)',
  '--blua-color-success': 'oklch(0.62 0.12 160)',
  '--blua-color-success-soft': 'oklch(0.94 0.045 160)',
  '--blua-color-warning': 'oklch(0.66 0.12 75)',
  '--blua-color-warning-soft': 'oklch(0.955 0.045 90)',
  '--blua-color-danger': 'oklch(0.58 0.16 25)',
  '--blua-color-danger-soft': 'oklch(0.95 0.025 25)',
  '--blua-avatar-pink-bg': 'oklch(0.92 0.05 12)',
  '--blua-avatar-pink-ink': 'oklch(0.47 0.09 12)',
  '--blua-avatar-mint-bg': 'oklch(0.92 0.05 160)',
  '--blua-avatar-mint-ink': 'oklch(0.46 0.09 165)',
  '--blua-avatar-sky-bg': 'oklch(0.92 0.045 230)',
  '--blua-avatar-sky-ink': 'oklch(0.47 0.09 235)',
  '--blua-avatar-lilac-bg': 'oklch(0.92 0.045 300)',
  '--blua-avatar-lilac-ink': 'oklch(0.48 0.09 300)',
  '--blua-avatar-butter-bg': 'oklch(0.93 0.055 90)',
  '--blua-avatar-butter-ink': 'oklch(0.47 0.09 80)',
  '--blua-avatar-peach-bg': 'oklch(0.93 0.05 45)',
  '--blua-avatar-peach-ink': 'oklch(0.48 0.1 40)',
  '--blua-avatar-rose-bg': 'oklch(0.92 0.05 350)',
  '--blua-avatar-rose-ink': 'oklch(0.47 0.09 350)',
  '--blua-avatar-aqua-bg': 'oklch(0.92 0.045 195)',
  '--blua-avatar-aqua-ink': 'oklch(0.46 0.09 200)',
  '--blua-font-family': "ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, sans-serif",
  '--blua-font-mono': "ui-monospace, 'SFMono-Regular', Consolas, monospace",
  '--blua-radius-control': '12px',
  '--blua-radius-card': '18px',
  '--blua-radius-avatar': '14px',
  '--blua-shadow-card':
    '0 1px 2px oklch(0.4 0.03 40 / 0.05), 0 10px 30px oklch(0.4 0.03 40 / 0.08)',
  '--blua-shadow-control':
    '0 1px 2px oklch(0.4 0.03 40 / 0.06), 0 4px 12px oklch(0.4 0.03 40 / 0.07)',
} as const;

export type BluaThemeToken = keyof typeof BLUA_DEFAULT_THEME;
export type BluaThemeTokens = Readonly<Partial<Record<BluaThemeToken, string>>>;
export type BluaThemeMode = 'auto' | 'light' | 'dark';

// Same token names as the light theme; applied under
// `@media (prefers-color-scheme: dark)` via the `--blua-auto-*` indirection.
export const BLUA_DARK_THEME: Record<BluaThemeToken, string> = {
  '--blua-color-canvas': 'oklch(0.235 0.012 55)',
  '--blua-color-surface': 'oklch(0.27 0.013 55)',
  '--blua-color-surface-soft': 'oklch(0.3 0.014 55)',
  '--blua-color-surface-hover': 'oklch(0.33 0.015 55)',
  '--blua-color-text': 'oklch(0.94 0.008 75)',
  '--blua-color-text-muted': 'oklch(0.78 0.01 70)',
  '--blua-color-text-subtle': 'oklch(0.7 0.012 70)',
  '--blua-color-border': 'oklch(0.35 0.015 55)',
  '--blua-color-primary': 'oklch(0.78 0.11 12)',
  '--blua-color-primary-hover': 'oklch(0.83 0.1 12)',
  '--blua-color-primary-soft': 'oklch(0.33 0.03 12)',
  '--blua-color-primary-ink': 'oklch(0.235 0.012 55)',
  '--blua-color-accent': 'oklch(0.8 0.1 12)',
  '--blua-color-focus': 'oklch(0.78 0.11 12)',
  '--blua-color-success': 'oklch(0.75 0.11 160)',
  '--blua-color-success-soft': 'oklch(0.32 0.03 160)',
  '--blua-color-warning': 'oklch(0.78 0.11 80)',
  '--blua-color-warning-soft': 'oklch(0.34 0.03 80)',
  '--blua-color-danger': 'oklch(0.72 0.14 25)',
  '--blua-color-danger-soft': 'oklch(0.34 0.035 25)',
  '--blua-avatar-pink-bg': 'oklch(0.34 0.04 12)',
  '--blua-avatar-pink-ink': 'oklch(0.86 0.06 12)',
  '--blua-avatar-mint-bg': 'oklch(0.34 0.04 160)',
  '--blua-avatar-mint-ink': 'oklch(0.85 0.06 165)',
  '--blua-avatar-sky-bg': 'oklch(0.34 0.04 230)',
  '--blua-avatar-sky-ink': 'oklch(0.86 0.06 235)',
  '--blua-avatar-lilac-bg': 'oklch(0.34 0.04 300)',
  '--blua-avatar-lilac-ink': 'oklch(0.86 0.06 300)',
  '--blua-avatar-butter-bg': 'oklch(0.34 0.045 90)',
  '--blua-avatar-butter-ink': 'oklch(0.87 0.06 80)',
  '--blua-avatar-peach-bg': 'oklch(0.34 0.045 45)',
  '--blua-avatar-peach-ink': 'oklch(0.86 0.06 40)',
  '--blua-avatar-rose-bg': 'oklch(0.34 0.04 350)',
  '--blua-avatar-rose-ink': 'oklch(0.86 0.06 350)',
  '--blua-avatar-aqua-bg': 'oklch(0.34 0.04 195)',
  '--blua-avatar-aqua-ink': 'oklch(0.85 0.06 200)',
  '--blua-font-family': "ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, sans-serif",
  '--blua-font-mono': "ui-monospace, 'SFMono-Regular', Consolas, monospace",
  '--blua-radius-control': '12px',
  '--blua-radius-card': '18px',
  '--blua-radius-avatar': '14px',
  '--blua-shadow-card': '0 1px 2px oklch(0.1 0.01 40 / 0.4), 0 10px 30px oklch(0.1 0.01 40 / 0.5)',
  '--blua-shadow-control':
    '0 1px 2px oklch(0.1 0.01 40 / 0.45), 0 4px 12px oklch(0.1 0.01 40 / 0.5)',
};

export const BLUA_THEME_TOKEN_NAMES = Object.freeze(
  Object.keys(BLUA_DEFAULT_THEME) as BluaThemeToken[],
);
