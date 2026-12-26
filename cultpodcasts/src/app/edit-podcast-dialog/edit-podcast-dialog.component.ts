import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { afterNextRender, Component, ElementRef, Inject, Injector, ChangeDetectionStrategy, computed, inject, signal, WritableSignal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatTabsModule } from '@angular/material/tabs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { ambiguousCandidateFromPodcast } from '../ambiguous-name-candidate';
import { EditPodcastForm } from "../edit-podcast-form.interface";
import { Podcast } from '../podcast.interface';
import { catchError, firstValueFrom, forkJoin, map, of } from 'rxjs';
import { environment } from './../../environments/environment';
import { Subject } from '../subject.interface';
import { EditPodcastPost } from "../edit-podcast-post.interface";
import { EditPodcastSendComponent } from '../edit-podcast-send/edit-podcast-send.component';
import { ConfirmComponent } from '../confirm/confirm.component';
import { CatalogueParentKind } from '../catalogue-parent-kind.enum';
import { PodcastServiceType } from "../podcast-service-type.enum";
import { MatInputModule } from '@angular/material/input';
import { TextFieldModule } from '@angular/cdk/text-field';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { KeyValuePipe } from '@angular/common';
import { MatMenuModule } from '@angular/material/menu';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NamedRegexPreset } from '../regex-presets.interface';
import { RegexPresetsService } from '../regex-presets.service';
import { applySubjectFilterKey, filterKeepingSelectedInOrder, isDesktopSubjectTypingEnabled } from '../subject-filter.util';
import { buildPodcastLanguageOptions } from '../language-options.util';
import { EditPodcastDialogData } from '../edit-podcast-dialog-data.interface';
import { EditPodcastDialogResponse } from '../edit-podcast-dialog-response.interface';
import { podcastGetPathFromEditData } from '../podcast-get-path';
import { parseAmbiguousPodcastIds } from '../parse-ambiguous-podcast-ids';
import { CurationSubmitService } from '../curation-submit.service';
import { resolveAmbiguousEditRows } from '../resolve-ambiguous-edit-rows';
import { YouTubeIndexingHints } from '../youtube-indexing-hints.interface';
import { effectiveYouTubeIndexingHints, formatIndexingHintInstant } from '../youtube-indexing-hints.util';
import { confirmAndIndexPodcastBacklog } from '../podcast-index-from-dialog';
import { confirmAndTransferPodcastKind } from '../podcast-transfer-from-dialog';
import {
  prepareBbcSoundsBrandPidChangesForSave,
  resolveBbcSoundsBrandPidFromField as resolveBbcSoundsBrandPidIntoControl
} from '../bbc-sounds-brand-pid-ux';
import {
  AdditionalYouTubeChannelRow,
  additionalYouTubeChannelsError,
  normaliseAdditionalYouTubeChannels
} from '../catalogue-parent-edit';
import {
  buildPodcastFormControls,
  filterSubjectsByTerm,
  getPodcastChanges,
  noCompareFunction,
  asEmptyString,
  asStringArray,
  normalizeBlueskyHandleControl,
  normalizeHandleControl,
  normalizeHashTagControl,
  normalizePodcastSocialHandles,
  podcastAdditionalYouTubeChannelRows,
  PODCAST_DETAILS_TAB_INDEX,
  PODCAST_REGEXS_TAB_INDEX,
  syncIndexAllEpisodesWithIncludeTitleRegex,
  youTubeChannelIgnoredHint,
  youTubePlaylistReplacesChannel
} from '../podcast-form.util';

@Component({
  selector: 'app-edit-podcast-dialog-component',
  imports: [
    MatDialogModule,
    MatProgressSpinnerModule,
    MatButtonModule,
    ReactiveFormsModule,
    MatTabsModule,
    MatFormFieldModule,
    MatSelectModule,
    MatInputModule,
    TextFieldModule,
    MatCheckboxModule,
    KeyValuePipe,
    MatMenuModule,
    MatIconModule
  ],
  templateUrl: './edit-podcast-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './edit-podcast-dialog.component.sass'
})
export class EditPodcastDialogComponent {
  readonly enableDesktopSubjectTypingFilter: boolean = isDesktopSubjectTypingEnabled();
  protected readonly noCompareFunction = noCompareFunction;

  podcastName: string;
  readonly isLoading = signal<boolean>(true);
  readonly isInError = signal<boolean>(false);
  readonly notFound = signal<boolean>(false);
  readonly conflict = signal<boolean>(false);
  podcastServices = Object
    .values(PodcastServiceType)
    .filter(value => typeof value !== 'number')
    .map(x => x as keyof typeof PodcastServiceType)

  readonly form = signal<FormGroup<EditPodcastForm> | undefined>(undefined);
  originalPodcast: Podcast | undefined;
  /** Editable additional YouTube channel rows (RPP #1615); not part of the reactive form. */
  readonly additionalYouTubeChannels = signal<AdditionalYouTubeChannelRow[]>([]);
  readonly additionalChannelsError = computed(() =>
    additionalYouTubeChannelsError(
      this.additionalYouTubeChannels(),
      this.form()?.controls.youTubeChannelId.value
    )
  );
  /** Films never offered to this podcast (#867). `name` is undefined while loading; an unreadable film shows its id. */
  readonly declinedFilms = signal<{ id: string; name?: string }[]>([]);
  readonly defaultSubjects = signal<string[]>([]);
  readonly ignoredSubjects = signal<string[]>([]);
  readonly defaultSubjectFilterTerm = signal<string>('');
  readonly ignoredSubjectsFilterTerm = signal<string>('');
  readonly languages = signal<{ [key: string]: string }>({});
  readonly titleRegexPresets = signal<NamedRegexPreset[]>([]);
  readonly descriptionRegexPresets = signal<NamedRegexPreset[]>([]);
  readonly includeTitleRegexPresets = signal<NamedRegexPreset[]>([]);
  podcastId: string | undefined;
  episodeId: string | undefined;
  readonly transferTarget = signal<CatalogueParentKind | null>(null);
  protected readonly CatalogueParentKind = CatalogueParentKind;
  readonly selectedTabIndex = signal(0);
  readonly indexAllOverriddenByIncludeTitle = signal(false);
  protected readonly youTubePlaylistReplacesChannel = youTubePlaylistReplacesChannel;
  protected readonly youTubeChannelIgnoredHint = youTubeChannelIgnoredHint;
  protected readonly indexingHints = signal<YouTubeIndexingHints | null>(null);
  protected readonly clearingIndexingHints = signal(false);
  protected readonly formatHintInstant = formatIndexingHintInstant;
  /** From GET `hasBbcSoundsEpisode` — gates URL→PID Resolve and the BBC confirm path (#734). */
  readonly hasBbcSoundsEpisode = signal(false);
  readonly highlightIncludeTitleRegex = signal(false);
  private indexAllIncludeTitleSync: { unsubscribe: () => void } | undefined;
  private highlightIncludeTitleTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly authRoles = toSignal(inject(AuthServiceWrapper).roles, { initialValue: [] as string[] });
  /** Index backlog now is admin only: a full walk spends provider quota and writes the whole back catalogue (#1433). */
  readonly isAdmin = computed(() => this.authRoles().includes('Admin'));

  constructor(
    private auth: AuthServiceWrapper,
    private http: HttpClient,
    private regexPresetsService: RegexPresetsService,
    private dialogRef: MatDialogRef<EditPodcastDialogComponent, EditPodcastDialogResponse>,
    @Inject(MAT_DIALOG_DATA) public data: EditPodcastDialogData,
    private dialog: MatDialog,
    private curation: CurationSubmitService,
    private snackBar: MatSnackBar,
  ) {
    this.podcastName = data.podcastName;
    this.podcastId = data.podcastId;
    this.episodeId = data.episodeId;
  }

  async ngOnInit(): Promise<any> {
    await this.loadRegexPresets();
    var token = await firstValueFrom(this.auth.authService.getAccessTokenSilently({
      authorizationParams: {
        audience: `https://api.cultpodcasts.com/`,
        scope: 'curate'
      }
    }));
    try {
      let headers: HttpHeaders = new HttpHeaders();
      headers = headers.set("Authorization", "Bearer " + token);
      const podcast = await this.resolvePodcast(headers);
      if (!podcast) {
        this.isLoading.set(false);
        return;
      }
      const subjectsEndpoint = new URL("/subjects", environment.api).toString();
      const languagesEndpoint = new URL("/languages", environment.api).toString();
      const resp = await firstValueFrom(forkJoin({
        subjects: this.http.get<Subject[]>(subjectsEndpoint, { headers: headers }),
        languages: this.http.get<{ [key: string]: string }>(languagesEndpoint, { headers: headers })
      }));
      this.bindPodcast(podcast, resp.subjects, resp.languages);
      this.isLoading.set(false);
    } catch (e) {
      console.error(e);
      this.isLoading.set(false);
      this.isInError.set(true);
      if (e instanceof HttpErrorResponse) {
        this.notFound.set(e.status === 404);
        this.conflict.set(e.status === 409);
      }
    }
  }

  /**
   * GET by name or id from dialog data. On 409 UUID list, curator picks (same picker as submit).
   * Cancel closes the dialog. Returns null when closed or unrecoverable conflict.
   */
  private async resolvePodcast(headers: HttpHeaders): Promise<Podcast | null> {
    const episodeEndpoint = new URL(
      podcastGetPathFromEditData(this.data),
      environment.api
    ).toString();
    try {
      const resp = await firstValueFrom(
        this.http.get<Podcast>(episodeEndpoint, { headers: headers, observe: "response" })
      );
      if (resp.status === 200 && resp.body) {
        return resp.body;
      }
      this.isInError.set(true);
      if (resp.status === 404) {
        this.notFound.set(true);
      } else if (resp.status === 409) {
        this.conflict.set(true);
      }
      return null;
    } catch (e) {
      if (!(e instanceof HttpErrorResponse)) {
        throw e;
      }
      if (e.status === 404) {
        this.notFound.set(true);
        this.isInError.set(true);
        return null;
      }
      if (e.status !== 409) {
        throw e;
      }
      const ids = parseAmbiguousPodcastIds(e.error);
      if (!ids) {
        this.conflict.set(true);
        this.isInError.set(true);
        return null;
      }
      const outcome = await resolveAmbiguousEditRows(
        ids,
        async (id) => {
          try {
            return await firstValueFrom(this.curation.getPodcast(id));
          } catch {
            return null;
          }
        },
        this.dialog,
        this.podcastName,
        {
          toCandidate: ambiguousCandidateFromPodcast,
          title: 'Choose podcast',
          itemNounPlural: 'podcasts'
        }
      );
      if (outcome.kind === 'unrecoverable') {
        this.conflict.set(true);
        this.isInError.set(true);
        return null;
      }
      if (outcome.kind === 'cancelled') {
        this.dialogRef.close({ closed: true });
        return null;
      }
      return outcome.row;
    }
  }

  private bindPodcast(
    podcast: Podcast,
    subjects: Subject[],
    languages: { [key: string]: string }
  ): void {
    this.podcastId = podcast.id;
    this.originalPodcast = podcast;
    this.indexingHints.set(podcast.youTubeIndexingHints ?? null);
    this.hasBbcSoundsEpisode.set(podcast.hasBbcSoundsEpisode === true);
    this.additionalYouTubeChannels.set(podcastAdditionalYouTubeChannelRows(podcast));
    const form = new FormGroup<EditPodcastForm>(buildPodcastFormControls(podcast));
    this.form.set(form);
    this.syncIndexRemovedEnabled(form);
    this.wireIndexAllIncludeTitleSync(form);
    let initial: string[] = [];
    if (podcast.defaultSubject != null) {
      initial.push(podcast.defaultSubject);
    }
    this.defaultSubjects.set(
      [...initial].concat(
        subjects
          .filter((x) => podcast.defaultSubject == null || podcast.defaultSubject != x.name)
          .map((x) => x.name)
      )
    );
    const ignoredSubjects = podcast.ignoredSubjects ?? [];
    this.ignoredSubjects.set(
      ignoredSubjects.concat(subjects.filter((x) => !ignoredSubjects.includes(x.name)).map((x) => x.name))
    );
    this.languages.set(buildPodcastLanguageOptions(languages));
    this.loadDeclinedFilms(podcast.declinedFilmIds ?? []);
  }

  /** Names arrive after the dialog opens: a slow or missing film must not hold up the form. */
  private loadDeclinedFilms(ids: string[]): void {
    this.declinedFilms.set(ids.map((id) => ({ id })));
    for (const id of ids) {
      this.curation.getFilm(id)
        .pipe(map((film) => film.name || id), catchError(() => of(id)))
        .subscribe((name) =>
          this.declinedFilms.update((rows) => rows.map((row) => (row.id === id ? { id, name } : row))));
    }
  }

  removeDeclinedFilm(id: string): void {
    this.declinedFilms.update((rows) => rows.filter((row) => row.id !== id));
  }

  close() {
    this.dialogRef.close({ closed: true });
  }

  async loadRegexPresets(): Promise<void> {
    const presets = this.regexPresetsService.loadRegexPresets();
    this.titleRegexPresets.set(presets.title);
    this.descriptionRegexPresets.set(presets.description);
    this.includeTitleRegexPresets.set(presets.includeTitle);
  }

  resolveRegexPlaceholders(regexValue: string): string {
    return this.regexPresetsService.resolveRegexPlaceholders(regexValue, this.podcastName);
  }

  applyTitleRegexPreset(pattern: string): void {
    const form = this.form();
    if (!form) {
      return;
    }

    this.regexPresetsService.applyTitleRegexPreset(pattern, form.controls.titleRegex, this.podcastName);
  }

  applyDescriptionRegexPreset(pattern: string): void {
    const form = this.form();
    if (!form) {
      return;
    }

    this.regexPresetsService.applyDescriptionRegexPreset(pattern, form.controls.descriptionRegex, this.podcastName);
  }

  applyIncludeTitleRegexPreset(pattern: string): void {
    const form = this.form();
    if (!form) {
      return;
    }

    this.regexPresetsService.applyIncludeTitleRegexPreset(
      pattern,
      form.controls.episodeIncludeTitleRegex,
      this.podcastName,
    );
  }

  goToIncludeTitleRegex(): void {
    this.selectedTabIndex.set(PODCAST_REGEXS_TAB_INDEX);
    this.highlightIncludeTitleRegex.set(true);
    if (this.highlightIncludeTitleTimer) {
      clearTimeout(this.highlightIncludeTitleTimer);
    }
    this.highlightIncludeTitleTimer = setTimeout(() => {
      this.highlightIncludeTitleRegex.set(false);
      this.highlightIncludeTitleTimer = undefined;
    }, 2500);
    queueMicrotask(() => {
      document.getElementById('episode-include-title-regex-field')
        ?.querySelector('input')
        ?.focus();
    });
  }

  private wireIndexAllIncludeTitleSync(form: FormGroup<EditPodcastForm>): void {
    this.indexAllIncludeTitleSync?.unsubscribe();
    this.indexAllIncludeTitleSync = syncIndexAllEpisodesWithIncludeTitleRegex(
      form.controls.indexAllEpisodes,
      form.controls.episodeIncludeTitleRegex,
      blocked => this.indexAllOverriddenByIncludeTitle.set(blocked),
    );
  }

  /**
   * Index removed stays visible for Admin (stable Flags layout) but is only enabled while Removed
   * is on. Clearing Removed clears and disables the companion flag.
   */
  onRemovedFlagChange(): void {
    const form = this.form();
    if (!form) {
      return;
    }
    this.syncIndexRemovedEnabled(form);
  }

  private syncIndexRemovedEnabled(form: FormGroup<EditPodcastForm>): void {
    const ctrl = form.controls.indexRemoved;
    if (form.controls.removed.value) {
      ctrl.enable({ emitEvent: false });
      return;
    }
    if (ctrl.value) {
      ctrl.setValue(false, { emitEvent: false });
    }
    ctrl.disable({ emitEvent: false });
  }

  resolveBbcSoundsBrandPidFromField(): void {
    resolveBbcSoundsBrandPidIntoControl(
      this.form()?.controls.bbcSoundsBrandPid,
      this.snackBar,
      this.hasBbcSoundsEpisode()
    );
  }

  addAdditionalYouTubeChannel(): void {
    const index = this.additionalYouTubeChannels().length;
    this.additionalYouTubeChannels.update((rows) => [
      ...rows,
      { youTubeChannelId: '', youTubePlaylistId: '' }
    ]);
    // Zoneless: the new row exists only after the next render, so focus it then (a microtask runs too early).
    afterNextRender(
      () => {
        this.host.nativeElement.querySelector<HTMLInputElement>(`input[name="additionalYouTubeChannelId${index}"]`)?.focus();
      },
      { injector: this.injector }
    );
  }

  removeAdditionalYouTubeChannel(index: number): void {
    this.additionalYouTubeChannels.update((rows) => rows.filter((_, i) => i !== index));
  }

  setAdditionalYouTubeChannel(index: number, value: string): void {
    this.updateAdditionalYouTubeChannelRow(index, { youTubeChannelId: value });
  }

  setAdditionalYouTubePlaylist(index: number, value: string): void {
    this.updateAdditionalYouTubeChannelRow(index, { youTubePlaylistId: value });
  }

  private updateAdditionalYouTubeChannelRow(
    index: number,
    change: Partial<AdditionalYouTubeChannelRow>
  ): void {
    this.additionalYouTubeChannels.update((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...change } : row))
    );
  }

  async onSubmit() {
    const form = this.form();
    if (!form) {
      return;
    }
    normalizePodcastSocialHandles(form);
    if (this.additionalChannelsError()) {
      this.selectedTabIndex.set(PODCAST_DETAILS_TAB_INDEX);
      return;
    }
    if (form.valid) {
      const update: Podcast = {
        removed: form.controls.removed.value,
        indexRemoved: form.controls.indexRemoved.value,
        indexAllEpisodes: form.controls.indexAllEpisodes.value,
        bypassShortEpisodeChecking: form.controls.bypassShortEpisodeChecking.value,
        alwaysPromoteAsHero: form.controls.alwaysPromoteAsHero.value,
        carriesFilms: form.controls.carriesFilms.value,
        declinedFilmIds: this.originalPodcast?.declinedFilmIds?.length ? this.declinedFilms().map((f) => f.id) : undefined,
        releaseAuthority: form.controls.releaseAuthority.value == PodcastServiceType[PodcastServiceType.Unset] ? undefined : form.controls.releaseAuthority.value,
        primaryPostService: form.controls.primaryPostService.value == PodcastServiceType[PodcastServiceType.Unset] ? undefined : form.controls.primaryPostService.value,
        spotifyId: form.controls.spotifyId.value,
        appleId: form.controls.appleId.value,
        bbcSoundsBrandPid: form.controls.bbcSoundsBrandPid.value,
        youTubePublicationDelay: form.controls.youTubePublicationDelay.value,
        skipEnrichingFromYouTube: form.controls.skipEnrichingFromYouTube.value,
        twitterHandle: form.controls.twitterHandle.value,
        blueskyHandle: form.controls.blueskyHandle.value,
        titleRegex: form.controls.titleRegex.value,
        descriptionRegex: form.controls.descriptionRegex.value,
        episodeMatchRegex: form.controls.episodeMatchRegex.value,
        episodeIncludeTitleRegex: form.controls.episodeIncludeTitleRegex.value,
        defaultSubject: form.controls.defaultSubject.value,
        ignoreAllEpisodes: form.controls.ignoreAllEpisodes.value,
        youTubeChannelId: form.controls.youTubeChannelId.value,
        youTubePlaylistId: form.controls.youTubePlaylistId.value,
        additionalYouTubeChannels: normaliseAdditionalYouTubeChannels(this.additionalYouTubeChannels()),
        ignoredAssociatedSubjects: asStringArray(form.controls.ignoredAssociatedSubjects.value),
        ignoredSubjects: asStringArray(form.controls.ignoredSubjects.value),
        lang: form.controls.lang.value,
        knownTerms: asStringArray(form.controls.knownTerms.value),
        minimumDuration: asEmptyString(form.controls.minimumDuration.value),
        enrichmentHashTags: asStringArray(form.controls.enrichmentHashTags.value),
        hashTag: asEmptyString(form.controls.hashTag.value),
      };

      var changes = this.getChanges(this.originalPodcast!, update);
      if (Object.keys(changes).length == 0) {
        this.dialogRef.close({ noChange: true });
      } else {
        const proceed = await prepareBbcSoundsBrandPidChangesForSave(
          this.dialog,
          this.snackBar,
          form.controls.bbcSoundsBrandPid,
          changes,
          this.hasBbcSoundsEpisode()
        );
        if (!proceed) {
          return;
        }
        this.send(this.podcastId!, changes);
      }
    }
  }

  normalizeTwitterHandle() {
    const control = this.form()?.controls.twitterHandle;
    if (control) {
      normalizeHandleControl(control);
    }
  }

  normalizeBlueskyHandle() {
    const control = this.form()?.controls.blueskyHandle;
    if (control) {
      normalizeBlueskyHandleControl(control);
    }
  }

  normalizeHashTag() {
    const control = this.form()?.controls.hashTag;
    if (control) {
      normalizeHashTagControl(control);
    }
  }

  getChanges(prev: Podcast, now: Podcast): EditPodcastPost {
    return getPodcastChanges(prev, now);
  }

  protected displayIndexingHints(): YouTubeIndexingHints | null {
    return effectiveYouTubeIndexingHints(
      this.indexingHints(),
      this.form()?.controls.youTubePlaylistId.value
    );
  }

  /** Clears indexer hints immediately so the next hourly pass walks the playlist in full. */
  protected async forceFullYouTubeWalk(): Promise<void> {
    const id = this.podcastId;
    if (!id || this.clearingIndexingHints() || !this.displayIndexingHints()) {
      return;
    }
    const closed = await firstValueFrom(
      this.dialog
        .open(ConfirmComponent, {
          data: {
            title: 'Force full YouTube walk?',
            question:
              'Clear indexing hints for this playlist? The next indexing pass will walk the whole playlist and write fresh hints.'
          }
        })
        .afterClosed()
    );
    if ((closed as { result?: boolean } | undefined)?.result !== true) {
      return;
    }
    this.clearingIndexingHints.set(true);
    try {
      await firstValueFrom(this.curation.patchPodcast(id, { clearYouTubeIndexingHints: true }));
      // CQRS: acknowledgement is not the read model — re-GET and bind hints.
      const refreshed = await firstValueFrom(this.curation.getPodcast(id));
      const hints = refreshed.youTubeIndexingHints ?? null;
      this.indexingHints.set(hints);
      if (this.originalPodcast) {
        this.originalPodcast = { ...this.originalPodcast, youTubeIndexingHints: hints };
      }
      if (hints != null) {
        this.snackBar.open('Could not clear indexing hints.', 'Ok', { duration: 8000 });
        return;
      }
      this.snackBar.open('Indexing hints cleared. Next pass will do a full walk.', 'Ok', { duration: 8000 });
    } catch {
      this.snackBar.open('Could not clear indexing hints.', 'Ok', { duration: 8000 });
    } finally {
      this.clearingIndexingHints.set(false);
    }
  }

  send(id: string, changes: EditPodcastPost) {
    const dialogRef = this.dialog.open(EditPodcastSendComponent, { disableClose: true, autoFocus: true });
    dialogRef.componentInstance.submit(id, changes);
    dialogRef.afterClosed().subscribe(async result => {
      if (result.updated) {
        this.dialogRef.close({ updated: true, response: result.response });
      }
    });
  }

  /** Podcast name for Index backlog (edit loads by name; no rename field). */
  indexBacklogName(): string {
    return this.podcastName?.trim() || '';
  }

  indexBacklog() {
    const name = this.indexBacklogName();
    if (!name || !this.isAdmin()) {
      return;
    }
    confirmAndIndexPodcastBacklog(this.dialog, this.snackBar, this.router, name, {
      onBeforeReviewNavigate: () => this.dialogRef.close()
    });
  }

  async transferKind() {
    const targetKind = this.transferTarget();
    if (!this.podcastId || targetKind == null) {
      return;
    }

    const transferred = await confirmAndTransferPodcastKind(this.dialog, this.podcastId, targetKind);
    if (transferred) {
      this.dialogRef.close(transferred);
    }
  }

  onDefaultSubjectDropdownOpenChange(opened: boolean) {
    if (!opened) {
      this.defaultSubjectFilterTerm.set('');
    }
  }

  onIgnoredSubjectsDropdownOpenChange(opened: boolean) {
    if (!opened) {
      this.ignoredSubjectsFilterTerm.set('');
    }
  }

  onDefaultSubjectDropdownKeydown(event: KeyboardEvent) {
    this.applyFilterKey(event, this.defaultSubjectFilterTerm);
  }

  onIgnoredSubjectsDropdownKeydown(event: KeyboardEvent) {
    this.applyFilterKey(event, this.ignoredSubjectsFilterTerm);
  }

  filteredDefaultSubjects() {
    return filterSubjectsByTerm(this.defaultSubjects(), this.defaultSubjectFilterTerm());
  }

  filteredIgnoredSubjects() {
    const selected = this.form()?.controls.ignoredSubjects.value ?? [];
    const selectedSet = new Set(selected);
    return filterKeepingSelectedInOrder(this.ignoredSubjects(), this.ignoredSubjectsFilterTerm(), selectedSet);
  }

  applyFilterKey(event: KeyboardEvent, filterTerm: WritableSignal<string>) {
    applySubjectFilterKey(event, filterTerm, this.enableDesktopSubjectTypingFilter);
  }

}
