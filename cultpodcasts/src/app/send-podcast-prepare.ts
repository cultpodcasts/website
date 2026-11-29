import { Share } from './share.interface';

/** Series fields plus an optional catalogue kind learned during lookup/prepare. */
export type SendPodcastPreparedFields = {
  podcastId?: string;
  podcastName?: string;
  /** Present when lookup already knows Episode / Film / NewsReport / TvShowEpisode. */
  contentKind?: string | null;
};

/** Result of optional pre-submit work (lookup / series merge). Prefer these over throwing. */
export type SendPodcastPrepareOutcome =
  | SendPodcastPreparedFields
  | 'cancelled'
  | 'error'
  | void;

export type SendPodcastPrepareResolution =
  | { action: 'submit'; share: Share; contentKind?: string | null }
  | { action: 'cancelled' }
  | { action: 'error' };

/**
 * Attach a lookup `contentKind` to a prepare result without forcing series fields.
 * No kind leaves the series result unchanged (including `undefined`).
 */
export function prepareOutcomeWithContentKind(
  series: Pick<Share, 'podcastId' | 'podcastName'> | undefined,
  contentKind: string | null | undefined
): SendPodcastPrepareOutcome {
  if (contentKind) {
    return { ...(series ?? {}), contentKind };
  }
  return series;
}

/**
 * Page-drop prepare: optionally hit StreamMeta prepare, always surface lookup
 * `contentKind` so `noteContentKind` runs before submit even when the prepare API
 * is skipped (known podcast-service / already-known streaming).
 */
export async function pageDropPrepareOutcome(options: {
  shouldCallPrepare: boolean;
  prepare: () => Promise<unknown>;
  contentKind: string | null | undefined;
}): Promise<SendPodcastPrepareOutcome> {
  if (options.shouldCallPrepare) {
    try {
      await options.prepare();
    } catch {
      return 'error';
    }
  }
  return prepareOutcomeWithContentKind(undefined, options.contentKind);
}

/**
 * True when toolbar should call `beginBusy()` before awaiting prepare (spinner during
 * silent lookup on general drop/share). When false, `submit()` alone owns busy for POST.
 */
export function shouldBeginBusyBeforePrepare(
  prepare?: () => Promise<SendPodcastPrepareOutcome>
): boolean {
  return prepare != null;
}

/**
 * Runs optional prepare and merges series onto share. Unexpected throws become `error`
 * (not submit-error); callers should return `'cancelled' | 'error'` instead of throwing.
 */
export async function resolveSendPodcastPrepare(
  share: Share,
  prepare?: () => Promise<SendPodcastPrepareOutcome>
): Promise<SendPodcastPrepareResolution> {
  if (!prepare) {
    return { action: 'submit', share };
  }
  try {
    const prepared = await prepare();
    if (prepared === 'cancelled') {
      return { action: 'cancelled' };
    }
    if (prepared === 'error') {
      return { action: 'error' };
    }
    if (prepared) {
      const { contentKind, ...series } = prepared;
      return {
        action: 'submit',
        share: { ...share, ...series },
        ...(contentKind ? { contentKind } : {})
      };
    }
    return { action: 'submit', share };
  } catch (e) {
    console.error(e);
    return { action: 'error' };
  }
}

export type SendPodcastPrepareFlowHooks = {
  beginBusy: () => void;
  /** Update the open dialog title once prepare/lookup knows the kind. Same dialog instance. */
  noteContentKind?: (kind: string | null | undefined) => void;
  submit: (share: Share) => Promise<void>;
  onCancelled: () => void;
  onPrepareError: () => void;
  onSubmitError: (error: unknown) => void;
};

/**
 * Orchestrates early-busy → prepare → submit. Used by ToolbarComponent.sendPodcast;
 * extracted so Vitest can assert cancel / merge / busy-before-await without MatDialog.
 */
export async function runSendPodcastPrepareFlow(
  share: Share,
  prepare: (() => Promise<SendPodcastPrepareOutcome>) | undefined,
  hooks: SendPodcastPrepareFlowHooks
): Promise<void> {
  if (shouldBeginBusyBeforePrepare(prepare)) {
    hooks.beginBusy();
  }
  const resolved = await resolveSendPodcastPrepare(share, prepare);
  if (resolved.action === 'cancelled') {
    hooks.onCancelled();
    return;
  }
  if (resolved.action === 'error') {
    hooks.onPrepareError();
    return;
  }
  if (resolved.contentKind) {
    hooks.noteContentKind?.(resolved.contentKind);
  }
  try {
    await hooks.submit(resolved.share);
  } catch (e) {
    hooks.onSubmitError(e);
  }
}
