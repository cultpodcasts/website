import { AbstractControl, FormControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import {
  additionalYouTubeChannelRows,
  normaliseAdditionalYouTubeChannels,
  sameAdditionalChannels,
  type AdditionalYouTubeChannelRow
} from './catalogue-parent-edit';
import { EditPodcastForm } from './edit-podcast-form.interface';
import { EditPodcastPost } from './edit-podcast-post.interface';
import { Podcast } from './podcast.interface';
import { blueskyHandleError, normaliseHandles, normaliseHashTags, twitterHandleError } from './social-handles.util';
import { PodcastServiceType } from './podcast-service-type.enum';

export { asEmptyString, asStringArray } from './form-value.util';

/**
 * Pure helpers shared by add-podcast-dialog and edit-podcast-dialog.
 * Kept free of HttpClient/Auth0/dialog concerns so they stay easily testable;
 * dialog-specific wiring (loading, submit payload assembly, conflict/not-found handling,
 * PUT vs POST, load-by-id vs load-by-name) stays in the dialogs.
 */

export function noCompareFunction(): number {
  return 0;
}

/** Tab indices shared by add/edit podcast and edit news/TV parent dialogs (Details … Meta, Regexs; Identity last on TV). */
export const PODCAST_DETAILS_TAB_INDEX = 0;
/** Social tab on the edit news organisation / TV show dialogs. */
export const CATALOGUE_PARENT_SOCIAL_TAB_INDEX = 3;
export const PODCAST_META_TAB_INDEX = 4;
/** Tab index of Regexs in add/edit podcast dialogs (Details … Meta, then Regexs). */
export const PODCAST_REGEXS_TAB_INDEX = 5;
/** Identity tab on edit TV show dialog (after Regexs). */
export const CATALOGUE_PARENT_IDENTITY_TAB_INDEX = 6;

/**
 * RPP #1177: a podcast, news organisation or TV show with a YouTube playlist id indexes every video in that playlist,
 * whichever channel uploaded it, and its YouTube channel id is not used for indexing. Blank or whitespace is no playlist.
 */
export function youTubePlaylistReplacesChannel(playlistId: string | null | undefined): boolean {
  return !!(playlistId && playlistId.trim().length > 0);
}

/** Hint shown under the YouTube channel id while a playlist id is set (RPP #1177). */
export const youTubeChannelIgnoredHint = "Not used for indexing while a playlist id is set: every video in the playlist is indexed. Still used to match submitted and discovered videos.";

/**
 * Backend indexes when IndexAllEpisodes OR a non-whitespace EpisodeIncludeTitleRegex
 * (`IsNullOrWhiteSpace`). Validity is not checked on save; an empty/whitespace pattern
 * does not override Index All Episodes.
 */
export function includeTitleRegexBlocksIndexAllEpisodes(value: string | null | undefined): boolean {
  return !!(value && value.trim().length > 0);
}

/**
 * When include-title regex is non-empty, force Index All Episodes off and disable the
 * control (matches PodcastChangeApplier clearing IndexAllEpisodes when a pattern is set).
 */
export function syncIndexAllEpisodesWithIncludeTitleRegex(
  indexAllEpisodes: FormControl<boolean>,
  episodeIncludeTitleRegex: FormControl<string>,
  onBlockedChange?: (blocked: boolean) => void,
): { apply: () => void; unsubscribe: () => void } {
  const apply = () => {
    const blocked = includeTitleRegexBlocksIndexAllEpisodes(episodeIncludeTitleRegex.value);
    onBlockedChange?.(blocked);
    if (blocked) {
      if (indexAllEpisodes.value) {
        indexAllEpisodes.setValue(false, { emitEvent: false });
      }
      indexAllEpisodes.disable({ emitEvent: false });
    } else {
      indexAllEpisodes.enable({ emitEvent: false });
    }
  };
  apply();
  const sub = episodeIncludeTitleRegex.valueChanges.subscribe(() => apply());
  return { apply, unsubscribe: () => sub.unsubscribe() };
}

/**
 * Split a space-delimited handle field into non-empty tokens.
 * Matches backend PersonFactory.NormalizeHandle (whitespace only).
 */
export function splitHandles(value: string): string[] {
  return value.trim().split(/\s+/).filter(Boolean);
}

/**
 * Trim and ensure exactly one leading `@` on each handle (shared rule: `social-handles.util.ts`).
 * Empty stays empty; lone `@` tokens are dropped.
 */
export function ensureAtPrefix(value: string | null | undefined): string {
  return normaliseHandles(value);
}

/**
 * Empty is allowed. Non-empty values are space-delimited handles; each must start
 * with `@` and include at least one character after it (bare `@` is invalid).
 */
export function atPrefixedHandleValidator(): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const raw = (control.value ?? '').toString().trim();
    if (!raw) {
      return null;
    }
    const parts = splitHandles(raw);
    if (parts.length === 0) {
      return null;
    }
    const invalid = parts.some(part => !part.startsWith('@') || part.length < 2);
    return invalid ? { atPrefixedHandle: true } : null;
  };
}

/**
 * Bluesky field: only the leading `@` is added (no suffix); a bare no-dot name is reported by
 * {@link blueskyHandleValidator} (website#791).
 */
export function ensureBlueskyHandle(value: string | null | undefined): string {
  return normaliseHandles(value, 'bluesky');
}

/** Empty is allowed. Each handle must be a valid Twitter name (1 to 15 letters, digits or underscores): `{ twitterHandle: message }`. */
export function twitterHandleValidator(): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const message = twitterHandleError((control.value ?? '').toString());
    return message ? { twitterHandle: message } : null;
  };
}

/** Empty is allowed. Every handle must be a full dotted handle: a bare name (`@name`) is `{ blueskyHandle: message }`. */
export function blueskyHandleValidator(): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const message = blueskyHandleError((control.value ?? '').toString());
    return message ? { blueskyHandle: message } : null;
  };
}

export function normalizeBlueskyHandleControl(
  control: FormControl<string | null | undefined> | FormControl<string | null> | FormControl<string>
): void {
  const current = control.value ?? '';
  const next = ensureBlueskyHandle(current);
  if (next !== current) {
    control.setValue(next);
  }
  control.updateValueAndValidity({ emitEvent: false });
}

export function normalizeHandleControl(
  control: FormControl<string | null | undefined> | FormControl<string | null> | FormControl<string>
): void {
  const current = control.value ?? '';
  const next = ensureAtPrefix(current);
  if (next !== current) {
    control.setValue(next);
  }
  control.updateValueAndValidity({ emitEvent: false });
}

export function normalizePodcastSocialHandles(form: { controls: Pick<EditPodcastForm, 'twitterHandle' | 'blueskyHandle'> }): void {
  normalizeHandleControl(form.controls.twitterHandle);
  normalizeBlueskyHandleControl(form.controls.blueskyHandle);
}

/**
 * Trim and ensure a leading `#` on each space-delimited hash tag.
 * Empty stays empty; lone `#` tokens are dropped (same pattern as handle `@`).
 */
export function ensureHashPrefix(value: string | null | undefined): string {
  return normaliseHashTags(value);
}

/**
 * Empty is allowed. Non-empty values are space-delimited tags; each must start
 * with `#` and include at least one character after it (bare `#` is invalid).
 */
export function hashPrefixedTagValidator(): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const raw = (control.value ?? '').toString().trim();
    if (!raw) {
      return null;
    }
    const parts = splitHandles(raw);
    if (parts.length === 0) {
      return null;
    }
    const invalid = parts.some(part => !part.startsWith('#') || part.length < 2);
    return invalid ? { hashPrefixedTag: true } : null;
  };
}

export function normalizeHashTagControl(
  control: FormControl<string | null | undefined> | FormControl<string | null> | FormControl<string>
): void {
  const current = control.value ?? '';
  const next = ensureHashPrefix(current);
  if (next !== current) {
    control.setValue(next);
  }
  control.updateValueAndValidity({ emitEvent: false });
}

export function buildPodcastFormControls(podcast: Podcast): EditPodcastForm {
  const handleValidators = [atPrefixedHandleValidator()];
  const hashTagValidators = [hashPrefixedTagValidator()];
  return {
    removed: new FormControl(podcast.removed, { nonNullable: true }),
    indexRemoved: new FormControl(podcast.indexRemoved === true, { nonNullable: true }),
    indexAllEpisodes: new FormControl(podcast.indexAllEpisodes, { nonNullable: true }),
    bypassShortEpisodeChecking: new FormControl(podcast.bypassShortEpisodeChecking, { nonNullable: true }),
    alwaysPromoteAsHero: new FormControl(!!podcast.alwaysPromoteAsHero, { nonNullable: true }),
    carriesFilms: new FormControl(!!podcast.carriesFilms, { nonNullable: true }),
    releaseAuthority: new FormControl(podcast.releaseAuthority ?? PodcastServiceType[PodcastServiceType.Unset], { nonNullable: true }),
    primaryPostService: new FormControl(podcast.primaryPostService ?? PodcastServiceType[PodcastServiceType.Unset], { nonNullable: true }),
    spotifyId: new FormControl(podcast.spotifyId, { nonNullable: true }),
    appleId: new FormControl(podcast.appleId, { nonNullable: false }),
    bbcSoundsBrandPid: new FormControl(podcast.bbcSoundsBrandPid ?? '', { nonNullable: true }),
    youTubePublicationDelay: new FormControl(podcast.youTubePublicationDelay, { nonNullable: true }),
    skipEnrichingFromYouTube: new FormControl(podcast.skipEnrichingFromYouTube, { nonNullable: true }),
    twitterHandle: new FormControl(ensureAtPrefix(podcast.twitterHandle), { nonNullable: true, validators: [...handleValidators, twitterHandleValidator()] }),
    blueskyHandle: new FormControl(ensureBlueskyHandle(podcast.blueskyHandle), { nonNullable: true, validators: [...handleValidators, blueskyHandleValidator()] }),
    titleRegex: new FormControl(podcast.titleRegex, { nonNullable: true }),
    descriptionRegex: new FormControl(podcast.descriptionRegex, { nonNullable: true }),
    episodeMatchRegex: new FormControl(podcast.episodeMatchRegex, { nonNullable: true }),
    episodeIncludeTitleRegex: new FormControl(podcast.episodeIncludeTitleRegex, { nonNullable: true }),
    defaultSubject: new FormControl(podcast.defaultSubject, { nonNullable: false }),
    ignoreAllEpisodes: new FormControl(podcast.ignoreAllEpisodes, { nonNullable: true }),
    youTubeChannelId: new FormControl(podcast.youTubeChannelId, { nonNullable: true }),
    youTubePlaylistId: new FormControl(podcast.youTubePlaylistId, { nonNullable: true }),
    ignoredAssociatedSubjects: new FormControl<string[]>(podcast.ignoredAssociatedSubjects ?? [], { nonNullable: true }),
    ignoredSubjects: new FormControl<string[]>(podcast.ignoredSubjects ?? [], { nonNullable: true }),
    lang: new FormControl(podcast.lang || 'unset', { nonNullable: true }),
    knownTerms: new FormControl<string[]>(podcast.knownTerms ?? [], { nonNullable: true }),
    minimumDuration: new FormControl(podcast.minimumDuration, { nonNullable: true }),
    enrichmentHashTags: new FormControl(podcast.enrichmentHashTags, { nonNullable: false }),
    hashTag: new FormControl(ensureHashPrefix(podcast.hashTag), { nonNullable: false, validators: hashTagValidators }),
  };
}

export function filterSubjectsByTerm(subjects: string[], term: string): string[] {
  const trimmedTerm = term.trim().toLowerCase();
  if (!trimmedTerm) {
    return subjects;
  }
  return subjects.filter(subject => subject.toLowerCase().includes(trimmedTerm));
}

function isSameString(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a && !b) {
    return true;
  }
  return JSON.stringify(a) == JSON.stringify(b);
}

function isSameStringArray(a: string[] | null | undefined, b: string[] | null | undefined): boolean {
  if (!a && !b) {
    return true;
  }
  if (!a && b?.length == 0) {
    return true;
  }
  if (a?.length == 0 && !b) {
    return true;
  }
  return JSON.stringify(a) == JSON.stringify(b);
}

/** Rows for a podcast's additional YouTube channels (RPP #1615); same helper as news. */
export function podcastAdditionalYouTubeChannelRows(podcast: Podcast): AdditionalYouTubeChannelRow[] {
  return additionalYouTubeChannelRows({
    additionalYouTubeChannels: podcast.additionalYouTubeChannels,
    additionalYouTubeChannelIds: podcast.additionalYouTubeChannelIds
  });
}

function areEqualUrlValue(
  url1: URL | null | undefined | string,
  url2: URL | null | undefined | string
): boolean {
  if ((url1 == undefined || url1 == null) && (url2 == undefined || url2 == null)) {
    return true;
  }
  if ((url1 == undefined || url1 == null) && (url2 != undefined && url2 != null)) {
    return false;
  }
  if ((url2 == undefined || url2 == null) && (url1 != undefined && url1 != null)) {
    return false;
  }
  return url1!.toString() === url2!.toString();
}

/**
 * Diffs two Podcast snapshots into an EditPodcastPost patch.
 * add-podcast-dialog additionally sets `name` when the name changes (PUT-only field,
 * not present on EditPodcastPost), so it wraps this helper rather than duplicating the diff.
 */
export function getPodcastChanges(prev: Podcast, now: Podcast): EditPodcastPost {
  const changes: EditPodcastPost = {};
  if (prev.removed != now.removed) changes.removed = now.removed;
  if ((prev.indexRemoved === true) !== (now.indexRemoved === true)) changes.indexRemoved = now.indexRemoved === true;
  if (prev.indexAllEpisodes != now.indexAllEpisodes) changes.indexAllEpisodes = now.indexAllEpisodes;
  if (prev.bypassShortEpisodeChecking != now.bypassShortEpisodeChecking) changes.bypassShortEpisodeChecking = now.bypassShortEpisodeChecking;
  if (!!prev.alwaysPromoteAsHero != !!now.alwaysPromoteAsHero) changes.alwaysPromoteAsHero = !!now.alwaysPromoteAsHero;
  if (!!prev.carriesFilms != !!now.carriesFilms) changes.carriesFilms = !!now.carriesFilms;
  if (now.declinedFilmIds && !isSameStringArray(prev.declinedFilmIds, now.declinedFilmIds)) changes.declinedFilmIds = now.declinedFilmIds;
  if (prev.releaseAuthority != now.releaseAuthority && now.releaseAuthority) changes.releaseAuthority = now.releaseAuthority;
  if (prev.releaseAuthority != now.releaseAuthority && now.releaseAuthority == undefined) changes.unsetReleaseAuthority = true;
  if (prev.primaryPostService != now.primaryPostService && now.primaryPostService) changes.primaryPostService = now.primaryPostService;
  if (prev.primaryPostService != now.primaryPostService && now.primaryPostService == undefined) changes.unsetPrimaryPostService = true;
  if (prev.spotifyId != now.spotifyId) changes.spotifyId = now.spotifyId;
  if (!isSameStringArray(prev.enrichmentHashTags, now.enrichmentHashTags)) changes.enrichmentHashTags = now.enrichmentHashTags;
  if (!isSameString(prev.hashTag, now.hashTag)) changes.hashTag = now.hashTag;
  if (prev.removed != now.removed) changes.removed = now.removed;
  if (prev.appleId != now.appleId) {
    changes.appleId = now.appleId;
    if (now.appleId == null) {
      changes.nullAppleId = true;
    }
  }
  if (prev.youTubePublicationDelay != now.youTubePublicationDelay) changes.youTubePublicationDelay = now.youTubePublicationDelay;
  if (prev.skipEnrichingFromYouTube != now.skipEnrichingFromYouTube) changes.skipEnrichingFromYouTube = now.skipEnrichingFromYouTube;
  if (prev.twitterHandle != now.twitterHandle) changes.twitterHandle = now.twitterHandle;
  if (prev.blueskyHandle != now.blueskyHandle) changes.blueskyHandle = now.blueskyHandle;
  if (prev.titleRegex != now.titleRegex) changes.titleRegex = now.titleRegex;
  if (prev.descriptionRegex != now.descriptionRegex) changes.descriptionRegex = now.descriptionRegex;
  if (prev.episodeMatchRegex != now.episodeMatchRegex) changes.episodeMatchRegex = now.episodeMatchRegex;
  if (prev.episodeIncludeTitleRegex != now.episodeIncludeTitleRegex) changes.episodeIncludeTitleRegex = now.episodeIncludeTitleRegex;
  if (prev.defaultSubject != now.defaultSubject) changes.defaultSubject = now.defaultSubject ?? '';
  if (prev.ignoreAllEpisodes != now.ignoreAllEpisodes) changes.ignoreAllEpisodes = now.ignoreAllEpisodes;
  if (prev.youTubePlaylistId != now.youTubePlaylistId) changes.youTubePlaylistId = now.youTubePlaylistId;
  const channelsBefore = normaliseAdditionalYouTubeChannels(podcastAdditionalYouTubeChannelRows(prev));
  const channelsAfter = normaliseAdditionalYouTubeChannels(podcastAdditionalYouTubeChannelRows(now));
  if (!sameAdditionalChannels(channelsBefore, channelsAfter)) {
    changes.additionalYouTubeChannels = channelsAfter;
  }
  if (!isSameStringArray(prev.ignoredAssociatedSubjects, now.ignoredAssociatedSubjects)) changes.ignoredAssociatedSubjects = now.ignoredAssociatedSubjects;
  if (!isSameStringArray(prev.ignoredSubjects, now.ignoredSubjects)) changes.ignoredSubjects = now.ignoredSubjects;
  if (!areEqualUrlValue(prev.lang ?? 'unset', now.lang ?? 'unset')) changes.lang = now.lang == 'unset' ? '' : now.lang ?? '';
  if (!isSameStringArray(prev.knownTerms, now.knownTerms)) changes.knownTerms = now.knownTerms;
  if (!isSameString(prev.minimumDuration, now.minimumDuration)) changes.minimumDuration = now.minimumDuration;
  if (!isSameString(prev.bbcSoundsBrandPid, now.bbcSoundsBrandPid)) changes.bbcSoundsBrandPid = now.bbcSoundsBrandPid ?? '';
  return changes;
}
