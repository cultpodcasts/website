/**
 * The runtime to show for a .NET duration string ("01:30:00.1234567" is "1:30:00"), or "" when the length is
 * unknown: missing, or zero to the second (#862).
 */
export function runtimeLabel(duration: string | null | undefined): string {
  const head = (duration ?? '').split('.');
  // "d.hh:mm:ss" keeps its day part; only a fraction of a second is dropped.
  const value = head.length > 1 && head[1].includes(':') ? `${head[0]}.${head[1]}` : head[0];
  if (!/[1-9]/.test(value)) {
    return '';
  }
  return value.startsWith('0') ? value.substring(1) : value;
}
