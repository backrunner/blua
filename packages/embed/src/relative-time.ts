const DIVISIONS: readonly (readonly [number, Intl.RelativeTimeFormatUnit])[] = [
  [60, 'second'],
  [60, 'minute'],
  [24, 'hour'],
  [7, 'day'],
  [4.345, 'week'],
  [12, 'month'],
];

function shortDate(time: number, locale: string | undefined): string {
  try {
    return new Date(time).toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return new Date(time).toISOString().slice(0, 10);
  }
}

// Most calls format a whole page in the same locale.
let cachedLocale: string | undefined;
let formatter: Intl.RelativeTimeFormat | undefined;

export function formatRelativeTime(iso: string, locale?: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) {
    return '';
  }

  try {
    if (!formatter || locale !== cachedLocale) {
      formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
      cachedLocale = locale;
    }
    let duration = (time - Date.now()) / 1000;
    for (const [amount, unit] of DIVISIONS) {
      if (Math.abs(duration) < amount) {
        return formatter.format(Math.round(duration), unit);
      }
      duration /= amount;
    }
    return formatter.format(Math.round(duration), 'year');
  } catch {
    // Older runtimes without RelativeTimeFormat fall back to a short date.
    return shortDate(time, locale);
  }
}
