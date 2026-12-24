import type { EpisodeUpdateResponse } from '@cultpodcasts/contracts';
import { afterNextRender, Directive, inject, Injector, OnInit, signal } from '@angular/core';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { FormGroup } from '@angular/forms';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { Observable, catchError, firstValueFrom, forkJoin, of } from 'rxjs';
import { CatalogueHub } from './catalogue-hub';
import { CurationSubmitService } from './curation-submit.service';
import { mergeEpisodeSubjects } from './episode-form.util';
import { buildEpisodeLanguageOptions } from './language-options.util';
import { Person } from './person.interface';
import { PersonMatch } from './person-match.interface';
import { Subject } from './subject.interface';
import { buildPlayableEditForm, PlayableEditForm, PlayableEditFormValue, PlayableEditVariant } from './playable-edit-form.util';
import {
  EditPlayableDialogResponse,
  PlayableFieldsChangeRequest,
  PlayableFieldsDto
} from './playable-edit.interface';
import { socialRetractFailed } from './social-retract-result';
import { openUntweetFallbackDialog } from './untweet-fallback-dialog/untweet-fallback-dialog.component';
import { untweetFallbackDataFrom, withoutTweetDeleteOutcome } from './untweet-fallback-dialog/untweet-fallback.util';

export function playableEditApiErrorMessage(error: unknown): string | undefined {
  if (!(error instanceof HttpErrorResponse)) {
    return undefined;
  }
  const body = error.error;
  if (typeof body === 'string' && body.trim()) {
    return body;
  }
  if (body && typeof body.message === 'string' && body.message.trim()) {
    return body.message;
  }
  return undefined;
}

/**
 * Load / save shared by the news report, TV episode and film edit dialogs. Loads the playable GET plus the
 * same `/subjects`, `/people` and `/languages` lookups as the podcast Edit Episode dialog (and the
 * parent's default subject, best-effort), then PATCHes only the changed fields.
 */
@Directive()
export abstract class PlayableEditDialogBase<TDto extends PlayableFieldsDto, TChange extends PlayableFieldsChangeRequest>
  implements OnInit {
  protected readonly curation = inject(CurationSubmitService);
  protected readonly dialogRef = inject<MatDialogRef<unknown, EditPlayableDialogResponse>>(MatDialogRef);
  private readonly matDialog = inject(MatDialog);
  private readonly injector = inject(Injector);

  readonly isLoading = signal(true);
  readonly isInError = signal(false);
  readonly isSaving = signal(false);
  readonly submitError = signal('');
  readonly form = signal<FormGroup<PlayableEditForm> | undefined>(undefined);
  readonly parentName = signal('');
  readonly parentId = signal('');
  readonly parentImdbId = signal<string | null>(null);
  readonly parentTmdbId = signal<number | null>(null);
  readonly parentTvdbId = signal<number | null>(null);
  readonly subjectNames = signal<string[]>([]);
  readonly defaultSubject = signal<string | null>(null);
  readonly people = signal<Person[]>([]);
  readonly guestPeople = signal<Person[]>([]);
  readonly guestSuggestions = signal<PersonMatch[]>([]);
  readonly languages = signal<Record<string, string>>({});
  protected original: TDto | undefined;

  /** Parent hub for the default-subject lookup; null for films (no parent). */
  protected abstract readonly hub: CatalogueHub | null;
  /** News, TV (IMDb + TheTVDB) or film (IMDb, publisher, read-only name, year-or-date release). */
  protected abstract readonly variant: PlayableEditVariant;
  protected abstract playableId(): string;
  protected abstract load(id: string): Observable<TDto>;
  protected abstract patch(id: string, changes: TChange): Observable<HttpResponse<EpisodeUpdateResponse | null>>;
  protected abstract changes(original: TDto, value: PlayableEditFormValue): TChange;
  protected abstract parentOf(dto: TDto): { id: string; name: string };

  /** Default subject carried on the item itself (a film is its own publisher); parents are looked up instead. */
  protected ownDefaultSubject(_dto: TDto): string | null {
    return null;
  }

  async ngOnInit(): Promise<void> {
    try {
      const resp = await firstValueFrom(forkJoin({
        dto: this.load(this.playableId()),
        subjects: this.curation.getSubjects(),
        people: this.curation.getPeople(),
        languages: this.curation.getLanguages()
      }));
      const parent = this.parentOf(resp.dto);
      const hub = this.hub;
      const parentDto = hub && parent.id
        ? await firstValueFrom(this.curation.getCatalogueParent(hub, parent.id).pipe(catchError(() => of(null))))
        : null;
      const defaultSubject = parentDto?.defaultSubject ?? this.ownDefaultSubject(resp.dto);
      this.original = resp.dto;
      this.parentName.set(parent.name);
      this.parentId.set(parent.id);
      this.parentImdbId.set(parentDto?.imdbId ?? null);
      this.parentTmdbId.set(parentDto?.tmdbId ?? null);
      this.parentTvdbId.set(parentDto?.tvdbId ?? null);
      this.defaultSubject.set(defaultSubject);
      const { allSubjects } = mergeEpisodeSubjects(resp.dto.subjects ?? [], resp.subjects as Subject[], defaultSubject);
      this.subjectNames.set(allSubjects);
      this.people.set(resp.people ?? []);
      this.guestPeople.set(resp.dto.guestPeople ?? []);
      this.guestSuggestions.set(resp.dto.guestSuggestions ?? []);
      this.languages.set(buildEpisodeLanguageOptions(resp.languages ?? {}));
      this.form.set(buildPlayableEditForm(resp.dto, this.variant));
      this.isLoading.set(false);
    } catch (e) {
      console.error(e);
      this.isLoading.set(false);
      this.isInError.set(true);
    }
  }

  close(): void {
    this.dialogRef.close(this.closedResult());
  }

  /** What Close answers; a dialog that has already written something says so. */
  protected closedResult(): EditPlayableDialogResponse {
    return { closed: true };
  }

  /** What a Submit with nothing changed answers. */
  protected unchangedResult(): EditPlayableDialogResponse {
    return { noChange: true, parentName: this.parentName() };
  }

  /** After episode Look up PATCHes blank show ids, keep local parent id state in sync. */
  onParentIdentityFilled(ids: {
    imdbId: string | null;
    tmdbId: number | null;
    tvdbId: number | null;
  }): void {
    this.parentImdbId.set(ids.imdbId);
    this.parentTmdbId.set(ids.tmdbId);
    this.parentTvdbId.set(ids.tvdbId);
  }

  async onSubmit(): Promise<void> {
    const form = this.form();
    if (!form || !form.valid || !this.original || this.isSaving()) {
      return;
    }
    const changes = this.changes(this.original, form.getRawValue());
    if (Object.keys(changes).length === 0) {
      this.dialogRef.close(this.unchangedResult());
      return;
    }
    this.isSaving.set(true);
    this.submitError.set('');
    try {
      const response = await firstValueFrom(this.patch(this.playableId(), changes));
      let body = response.body ?? null;
      if (socialRetractFailed(body)) {
        console.error('Failure to remove tweet/bluesky-post', body);
      }
      const fallback = untweetFallbackDataFrom(this.playableId(), body);
      if (body && fallback) {
        // X blocked the tweet delete (RPP#1936): offer Delete manually then Mark as un-tweeted before closing.
        try {
          const result = await firstValueFrom(openUntweetFallbackDialog(this.matDialog, fallback).afterClosed());
          if (result && 'markedUnTweeted' in result) {
            body = withoutTweetDeleteOutcome(body);
          }
        } catch (e) {
          // The save itself succeeded: a dialog that cannot open must not turn into a submit error.
          console.error(e);
        }
      }
      this.dialogRef.close({ updated: true, response: body, parentName: this.parentName() });
    } catch (e) {
      console.error(e);
      this.isSaving.set(false);
      if (e instanceof HttpErrorResponse && e.status === 400) {
        this.submitError.set(playableEditApiErrorMessage(e) ?? 'The change was rejected');
      } else if (e instanceof HttpErrorResponse && e.status === 404 && this.variant === 'film') {
        this.submitError.set('This film no longer exists');
      } else {
        this.submitError.set('An error occurred saving the change');
      }
      // Submit was disabled while saving, so focus fell out of the dialog: land it on the error (role=alert).
      afterNextRender(() => document.getElementById('submit-error')?.focus(), { injector: this.injector });
    }
  }
}
