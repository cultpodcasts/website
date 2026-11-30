import { Component, Inject, ChangeDetectionStrategy, computed, inject, signal, WritableSignal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatTabsModule } from '@angular/material/tabs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Podcast } from '../podcast.interface';
import { firstValueFrom, forkJoin } from 'rxjs';
import { environment } from './../../environments/environment';
import { Subject } from '../subject.interface';
import { PodcastServiceType } from "../podcast-service-type.enum";
import { AddPodcastSendComponent } from '../add-podcast-send/add-podcast-send.component';
import { AddPodcastForm } from '../add-podcast-form.interface';
import { AddPodcastPost } from '../add-podcast-post.interface';
import { MatInputModule } from '@angular/material/input';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { KeyValuePipe } from '@angular/common';
import { MatMenuModule } from '@angular/material/menu';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NamedRegexPreset } from '../regex-presets.interface';
import { RegexPresetsService } from '../regex-presets.service';
import { filterKeepingSelectedInOrder } from '../subject-filter.util';
import { buildPodcastLanguageOptions } from '../language-options.util';
import { CatalogueParentKind } from '../catalogue-parent-kind.enum';
import { EditPodcastDialogResponse } from '../edit-podcast-dialog-response.interface';
import { confirmAndIndexPodcastBacklog } from '../podcast-index-from-dialog';
import { confirmAndTransferPodcastKind } from '../podcast-transfer-from-dialog';
import {
  applyBbcSoundsBrandPidLookup,
  confirmBbcSoundsBrandPidIfNeeded
} from '../bbc-sounds-brand-pid-ux';
import {
  buildPodcastFormControls,
  filterSubjectsByTerm,
  getPodcastChanges,
  noCompareFunction,
  asEmptyString,
  asStringArray,
  normalizeHandleControl,
  normalizeHashTagControl,
  normalizePodcastSocialHandles,
  PODCAST_REGEXS_TAB_INDEX,
  syncIndexAllEpisodesWithIncludeTitleRegex
} from '../podcast-form.util';

@Component({
  selector: 'app-add-podcast-dialog-component',
  imports: [
    MatDialogModule,
    MatProgressSpinnerModule,
    MatButtonModule,
    ReactiveFormsModule,
    MatTabsModule,
    MatFormFieldModule,
    MatSelectModule,
    MatInputModule,
    MatCheckboxModule,
    KeyValuePipe,
    MatMenuModule,
    MatIconModule
  ],
  templateUrl: './add-podcast-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './add-podcast-dialog.component.sass'
})
export class AddPodcastDialogComponent {
  readonly enableDesktopSubjectTypingFilter: boolean = typeof window !== 'undefined'
    && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  protected readonly noCompareFunction = noCompareFunction;

  podcastName: string;
  readonly isLoading = signal<boolean>(true);
  readonly isInError = signal<boolean>(false);
  readonly notFound = signal<boolean>(false);
  podcastServices = Object
    .values(PodcastServiceType)
    .filter(value => typeof value !== 'number')
    .map(x => x as keyof typeof PodcastServiceType)

  readonly form = signal<FormGroup<AddPodcastForm> | undefined>(undefined);
  originalPodcast: Podcast | undefined;
  readonly defaultSubjects = signal<string[]>([]);
  readonly ignoredSubjects = signal<string[]>([]);
  readonly defaultSubjectFilterTerm = signal<string>('');
  readonly ignoredSubjectsFilterTerm = signal<string>('');
  readonly languages = signal<{ [key: string]: string }>({});
  readonly titleRegexPresets = signal<NamedRegexPreset[]>([]);
  readonly descriptionRegexPresets = signal<NamedRegexPreset[]>([]);
  readonly includeTitleRegexPresets = signal<NamedRegexPreset[]>([]);
  podcastId: string;
  readonly highlightSubjectsTab = signal<boolean>(false);
  readonly highlightLanguageTab = signal<boolean>(false);
  readonly selectedTabIndex = signal(0);
  readonly indexAllOverriddenByIncludeTitle = signal(false);
  readonly highlightIncludeTitleRegex = signal(false);
  readonly transferTarget = signal<CatalogueParentKind | null>(null);
  /** From GET `hasBbcSoundsEpisode` — gates URL→PID Resolve and the BBC confirm path (#734). */
  readonly hasBbcSoundsEpisode = signal(false);
  protected readonly CatalogueParentKind = CatalogueParentKind;
  private indexAllIncludeTitleSync: { unsubscribe: () => void } | undefined;
  private highlightIncludeTitleTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly router = inject(Router);
  private readonly authRoles = toSignal(inject(AuthServiceWrapper).roles, { initialValue: [] as string[] });
  /** Index backlog now is admin only: a full walk spends provider quota and writes the whole back catalogue (#1433). */
  readonly isAdmin = computed(() => this.authRoles().includes('Admin'));

  constructor(
    private auth: AuthServiceWrapper,
    private http: HttpClient,
    private regexPresetsService: RegexPresetsService,
    private dialogRef: MatDialogRef<AddPodcastDialogComponent, EditPodcastDialogResponse>,
    @Inject(MAT_DIALOG_DATA) public data: {
      podcastName: string,
      defaultSubjectFromEpisode?: string,
      forceBypassShortEpisodeChecking?: boolean,
      podcastId: string,
      episodeId?: string,
      episodeLangUnset?: boolean,
      defaultLanguageFromDetection?: boolean
    },
    private dialog: MatDialog,
    private snackBar: MatSnackBar,
  ) {
    this.podcastName = data.podcastName;
    this.podcastId = data.podcastId;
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
      const podcastEndpoint = new URL(`/podcast/${this.podcastId}`, environment.api).toString();
      const subjectsEndpoint = new URL("/subjects", environment.api).toString();
      const languagesEndpoint = new URL("/languages", environment.api).toString();

      var resp = await firstValueFrom(forkJoin(
        {
          podcast: this.http.get<Podcast>(podcastEndpoint, { headers: headers, observe: "response" }),
          subjects: this.http.get<Subject[]>(subjectsEndpoint, { headers: headers }),
          languages: this.http.get<{ [key: string]: string }>(languagesEndpoint, { headers: headers })
        }
      ));
      if (resp.podcast.status == 200 && resp.podcast.body) {
        this.originalPodcast = resp.podcast.body;
        this.hasBbcSoundsEpisode.set(resp.podcast.body.hasBbcSoundsEpisode === true);
        const form = new FormGroup<AddPodcastForm>({
          podcastName: new FormControl(this.podcastName, { nonNullable: true }),
          ...buildPodcastFormControls(resp.podcast.body)
        });
        this.form.set(form);
        this.syncIndexRemovedEnabled(form);
        this.wireIndexAllIncludeTitleSync(form);
        if (this.data.forceBypassShortEpisodeChecking) {
          form.controls.bypassShortEpisodeChecking.setValue(true);
        }

        const desiredDefaultSubject = this.data.defaultSubjectFromEpisode ?? resp.podcast.body.defaultSubject;
        if (desiredDefaultSubject != null) {
          form.controls.defaultSubject.setValue(desiredDefaultSubject);
        }
        this.highlightSubjectsTab.set(this.data.defaultSubjectFromEpisode != null
          && desiredDefaultSubject != null
          && desiredDefaultSubject !== '');
        this.highlightLanguageTab.set(this.data.defaultLanguageFromDetection === true
          && form.controls.lang.value !== 'unset');

        let initial: string[] = [];
        if (desiredDefaultSubject != null) {
          initial.push(desiredDefaultSubject);
        }
        this.defaultSubjects.set([...initial].concat(resp.subjects.filter(x => desiredDefaultSubject == null || desiredDefaultSubject != x.name).map(x => x.name)));
        const ignoredSubjects = resp.podcast.body.ignoredSubjects ?? [];
        this.ignoredSubjects.set(ignoredSubjects.concat(resp.subjects.filter(x => !ignoredSubjects.includes(x.name)).map(x => x.name)));
        this.languages.set(buildPodcastLanguageOptions(resp.languages));
        this.isLoading.set(false);
      } else {
        this.isLoading.set(false);
        this.isInError.set(true);
        if (resp.podcast.status == 404) {
          this.notFound.set(true);
        }
      }
    } catch (e) {
      console.error(e);
      this.isLoading.set(false);
      this.isInError.set(true);
    }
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

  applyTitleRegexPreset(pattern: string): void {
    const form = this.form();
    if (!form) {
      return;
    }

    this.regexPresetsService.applyTitleRegexPreset(
      pattern,
      form.controls.titleRegex,
      form.controls.podcastName.value ?? this.podcastName,
    );
  }

  applyDescriptionRegexPreset(pattern: string): void {
    const form = this.form();
    if (!form) {
      return;
    }

    this.regexPresetsService.applyDescriptionRegexPreset(
      pattern,
      form.controls.descriptionRegex,
      form.controls.podcastName.value ?? this.podcastName,
    );
  }

  applyIncludeTitleRegexPreset(pattern: string): void {
    const form = this.form();
    if (!form) {
      return;
    }

    this.regexPresetsService.applyIncludeTitleRegexPreset(
      pattern,
      form.controls.episodeIncludeTitleRegex,
      form.controls.podcastName.value ?? this.podcastName,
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

  private syncIndexRemovedEnabled(form: FormGroup<AddPodcastForm>): void {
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
    if (!this.hasBbcSoundsEpisode()) {
      return;
    }
    const control = this.form()?.controls.bbcSoundsBrandPid;
    if (!control) {
      return;
    }
    const resolved = applyBbcSoundsBrandPidLookup(control.value);
    if (resolved == null) {
      this.snackBar.open('Could not resolve a BBC Sounds brand PID from that value.', 'Ok', {
        duration: 8000
      });
      return;
    }
    control.setValue(resolved);
  }

  async onSubmit() {
    const form = this.form();
    if (!form) {
      return;
    }
    normalizePodcastSocialHandles(form);
    if (form.valid) {
      const update: Podcast = {
        name: form.controls.podcastName.value,
        removed: form.controls.removed.value,
        indexRemoved: form.controls.indexRemoved.value,
        indexAllEpisodes: form.controls.indexAllEpisodes.value,
        bypassShortEpisodeChecking: form.controls.bypassShortEpisodeChecking.value,
        alwaysPromoteAsHero: form.controls.alwaysPromoteAsHero.value,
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
        const proceed = await confirmBbcSoundsBrandPidIfNeeded(
          this.dialog,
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
      normalizeHandleControl(control);
    }
  }

  normalizeHashTag() {
    const control = this.form()?.controls.hashTag;
    if (control) {
      normalizeHashTagControl(control);
    }
  }

  getChanges(prev: Podcast, now: Podcast): AddPodcastPost {
    const changes: AddPodcastPost = getPodcastChanges(prev, now);
    if (prev.name != now.name) changes.name = now.name;
    return changes;
  }

  send(podcastId: string, changes: AddPodcastPost) {
    const dialogRef = this.dialog.open(AddPodcastSendComponent, { disableClose: true, autoFocus: true });
    dialogRef.componentInstance.submit(podcastId, changes);
    dialogRef.afterClosed().subscribe(async result => {
      if (result.updated) {
        await this.applyEpisodeLanguageFromPodcast(podcastId, changes);
        this.dialogRef.close({ updated: true, response: result.response });
      }
    });
  }

  /** Podcast name for Index backlog — persisted/create name only (unsaved rename is not indexed). */
  indexBacklogName(): string {
    return this.originalPodcast?.name?.trim() || this.podcastName?.trim() || '';
  }

  indexBacklog() {
    const name = this.indexBacklogName();
    if (!name || !this.isAdmin()) {
      return;
    }
    confirmAndIndexPodcastBacklog(this.dialog, this.snackBar, this.router, name);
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

  private async applyEpisodeLanguageFromPodcast(podcastId: string, changes: AddPodcastPost) {
    if (!this.data.episodeLangUnset || !this.data.episodeId) {
      return;
    }

    const podcastLang = changes.lang;
    if (!podcastLang || podcastLang === 'unset') {
      return;
    }

    try {
      const token = await firstValueFrom(this.auth.authService.getAccessTokenSilently({
        authorizationParams: {
          audience: `https://api.cultpodcasts.com/`,
          scope: 'curate'
        }
      }));
      let headers: HttpHeaders = new HttpHeaders();
      headers = headers.set('Authorization', 'Bearer ' + token);
      const episodeEndpoint = new URL(`/episode/${podcastId}/${this.data.episodeId}`, environment.api).toString();
      await firstValueFrom(this.http.patch(episodeEndpoint, { lang: podcastLang }, { headers }));
    } catch (error) {
      console.error('Failed to apply podcast default language to episode.', error);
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

  onTabChange(selectedIndex: number) {
    this.selectedTabIndex.set(selectedIndex);
    if (selectedIndex === 2) {
      this.highlightSubjectsTab.set(false);
    }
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

  private wireIndexAllIncludeTitleSync(form: FormGroup<AddPodcastForm>): void {
    this.indexAllIncludeTitleSync?.unsubscribe();
    this.indexAllIncludeTitleSync = syncIndexAllEpisodesWithIncludeTitleRegex(
      form.controls.indexAllEpisodes,
      form.controls.episodeIncludeTitleRegex,
      blocked => this.indexAllOverriddenByIncludeTitle.set(blocked),
    );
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
    if (!this.enableDesktopSubjectTypingFilter) {
      return;
    }
    if (event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }

    if (event.key === 'Backspace') {
      const value = filterTerm();
      if (value.length > 0) {
        filterTerm.set(value.substring(0, value.length - 1));
      }
      event.preventDefault();
      return;
    }

    if (event.key === 'Escape') {
      filterTerm.set('');
      event.preventDefault();
      return;
    }

    if (event.key.length === 1) {
      filterTerm.set(filterTerm() + event.key);
      event.preventDefault();
    }
  }

}
