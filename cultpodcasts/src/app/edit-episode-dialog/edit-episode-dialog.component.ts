import { Component, Inject, ChangeDetectionStrategy, signal, ChangeDetectorRef, computed } from '@angular/core';
import { CdkTextareaAutosize, TextFieldModule } from '@angular/cdk/text-field';
import { MatInputModule } from '@angular/material/input';
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogModule, MatDialog } from '@angular/material/dialog';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom, forkJoin, catchError, of, throwError } from 'rxjs';
import { environment } from './../../environments/environment';
import { ApiEpisode, ApprovalDecision } from '../api-episode.interface';
import { ApprovalStatusDto, type EpisodeUpdateResponse } from '@cultpodcasts/contracts';
import { Subject } from '../subject.interface';
import { Person } from '../person.interface';
import { PersonMatch } from '../person-match.interface';
import { peopleFromDto, personMatchesFromDto } from '../person-dto.util';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatButtonModule } from '@angular/material/button';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { EpisodeForm } from '../episode-form.interface';
import { MatTabsModule } from '@angular/material/tabs';
import { MatSelectModule } from '@angular/material/select';
import { MatFormFieldModule } from '@angular/material/form-field';
import { EpisodePost } from '../episode-post.interface';
import { EditEpisodeSendComponent } from '../edit-episode-send/edit-episode-send.component';
import { MatExpansionModule } from '@angular/material/expansion';
import { socialRetractFailed } from '../social-retract-result';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { KeyValuePipe } from '@angular/common';
import subjectNamesConfig from '../hoisted-subject-names.json';
import { Podcast } from '../podcast.interface';
import { podcastGetPath } from '../podcast-get-path';
import { MatDividerModule } from '@angular/material/divider';
import { buildEpisodeLanguageOptions } from '../language-options.util';
import { EditPersonDialogComponent } from '../edit-person-dialog/edit-person-dialog.component';
import { FeatureSwitch } from '../feature-switch.enum';
import { FeatureSwitchService } from '../feature-switch-service';
import { MatIconModule } from '@angular/material/icon';
import { ImagePreviewDialogComponent } from '../image-preview-dialog/image-preview-dialog.component';
import {
  buildEpisodeForm,
  clearFormControl,
  clearNonNullableStringControl,
  additionalServicePreviewKey,
  collectEpisodeImagePreviews,
  episodeCataloguePeople,
  applyGuestSelection,
  getEpisodeChanges,
  hasNonEmptyUrlValue,
  addAdditionalUrlControl,
  applyEpisodeFormServiceFields,
  removeAdditionalUrlControl,
  mergeEpisodeSubjects,
  noCompareFunction,
  openExternalUrl,
  personLabel,
  regroupGuests as regroupGuestsPure,
  regroupSubjects as regroupSubjectsPure,
  withoutGuestSuggestion,
  type EpisodeFormUpdate,
  type EpisodeImageService
} from '../episode-form.util';
import { normalizeHashTagControl } from '../podcast-form.util';
import { serviceLabelForUrl } from '../service-catalog';
import { Router } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { filmPageCommands, podcastEpisodePageCommands, tvShowEpisodePageCommands } from '../catalogue-links';
import { MoveEpisodeToFilmDialogComponent } from '../move-episode-to-film-dialog/move-episode-to-film-dialog.component';
import { MoveEpisodeToFilmDialogClose, MoveEpisodeToFilmDialogData } from '../episode-film-move.interface';
import { MoveEpisodeToPodcastDialogComponent } from '../move-episode-to-podcast-dialog/move-episode-to-podcast-dialog.component';
import {
  MoveEpisodeToPodcastDialogClose,
  MoveEpisodeToPodcastDialogData
} from '../episode-podcast-move.interface';
import { AttachTrailerDialogClose, AttachTrailerDialogData } from '../episode-trailer-attach.interface';
import { AttachTrailerDialogComponent, attachedAsTrailerMessage } from '../attach-trailer-dialog/attach-trailer-dialog.component';
import { MoveEpisodeToTvShowDialogComponent } from '../move-episode-to-tv-show-dialog/move-episode-to-tv-show-dialog.component';
import { MoveEpisodeToTvShowDialogClose, MoveEpisodeToTvShowDialogData } from '../episode-tv-show-move.interface';
import { AttachTvShowTrailerDialogComponent, attachedAsTvShowTrailerMessage } from '../attach-tv-show-trailer-dialog/attach-tv-show-trailer-dialog.component';
import { AttachTvShowTrailerDialogClose, AttachTvShowTrailerDialogData } from '../episode-tv-show-trailer-attach.interface';
import { MergeDuplicateEpisodesDialogComponent } from '../merge-duplicate-episodes-dialog/merge-duplicate-episodes-dialog.component';
import {
  MergeDuplicateEpisodesDialogClose,
  MergeDuplicateEpisodesDialogData
} from '../episode-merge.interface';
import { hubPathCommands } from '../catalogue-hub';
import { SELECT_REORDER } from '../select-reorder';
import { FilmYouTubeAlternatesEditComponent } from '../film-youtube-alternates-edit/film-youtube-alternates-edit.component';
import { staleYouTubeAlternatesMessage } from '../youtube-keep-list';

@Component({
  selector: 'app-edit-episode-dialog',
  imports: [
    SELECT_REORDER,
    MatDialogModule,
    MatProgressSpinnerModule,
    MatButtonModule,
    ReactiveFormsModule,
    MatTabsModule,
    MatFormFieldModule,
    MatSelectModule,
    MatExpansionModule,
    CdkTextareaAutosize,
    TextFieldModule,
    MatInputModule,
    MatCheckboxModule,
    KeyValuePipe,
    MatDividerModule,
    MatIconModule,
    FilmYouTubeAlternatesEditComponent
  ],
  templateUrl: './edit-episode-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './edit-episode-dialog.component.sass'
})
export class EditEpisodeDialogComponent {
  protected FeatureSwitch = FeatureSwitch;
  readonly hoistedSubjectNames: string[] = subjectNamesConfig.hostedSubjectNames;
  readonly enableDesktopSubjectTypingFilter: boolean = typeof window !== 'undefined'
    && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  protected readonly personLabel = personLabel;
  protected readonly noCompareFunction = noCompareFunction;
  protected readonly hasNonEmptyUrlValue = hasNonEmptyUrlValue;
  protected readonly openExternalUrl = openExternalUrl;

  episodeId: string;
  podcastIdentifier: string;
  readonly podcastName = signal<string>("");
  readonly isLoading = signal<boolean>(true);
  readonly isInError = signal<boolean>(false);
  /** Stale additional-YouTube keep-list, shown instead of opening the save dialog. */
  readonly submitError = signal('');
  /** RPP #1484: the loaded episode's approval status (null means approved, as on every ordinary episode). */
  readonly approvalStatus = signal<ApprovalStatusDto | null>(null);
  protected readonly ApprovalStatusDto = ApprovalStatusDto;
  /** RPP #1484: the curator's approve / reject choice, sent with Save. */
  readonly approvalDecision = signal<ApprovalDecision | null>(null);
  subjects: string[] = [];
  allSubjects: string[] = [];
  readonly selectedSubjects = signal<string[]>([]);
  readonly hoistedSubjects = signal<string[]>([]);
  readonly otherSubjects = signal<string[]>([]);
  readonly subjectsFilterTerm = signal<string>('');
  allPeople: Person[] = [];
  readonly selectedGuests = signal<Person[]>([]);
  readonly otherPeople = signal<Person[]>([]);
  readonly guestsFilterTerm = signal<string>('');
  readonly guestSuggestions = signal<PersonMatch[]>([]);
  readonly languages = signal<{ [key: string]: string }>({});

  readonly form = signal<FormGroup<EpisodeForm> | undefined>(undefined);
  originalEpisode: ApiEpisode | undefined;
  podcastDefaultSubject: string | null = null;
  podcastId: string = "";
  protected readonly canMoveToFilm = environment.catalogueParentCuration.edit;
  private readonly authRoles = signal<string[]>([]);
  /** Admin-only Catalogue control (RPP #1670); curators keep the other Catalogue moves. */
  protected readonly canMoveToPodcast = computed(
    () => this.canMoveToFilm && this.authRoles().includes('Admin'));

  constructor(
    private auth: AuthServiceWrapper,
    private http: HttpClient,
    private dialogRef: MatDialogRef<EditEpisodeDialogComponent, any>,
    @Inject(MAT_DIALOG_DATA) public data: { podcastIdentifier: string, episodeId: string },
    private dialog: MatDialog,
    protected featureSwitchService: FeatureSwitchService,
    private cdr: ChangeDetectorRef,
    private router: Router,
    private snackBar: MatSnackBar,
  ) {
    this.episodeId = data.episodeId;
    this.podcastIdentifier = data.podcastIdentifier;
    this.auth.roles?.subscribe(roles => {
      this.authRoles.set(roles ?? []);
      this.cdr.markForCheck();
    });
  }

  async ngOnInit(): Promise<any> {
    var token = await firstValueFrom(this.auth.authService.getAccessTokenSilently({
      authorizationParams: {
        audience: `https://api.cultpodcasts.com/`,
        scope: 'curate'
      }
    }));
    try {
      let headers: HttpHeaders = new HttpHeaders();
      headers = headers.set("Authorization", "Bearer " + token);
      const episodeEndpoint = new URL(`/episode/${encodeURIComponent(this.podcastIdentifier)}/${this.episodeId}`, environment.api).toString();
      const subjectsEndpoint = new URL("/subjects", environment.api).toString();
      const peopleEndpoint = new URL("/people", environment.api).toString();
      const languagesEndpoint = new URL("/languages", environment.api).toString();

      var resp = await firstValueFrom(forkJoin(
        {
          episode: this.http.get<ApiEpisode>(episodeEndpoint, { headers: headers }),
          subjects: this.http.get<Subject[]>(subjectsEndpoint, { headers: headers }),
          people: this.http.get<Person[]>(peopleEndpoint, { headers: headers }).pipe(
            catchError(err => err?.status === 404 ? of([] as Person[]) : throwError(() => err))
          ),
          languages: this.http.get<{ [key: string]: string }>(languagesEndpoint, { headers: headers })
        }
      ));

      this.originalEpisode = resp.episode;

      const podcast = await this.getPodcast(headers, this.podcastIdentifier);
      if (!podcast) {
        this.isLoading.set(false);
        this.isInError.set(true);
        return;
      }
      this.podcastDefaultSubject = podcast?.defaultSubject ?? null;
      this.podcastName.set(podcast.name!);
      this.podcastId = podcast.id!;

      this.form.set(this.withSplitOffReview(resp.episode, buildEpisodeForm(resp.episode)));
      this.allPeople = episodeCataloguePeople(
        resp.people,
        peopleFromDto(resp.episode.guestPeople),
        personMatchesFromDto(resp.episode.guestSuggestions)
      );
      this.guestSuggestions.set(personMatchesFromDto(resp.episode.guestSuggestions) ?? []);
      this.regroupGuests(resp.episode.guests ?? []);
      const { subjects, allSubjects } = mergeEpisodeSubjects(resp.episode.subjects, resp.subjects, this.podcastDefaultSubject);
      this.subjects = subjects;
      this.allSubjects = allSubjects;
      this.regroupSubjects(resp.episode.subjects);
      this.languages.set(buildEpisodeLanguageOptions(resp.languages));
      this.isLoading.set(false);
    } catch (e) {
      console.error(e);
      this.isLoading.set(false);
      this.isInError.set(true);
    }
  }

  /** Curator: move this one episode into a new Film, then open the film page by its short id. */
  moveToFilm() {
    if (!this.podcastId || !this.originalEpisode) {
      return;
    }
    const data: MoveEpisodeToFilmDialogData = {
      podcastId: this.podcastId,
      episodeId: this.episodeId,
      episodeTitle: this.originalEpisode.title,
      release: this.originalEpisode.release,
      hasUnsavedChanges: this.form()?.dirty ?? false
    };
    this.dialog.open<MoveEpisodeToFilmDialogComponent, MoveEpisodeToFilmDialogData, MoveEpisodeToFilmDialogClose>(
      MoveEpisodeToFilmDialogComponent, { data: data, disableClose: true, autoFocus: true, width: '90%', maxWidth: '600px' })
      .afterClosed()
      .subscribe(result => {
        if (!result?.moved || !result.filmId || !result.name) {
          return;
        }
        this.dialogRef.close({ movedToFilm: true, podcastId: this.podcastId });
        this.snackBar.open(result.merged ? "Merged into film" : "Moved to film", "Ok", { duration: 10000 });
        this.router.navigate(filmPageCommands(result.name, result.filmId));
      });
  }

  /** Admin: re-parent this episode under another podcast (same shortId), then open the new podcast page. */
  moveToPodcast() {
    if (!this.podcastId || !this.originalEpisode || !this.canMoveToPodcast()) {
      return;
    }
    const data: MoveEpisodeToPodcastDialogData = {
      podcastId: this.podcastId,
      podcastName: this.podcastName() || this.podcastIdentifier,
      episodeId: this.episodeId,
      episodeTitle: this.originalEpisode.title,
      hasUnsavedChanges: this.form()?.dirty ?? false
    };
    this.dialog.open<
      MoveEpisodeToPodcastDialogComponent,
      MoveEpisodeToPodcastDialogData,
      MoveEpisodeToPodcastDialogClose
    >(MoveEpisodeToPodcastDialogComponent, {
      data,
      disableClose: true,
      autoFocus: true,
      width: '90%',
      maxWidth: '600px'
    })
      .afterClosed()
      .subscribe(result => {
        if (!result?.moved || !result.targetPodcastName || !result.episodeId) {
          return;
        }
        this.dialogRef.close({ movedToPodcast: true, podcastId: this.podcastId });
        this.snackBar.open('Moved to podcast', 'Ok', { duration: 10000 });
        this.router.navigate(podcastEpisodePageCommands(result.targetPodcastName, result.episodeId));
      });
  }

  /**
   * Curator: merge one or more same-podcast duplicates into this episode (RPP #1471), then GET-refresh the target.
   */
  mergeDuplicates() {
    if (!this.podcastId || !this.originalEpisode) {
      return;
    }
    const data: MergeDuplicateEpisodesDialogData = {
      podcastId: this.podcastId,
      episodeId: this.episodeId,
      episodeTitle: this.originalEpisode.title,
      hasUnsavedChanges: this.form()?.dirty ?? false
    };
    this.dialog.open<
      MergeDuplicateEpisodesDialogComponent,
      MergeDuplicateEpisodesDialogData,
      MergeDuplicateEpisodesDialogClose
    >(MergeDuplicateEpisodesDialogComponent, {
      data,
      disableClose: true,
      autoFocus: true,
      width: '90%',
      maxWidth: '600px'
    })
      .afterClosed()
      .subscribe(result => {
        if (!result?.merged) {
          return;
        }
        const count = result.mergedSourceEpisodeIds?.length ?? 0;
        this.snackBar.open(
          count === 1 ? 'Merged 1 duplicate episode' : `Merged ${count} duplicate episodes`,
          'Ok',
          { duration: 10000 }
        );
        this.isLoading.set(true);
        this.isInError.set(false);
        this.submitError.set('');
        void this.ngOnInit();
      });
  }

  /** Curator: attach this one episode to a film as a trailer (creating the film if none has the name), then open the film page. */
  attachAsTrailer() {
    if (!this.podcastId || !this.originalEpisode) {
      return;
    }
    const data: AttachTrailerDialogData = {
      podcastId: this.podcastId,
      episodeId: this.episodeId,
      episodeTitle: this.originalEpisode.title,
      hasUnsavedChanges: this.form()?.dirty ?? false
    };
    this.dialog.open<AttachTrailerDialogComponent, AttachTrailerDialogData, AttachTrailerDialogClose>(
      AttachTrailerDialogComponent, { data: data, disableClose: true, autoFocus: true, width: '90%', maxWidth: '600px' })
      .afterClosed()
      .subscribe(result => {
        // The episode has left the podcast once attached, even when the response names no film id (a created film).
        if (!result?.attached) {
          return;
        }
        this.dialogRef.close({ attachedAsTrailer: true, podcastId: this.podcastId });
        this.snackBar.open(attachedAsTrailerMessage(result), "Ok", { duration: 10000 });
        if (result.name && result.filmId) {
          this.router.navigate(filmPageCommands(result.name, result.filmId));
        }
      });
  }

  /**
   * Curator: attach this one episode to a TV show as a trailer / clip (creating the show if none has the name), then open
   * the TV show page, which lists its trailers (RPP #1412).
   */
  attachAsTvShowTrailer() {
    if (!this.podcastId || !this.originalEpisode) {
      return;
    }
    const data: AttachTvShowTrailerDialogData = {
      podcastId: this.podcastId,
      podcastName: this.podcastName(),
      episodeId: this.episodeId,
      episodeTitle: this.originalEpisode.title,
      hasUnsavedChanges: this.form()?.dirty ?? false
    };
    this.dialog.open<AttachTvShowTrailerDialogComponent, AttachTvShowTrailerDialogData, AttachTvShowTrailerDialogClose>(
      AttachTvShowTrailerDialogComponent, { data: data, disableClose: true, autoFocus: true, width: '90%', maxWidth: '600px' })
      .afterClosed()
      .subscribe(result => {
        if (!result?.attached) {
          return;
        }
        this.dialogRef.close({ attachedAsTvShowTrailer: true, podcastId: this.podcastId });
        this.snackBar.open(attachedAsTvShowTrailerMessage(result), "Ok", { duration: 10000 });
        if (result.tvShowName) {
          this.router.navigate(hubPathCommands('tv', result.tvShowName));
        }
      });
  }

  /** Curator: move this one episode into an existing or new TV show, then open the TV episode page by its short id. */
  moveToTvShow() {
    if (!this.podcastId || !this.originalEpisode) {
      return;
    }
    const data: MoveEpisodeToTvShowDialogData = {
      podcastId: this.podcastId,
      podcastName: this.podcastName(),
      episodeId: this.episodeId,
      episodeTitle: this.originalEpisode.title,
      release: this.originalEpisode.release,
      hasUnsavedChanges: this.form()?.dirty ?? false
    };
    this.dialog.open<MoveEpisodeToTvShowDialogComponent, MoveEpisodeToTvShowDialogData, MoveEpisodeToTvShowDialogClose>(
      MoveEpisodeToTvShowDialogComponent, { data: data, disableClose: true, autoFocus: true, width: '90%', maxWidth: '600px' })
      .afterClosed()
      .subscribe(result => {
        if (!result?.moved) {
          return;
        }
        this.dialogRef.close({ movedToTvShow: true, podcastId: this.podcastId });
        this.snackBar.open(result.createdShow ? "Moved to new TV show" : "Moved to TV show", "Ok", { duration: 10000 });
        if (result.tvShowName && result.episodeId) {
          this.router.navigate(tvShowEpisodePageCommands(result.tvShowName, result.episodeId));
        }
      });
  }

  close() {
    this.dialogRef.close({ closed: true });
  }

  protected readonly clearField = clearFormControl;
  protected readonly clearNonNullableStringControl = clearNonNullableStringControl;
  protected readonly serviceLabelForUrl = serviceLabelForUrl;
  protected readonly additionalServicePreviewKey = additionalServicePreviewKey;

  addAdditionalUrl() {
    const form = this.form();
    if (form) {
      addAdditionalUrlControl(form);
    }
  }

  removeAdditionalUrl(index: number) {
    const form = this.form();
    if (form) {
      removeAdditionalUrlControl(form, index);
    }
  }

  normalizeHashTag() {
    const control = this.form()?.controls.hashTag;
    if (control) {
      normalizeHashTagControl(control);
    }
  }

  previewImage(service: EpisodeImageService) {
    const form = this.form();
    if (!form) {
      return;
    }
    const images = collectEpisodeImagePreviews(form);
    if (images.length === 0) {
      return;
    }
    this.dialog.open(ImagePreviewDialogComponent, {
      data: { images, initialService: service },
      maxWidth: 'min(920px, 95vw)',
      width: 'min(920px, 95vw)'
    });
  }

  /**
   * RPP #1484: records the episode's approval status. A held split-off is made public only by approving it (the API
   * rejects clearing removed), so its Removed box is disabled.
   */
  withSplitOffReview<T extends ReturnType<typeof buildEpisodeForm>>(episode: ApiEpisode, form: T): T {
    this.approvalStatus.set(episode.approvalStatus ?? null);
    this.approvalDecision.set(null);
    if (this.isHeldSplitOff()) {
      form.controls.removed.disable();
    }
    return form;
  }

  /** RPP #1484: awaiting approval or rejected: hidden until a curator approves it. Null means approved. */
  isHeldSplitOff(): boolean {
    return this.approvalStatus() != null;
  }

  /** RPP #1484: picks Approve or Reject for Save; picking the chosen one again clears it. */
  setApprovalDecision(decision: ApprovalDecision) {
    this.approvalDecision.set(this.approvalDecision() === decision ? null : decision);
  }

  onSubmit() {
    const form = this.form();
    if (form?.valid) {

      const update: EpisodeFormUpdate = {
        id: this.episodeId,
        title: form.controls.title.value,
        description: form.controls.description.value,
        posted: form.controls.posted.value,
        tweeted: form.controls.tweeted.value,
        bluesky: form.controls.blueskyPosted.value,
        ignored: form.controls.ignored.value,
        removed: form.controls.removed.value,
        explicit: form.controls.explicit.value,
        release: new Date(form.controls.release.value),
        duration: form.controls.duration.value,
        urls: {
        },
        images: {
          spotify: form.controls.spotifyImage.value,
          apple: form.controls.appleImage.value,
          youtube: form.controls.youtubeImage.value
        },
        subjects: form.controls.subjects.value,
        searchTerms: form.controls.searchTerms.value,
        hashTag: form.controls.hashTag.value?.trim() || null,
        lang: form.controls.lang.value,
        guests: form.controls.guests.value,
        additionalYouTubeEdits: form.controls.additionalYouTube.getRawValue(),
        promoteYouTubeId: form.controls.promoteYouTubeId.value,
      };
      applyEpisodeFormServiceFields(form, update);
      var changes = getEpisodeChanges(this.originalEpisode!, update);
      const approvalDecision = this.approvalDecision();
      if (approvalDecision === 'Approve' || (approvalDecision === 'Reject' && this.approvalStatus() === ApprovalStatusDto.AwaitingApproval)) {
        // RPP #1484: the API sets removed; approving clears the status so it posts under the usual rules.
        delete changes.removed;
        changes.approvalDecision = approvalDecision;
      }
      if (Object.keys(changes).length == 0) {
        this.dialogRef.close({ noChange: true, podcastId: this.podcastId });
      } else if (changes.additionalYouTube !== undefined) {
        void this.sendAfterYouTubeKeepListCheck(changes);
      } else {
        this.submitError.set('');
        this.send(this.originalEpisode?.podcastId!, this.episodeId, changes);
      }
    }
  }

  /**
   * Additional YouTube is a keep-list: an upload attached after this dialog loaded is not in the list, so sending
   * it would drop that upload. Re-read the episode and stay open when it has an id this dialog never saw.
   */
  private async sendAfterYouTubeKeepListCheck(changes: EpisodePost): Promise<void> {
    const known = new Set((this.originalEpisode?.additionalYouTube ?? []).map(item => item.youTubeId));
    try {
      const token = await firstValueFrom(this.auth.authService.getAccessTokenSilently({
        authorizationParams: {
          audience: `https://api.cultpodcasts.com/`,
          scope: 'curate'
        }
      }));
      const headers = new HttpHeaders().set('Authorization', 'Bearer ' + token);
      const episodeEndpoint = new URL(
        `/episode/${encodeURIComponent(this.podcastIdentifier)}/${this.episodeId}`,
        environment.api
      ).toString();
      const latest = await firstValueFrom(this.http.get<ApiEpisode>(episodeEndpoint, { headers }));
      const added = (latest.additionalYouTube ?? []).filter(item => !known.has(item.youTubeId));
      if (added.length > 0) {
        this.submitError.set(staleYouTubeAlternatesMessage(added.length, 'episode'));
        this.cdr.markForCheck();
        return;
      }
    } catch (e) {
      console.error(e);
      this.submitError.set('Could not check additional YouTube uploads before saving');
      this.cdr.markForCheck();
      return;
    }
    this.submitError.set('');
    this.send(this.originalEpisode?.podcastId!, this.episodeId, changes);
  }

  send(podcastId: string, episodeId: string, changes: EpisodePost) {
    const dialogRef = this.dialog.open<EditEpisodeSendComponent, any, { updated: boolean, response: EpisodeUpdateResponse }>(EditEpisodeSendComponent, { disableClose: true, autoFocus: true });
    dialogRef.componentInstance.submit(podcastId, episodeId, changes);
    dialogRef.afterClosed().subscribe(async result => {
      if (result && result.updated) {
        if (socialRetractFailed(result.response)) {
          console.error("Failure to remove tweet/bluesky-post", result.response);
        }
        this.dialogRef.close({ updated: true, response: result.response, podcastId: podcastId });
      }
    });
  }

  onGuestsSelectionChange() {
    this.regroupGuests(this.form()?.controls.guests.value);
  }

  onGuestsDropdownOpenChange(opened: boolean) {
    if (!opened) {
      this.guestsFilterTerm.set('');
      this.regroupGuests(this.form()?.controls.guests.value);
    }
  }

  onGuestsDropdownKeydown(event: KeyboardEvent) {
    if (!this.enableDesktopSubjectTypingFilter) {
      return;
    }
    if (event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }

    if (event.key === 'Backspace') {
      const guestsFilterTerm = this.guestsFilterTerm();
      if (guestsFilterTerm.length > 0) {
        this.guestsFilterTerm.set(guestsFilterTerm.substring(0, guestsFilterTerm.length - 1));
        this.regroupGuests(this.form()?.controls.guests.value);
      }
      event.preventDefault();
      return;
    }

    if (event.key === 'Escape') {
      this.guestsFilterTerm.set('');
      this.regroupGuests(this.form()?.controls.guests.value);
      event.preventDefault();
      return;
    }

    if (event.key.length === 1) {
      this.guestsFilterTerm.set(this.guestsFilterTerm() + event.key);
      this.regroupGuests(this.form()?.controls.guests.value);
      event.preventDefault();
    }
  }

  regroupGuests(selected: string[] | null | undefined) {
    const { selectedGuests, otherPeople } = regroupGuestsPure(
      this.allPeople, peopleFromDto(this.originalEpisode?.guestPeople), selected, this.guestsFilterTerm()
    );
    this.selectedGuests.set(selectedGuests);
    this.otherPeople.set(otherPeople);
  }

  addSuggestedGuest(person: Person) {
    if (!person?.name) {
      return;
    }
    this.commitGuestSelection(person.name, person);
    this.guestSuggestions.set(withoutGuestSuggestion(this.guestSuggestions(), person.name));
  }

  openAddPerson() {
    const dialogRef = this.dialog.open(EditPersonDialogComponent, {
      data: { create: true, personName: this.guestsFilterTerm() || undefined },
      disableClose: true,
      autoFocus: true,
      width: '90%'
    });
    dialogRef.afterClosed().subscribe(async result => {
      if (result?.updated && result.personName) {
        await this.refreshPeopleAndSelect(result.personName, result.person);
      }
    });
  }

  openEditPerson(person: Person) {
    const dialogRef = this.dialog.open(EditPersonDialogComponent, {
      data: { create: false, personName: person.name },
      disableClose: true,
      autoFocus: true,
      width: '90%'
    });
    dialogRef.afterClosed().subscribe(async result => {
      if (result?.updated) {
        await this.refreshPeopleAndSelect(person.name);
      }
    });
  }

  private async refreshPeopleAndSelect(personName: string, created?: Person) {
    let fetched: Person[] | undefined;
    try {
      const token = await firstValueFrom(this.auth.authService.getAccessTokenSilently({
        authorizationParams: {
          audience: `https://api.cultpodcasts.com/`,
          scope: 'curate'
        }
      }));
      let headers: HttpHeaders = new HttpHeaders();
      headers = headers.set("Authorization", "Bearer " + token);
      const peopleEndpoint = new URL("/people", environment.api).toString();
      fetched = await firstValueFrom(
        this.http.get<Person[]>(peopleEndpoint, { headers: headers }).pipe(
          catchError(err => err?.status === 404 ? of([] as Person[]) : throwError(() => err))
        )
      );
    } catch {
      fetched = undefined;
    }

    this.applyGuestSelectionState(personName, created, fetched);
  }

  private commitGuestSelection(personName: string, person?: Person) {
    this.applyGuestSelectionState(personName, person);
  }

  private applyGuestSelectionState(personName: string, person?: Person, fetched?: Person[]) {
    const result = applyGuestSelection({
      allPeople: this.allPeople,
      fetched,
      currentGuests: this.form()?.controls.guests.value,
      personName,
      person,
      episodeGuestPeople: peopleFromDto(this.originalEpisode?.guestPeople),
      filterTerm: ''
    });
    this.allPeople = result.allPeople;
    this.guestsFilterTerm.set('');
    this.selectedGuests.set(result.selectedGuests);
    this.otherPeople.set(result.otherPeople);
    this.cdr.detectChanges();
    this.form()?.controls.guests.setValue(result.guests);
  }

  onSubjectsDropdownOpenChange(opened: boolean) {
    if (!opened) {
      this.subjectsFilterTerm.set('');
      this.regroupSubjects(this.form()?.controls.subjects.value);
    }
  }

  onSubjectsDropdownKeydown(event: KeyboardEvent) {
    if (!this.enableDesktopSubjectTypingFilter) {
      return;
    }
    if (event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }

    if (event.key === 'Backspace') {
      const subjectsFilterTerm = this.subjectsFilterTerm();
      if (subjectsFilterTerm.length > 0) {
        this.subjectsFilterTerm.set(subjectsFilterTerm.substring(0, subjectsFilterTerm.length - 1));
        this.regroupSubjects(this.form()?.controls.subjects.value);
      }
      event.preventDefault();
      return;
    }

    if (event.key === 'Escape') {
      this.subjectsFilterTerm.set('');
      this.regroupSubjects(this.form()?.controls.subjects.value);
      event.preventDefault();
      return;
    }

    if (event.key.length === 1) {
      this.subjectsFilterTerm.set(this.subjectsFilterTerm() + event.key);
      this.regroupSubjects(this.form()?.controls.subjects.value);
      event.preventDefault();
    }
  }

  onSubjectsSelectionChange() {
    this.regroupSubjects(this.form()?.controls.subjects.value);
  }

  regroupSubjects(selected: string[] | null | undefined) {
    const { selectedSubjects, hoistedSubjects, otherSubjects } = regroupSubjectsPure(
      selected, this.allSubjects, this.podcastDefaultSubject, this.hoistedSubjectNames, this.subjectsFilterTerm()
    );
    this.selectedSubjects.set(selectedSubjects);
    this.hoistedSubjects.set(hoistedSubjects);
    this.otherSubjects.set(otherSubjects);
  }

  async getPodcast(headers: HttpHeaders, podcastIdentifier: string): Promise<Podcast | null> {
    if (!podcastIdentifier) {
      return null;
    }
    try {
      const podcastEndpoint = new URL(
        podcastGetPath(podcastIdentifier, this.episodeId),
        environment.api
      ).toString();
      const podcast = await firstValueFrom(this.http.get<Podcast>(podcastEndpoint, { headers: headers }));
      return podcast;
    } catch {
      return null;
    }
  }
}
