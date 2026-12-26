import { runtimeLabel } from './runtime-label.util';

/** Compact duration for curator card meta (same formatting as the previous list templates). */
export function curatorCardDuration(duration: string): string {
  return runtimeLabel(duration);
}
