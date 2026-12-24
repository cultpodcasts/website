import { ChangeDetectionStrategy, Component, Inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { firstValueFrom } from 'rxjs';
import { CurationSubmitService } from '../curation-submit.service';
import {
  MergeDuplicateEpisodesDialogClose,
  MergeDuplicateEpisodesDialogData,
  EpisodeMergeResponse
} from '../episode-merge.interface';
import { GUID_PATTERN } from '../guid-text';
import { GuidService } from '../guid.service';

/** Fresh unanchored GUID token each call (GUID_PATTERN is ^…$; avoid shared /g lastIndex). */
function guidTokenRegex(): RegExp {
  return new RegExp(GUID_PATTERN.source.replace(/^\^/, '').replace(/\$$/, ''), 'gi');
}

function dedupeGuids(matches: string[]): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const match of matches) {
    const id = match.toLowerCase();
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

/** Pull every GUID-shaped token from free text (comma, space, newline, or semicolon separated). */
export function parseGuidTokens(text: string): string[] {
  return dedupeGuids(text.match(guidTokenRegex()) ?? []);
}

const compactIdSource = '[A-Za-z0-9_-]{22}';
const shortIds = new GuidService();

/** A site compact id (unprefixed base64url of a 16-byte GUID, exactly 22 characters) to its GUID, else null. */
export function compactIdToGuid(token: string): string | null {
  if (!new RegExp(`^${compactIdSource}$`).test(token)) {
    return null;
  }
  const parsed = shortIds.parseCatalogueShortId(token);
  // Canonical only: other 22-character ids also decode, ignoring the spare bits. This rejects most Spotify ids,
  // not all (about 1 in 16 is already canonical); the API answers not-found for those.
  return parsed && parsed.contentKind === null && shortIds.toCatalogueShortId(parsed.id) === token ? parsed.id : null;
}

/**
 * Episode ids from paste/drop text. Prefer path-shaped URLs so
 * `/episode/{podcastId}/{episodeId}` contributes only the episode id,
 * `/episodes/{id}` (comma-separated ok) contributes those ids, and a site URL
 * `/podcast/{name}/{compactId}` contributes the decoded GUID (website#810).
 * Path ids are unioned with sibling bare GUIDs and bare 22-char compact ids in
 * the same paste. Incomplete `/episode/{podcastId}` is stripped so the podcast id
 * is never treated as a source. Result is GUIDs only (no URL left in the field).
 */
export function parseEpisodeIdsFromPaste(text: string): string[] {
  const fromPaths: string[] = [];
  let remainder = text;

  for (const match of text.matchAll(/\/episodes\/([^\s?#]+)/gi)) {
    fromPaths.push(...(match[1].match(guidTokenRegex()) ?? []));
  }
  remainder = remainder.replace(/\/episodes\/[^\s?#]+/gi, ' ');

  // Azure / Worker: /episode/{podcastId}/{episodeId} — last GUID segment is the episode.
  const fullEpisodePath =
    /\/episode\/[^/\s?#]+\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;
  for (const match of text.matchAll(fullEpisodePath)) {
    fromPaths.push(match[1]);
  }
  remainder = remainder.replace(
    /\/episode\/[^/\s?#]+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
    ' '
  );

  // Site page: /podcast/{name, may be URL-encoded}/{22-char compact id}[/][?query][#fragment]
  const sitePath = new RegExp(`/podcast/[^/?#\\r\\n]+/(${compactIdSource})(?=[/?#\\s,;]|$)`, 'g');
  for (const match of remainder.matchAll(sitePath)) {
    const guid = compactIdToGuid(match[1]);
    if (guid) {
      fromPaths.push(guid);
    }
  }
  remainder = remainder.replace(sitePath, ' ');

  // Incomplete /episode/{segment} — drop so the podcast GUID never reaches bare scrape.
  remainder = remainder.replace(/\/episode\/[^/\s?#]+/gi, ' ');

  const bareCompact = remainder
    .split(/[\s,;]+/)
    .map(compactIdToGuid)
    .filter((id): id is string => id !== null);

  return dedupeGuids([...fromPaths, ...parseGuidTokens(remainder), ...bareCompact]);
}

/**
 * Whitespace/comma/semicolon separated tokens (URLs kept whole) that carry no episode id, so the dialog can
 * say exactly which part of the field is being rejected instead of leaving Merge silently disabled.
 */
export function rejectedTokens(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .filter(token => token.length > 0 && parseEpisodeIdsFromPaste(token).length === 0);
}

/**
 * Merge incoming paste/drop ids into the field as newline-separated GUIDs.
 * Returns null when incoming text has no episode ids (caller should leave default paste).
 */
export function collapseEpisodeIdsIntoField(existingField: string, incoming: string): string | null {
  const incomingIds = parseEpisodeIdsFromPaste(incoming);
  if (incomingIds.length === 0) {
    return null;
  }
  return dedupeGuids([...parseEpisodeIdsFromPaste(existingField), ...incomingIds]).join('\n');
}

/** text/uri-list may include `#` comment lines; keep non-empty URL lines. */
export function textFromDataTransfer(data: DataTransfer | null): string {
  if (!data) {
    return '';
  }
  const uriList = data.getData('text/uri-list');
  if (uriList) {
    return uriList
      .split(/\r?\n/)
      .filter(line => line.length > 0 && !line.startsWith('#'))
      .join('\n');
  }
  return data.getData('text/plain') || data.getData('text') || '';
}

/**
 * Source episode ids to send: GUID tokens from the field, excluding the target.
 * Returns a curator-facing error when nothing valid remains.
 */
export function sourceEpisodeIdsFromText(
  text: string,
  targetEpisodeId: string
): { ids: string[]; error: string | null } {
  const target = targetEpisodeId.trim().toLowerCase();
  const tokens = parseEpisodeIdsFromPaste(text);
  if (tokens.length === 0) {
    return { ids: [], error: 'Paste or drop one or more episode ids or URLs from this podcast.' };
  }
  const ids = tokens.filter(id => id !== target);
  if (ids.length === 0) {
    return { ids: [], error: 'Source ids must be other episodes in this podcast, not this one.' };
  }
  return { ids, error: null };
}

/**
 * Confirms and sends the curator "Merge duplicates" command: one or more same-podcast source episode ids
 * into the path target (RPP #1471). CQRS: 202 is a command outcome; the editor GETs the target afterward.
 */
@Component({
  selector: 'app-merge-duplicate-episodes-dialog',
  imports: [
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    ReactiveFormsModule
  ],
  templateUrl: './merge-duplicate-episodes-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './merge-duplicate-episodes-dialog.component.sass'
})
export class MergeDuplicateEpisodesDialogComponent {
  readonly sources = new FormControl<string>('', { nonNullable: true });
  readonly isSending = signal(false);
  readonly error = signal<string | null>(null);
  readonly dropActive = signal(false);

  constructor(
    private dialogRef: MatDialogRef<MergeDuplicateEpisodesDialogComponent, MergeDuplicateEpisodesDialogClose>,
    @Inject(MAT_DIALOG_DATA) public data: MergeDuplicateEpisodesDialogData,
    private curationSubmit: CurationSubmitService
  ) {}

  canSend(): boolean {
    if (this.isSending()) {
      return false;
    }
    return rejectedTokens(this.sources.value).length === 0
      && sourceEpisodeIdsFromText(this.sources.value, this.data.episodeId).ids.length > 0;
  }

  /** Why Merge is disabled (or null when the field does not block it), shown inline under the field. */
  blockReason(): string | null {
    const text = this.sources.value;
    if (text.trim().length === 0) {
      return null;
    }
    const rejected = rejectedTokens(text);
    if (rejected.length > 0) {
      const shown = rejected
        .slice(0, 3)
        .map(token => `"${token.length > 40 ? token.slice(0, 40) + '…' : token}"`)
        .join(', ');
      return `Not an episode id, GUID or site episode URL: ${shown}${rejected.length > 3 ? ' and more' : ''}. Remove it to enable Merge.`;
    }
    return sourceEpisodeIdsFromText(text, this.data.episodeId).error;
  }

  /** Collapse pasted URLs/GUIDs into bare ids in the field; leave non-id paste alone. */
  onPaste(event: ClipboardEvent): void {
    if (this.isSending()) {
      return;
    }
    const pasted = event.clipboardData?.getData('text') ?? '';
    const collapsed = collapseEpisodeIdsIntoField(this.sources.value, pasted);
    if (collapsed === null) {
      return;
    }
    event.preventDefault();
    this.sources.setValue(collapsed);
    this.error.set(null);
  }

  onDragOver(event: DragEvent): void {
    if (this.isSending()) {
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
    this.dropActive.set(true);
  }

  onDragLeave(): void {
    this.dropActive.set(false);
  }

  /** Drop a tab/link/URL: pull episode ids and collapse into the field. */
  onDrop(event: DragEvent): void {
    this.dropActive.set(false);
    if (this.isSending()) {
      return;
    }
    event.preventDefault();
    const incoming = textFromDataTransfer(event.dataTransfer);
    const collapsed = collapseEpisodeIdsIntoField(this.sources.value, incoming);
    if (collapsed === null) {
      this.error.set('Drop an episode URL or GUID (the page link must include the episode id).');
      return;
    }
    this.sources.setValue(collapsed);
    this.error.set(null);
  }

  async merge(): Promise<void> {
    const parsed = sourceEpisodeIdsFromText(this.sources.value, this.data.episodeId);
    if (parsed.error || parsed.ids.length === 0) {
      this.error.set(parsed.error ?? 'Paste or drop one or more episode ids or URLs from this podcast.');
      return;
    }
    this.isSending.set(true);
    this.error.set(null);
    try {
      const resp = await firstValueFrom(
        this.curationSubmit.postEpisodeMerge(this.data.podcastId, this.data.episodeId, {
          sourceEpisodeIds: parsed.ids
        })
      );
      const outcome = resp.body as EpisodeMergeResponse | null;
      if (resp.status === 202) {
        this.dialogRef.close({
          merged: true,
          targetEpisodeId: outcome?.targetEpisodeId ?? this.data.episodeId,
          mergedSourceEpisodeIds: outcome?.mergedSourceEpisodeIds ?? parsed.ids
        });
        return;
      }
      this.isSending.set(false);
      this.error.set('Unexpected response while merging episodes.');
    } catch (e) {
      this.isSending.set(false);
      this.error.set(mergeDuplicateErrorMessage(e as HttpErrorResponse));
      console.error(e);
    }
  }

  cancel(): void {
    this.dialogRef.close({ merged: false });
  }
}

export function mergeDuplicateErrorMessage(e: HttpErrorResponse): string {
  const body = e.error as EpisodeMergeResponse | { error?: string } | null | undefined;
  switch (e.status) {
    case 409:
      return body?.error ?? 'A service link already differs between the target and a source episode.';
    case 400:
      return body?.error ?? 'Those episodes cannot be merged into this one.';
    case 404:
      return 'An episode was not found in this podcast. Sources already merged return not found.';
    case 500:
      if (body && 'failureIndexing' in body && body.failureIndexing) {
        const guidance =
          'Search indexing failed part-way through. Sources were kept — send again to resume.';
        return body.error ? `${body.error} ${guidance}` : guidance;
      }
      return body?.error ?? 'An error occurred merging episodes. Sending again may resume.';
    default:
      return 'An error occurred merging episodes. Sending again may resume.';
  }
}
