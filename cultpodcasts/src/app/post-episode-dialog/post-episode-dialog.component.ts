import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, Inject, ChangeDetectionStrategy, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { PostForm } from '../post-form.interface';
import { firstValueFrom } from 'rxjs';
import { environment } from './../../environments/environment';
import { PostEpisodeModel } from '../post-episode-model.interface';
import { ApiEpisode } from '../api-episode.interface';
import { EpisodePublishResponse } from '../episode-publish-response.interface';
import { TextFieldModule } from '@angular/cdk/text-field';
import { MatInputModule } from '@angular/material/input';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { FeatureSwitch } from '../feature-switch.enum';
import { FeatureSwitchService } from '../feature-switch-service';
import { playableCuratorActionLabel } from '../content-kind-label';
import { playablePublishPath } from '../playable-publish-path';
import { PostEpisodeDialogData } from '../post-episode-dialog-data.interface';
import { bindTabBusy } from '../bind-tab-busy';

@Component({
  selector: 'app-post-episode-dialog',
  imports: [
    MatDialogModule,
    MatProgressSpinnerModule,
    MatButtonModule,
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    TextFieldModule,
    MatCheckboxModule
  ],
  templateUrl: './post-episode-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './post-episode-dialog.component.sass'
})
export class PostEpisodeDialogComponent {
  protected FeatureSwitch = FeatureSwitch;
  readonly isInError = signal<boolean>(false);
  readonly isSending = signal<boolean>(true);
  readonly dialogTitle = signal(playableCuratorActionLabel(undefined, 'Post'));
  form: FormGroup<PostForm> | undefined;
  episodeId: string;
  contentKind: string | null | undefined;
  hasPosted: boolean = false;
  hasTweeted: boolean = false;
  hasBlueskyPosted: boolean = false;

  constructor(private auth: AuthServiceWrapper,
    private http: HttpClient,
    protected featureSwitchService: FeatureSwitchService,
    private dialogRef: MatDialogRef<PostEpisodeDialogComponent, any>,
    @Inject(MAT_DIALOG_DATA) public data: PostEpisodeDialogData) {
    bindTabBusy(this.isSending);
    this.episodeId = data.episodeId;
    this.contentKind = data.contentKind;
    this.dialogTitle.set(playableCuratorActionLabel(data.contentKind, 'Post'));
    this.form = new FormGroup<PostForm>({
      tweet: new FormControl(false, { nonNullable: true }),
      post: new FormControl(false, { nonNullable: true }),
      blueskyPost: new FormControl(false, { nonNullable: true })
    });
  }

  ngOnInit() {
    var token = firstValueFrom(this.auth.authService.getAccessTokenSilently({
      authorizationParams: {
        audience: `https://api.cultpodcasts.com/`,
        scope: 'curate'
      }
    }));
    token.then(_token => {
      let headers: HttpHeaders = new HttpHeaders();
      headers = headers.set("Authorization", "Bearer " + _token);
      // Guid-only GET resolves podcast episodes and catalogue Film / News / TV (same as outgoing).
      const episodeEndpoint = new URL(`/episode/${this.episodeId}`, environment.api).toString();
      this.http.get<ApiEpisode>(episodeEndpoint, { headers: headers })
        .subscribe({
          next: resp => {
            this.isSending.set(false);
            this.contentKind = resp.contentKind;
            this.dialogTitle.set(playableCuratorActionLabel(resp.contentKind, 'Post'));
            this.hasPosted = resp.posted;
            this.hasTweeted = resp.tweeted;
            this.hasBlueskyPosted = resp.bluesky == true;
            if (this.featureSwitchService.IsEnabled(FeatureSwitch.redditPost)) {
              if (this.hasPosted) {
                this.form?.controls.post.disable();
              } else {
                if (!resp.ignored && !resp.removed &&
                  ((!resp.youTubePodcast || resp.urls?.youtube) &&
                    (!resp.applePodcast || resp.urls?.apple) &&
                    (!resp.spotifyPodcast || resp.urls?.spotify)
                  )) {
                  this.form?.controls.post.setValue(true);
                }
              }
            }
            const readyForSocial: boolean = !resp.ignored && !resp.removed &&
              ((resp.primaryPostService == "Spotify" && resp.spotifyPodcast == true && resp.urls?.spotify != null) ||
                (resp.primaryPostService == "YouTube" && resp.youTubePodcast == true && resp.urls?.youtube != null) ||
                (resp.primaryPostService == null && (
                  (resp.youTubePodcast == true && resp.urls?.youtube != null) ||
                  (!(resp.youTubePodcast == true) && (resp.spotifyPodcast == true) && resp.urls?.spotify != null) ||
                  (!(resp.youTubePodcast == true) && !(resp.spotifyPodcast == true) && (resp.applePodcast == true) && resp.urls?.apple != null)
                )));
            if (this.hasTweeted) {
              this.form?.controls.tweet.disable();
            }
            if (this.hasBlueskyPosted) {
              this.form?.controls.blueskyPost.disable();
            } else {
              if (readyForSocial) {
                this.form?.controls.blueskyPost.setValue(true);
              }
            }
            const redditPostComplete = !this.featureSwitchService.IsEnabled(FeatureSwitch.redditPost) || this.hasPosted;
            if (this.hasTweeted && redditPostComplete && this.hasBlueskyPosted) {
              this.dialogRef.close({ noChange: true, contentKind: this.contentKind });
            }
          },
          error: e => {
            this.isSending.set(false);
            this.isInError.set(true);
          }
        })
    }).catch(x => {
      this.isSending.set(false);
      this.isInError.set(true);
    });
  }

  close() {
    this.dialogRef.close({ closed: true });
  }

  onSubmit() {
    const model: PostEpisodeModel = {};
    let change: boolean = false;
    if (!this.hasTweeted && this.form?.controls.tweet.value) {
      change = true;
      model.tweet = true;
    }
    if (this.featureSwitchService.IsEnabled(FeatureSwitch.redditPost) &&
      !this.hasPosted && this.form?.controls.post.value) {
      change = true;
      model.post = true;
    }
    if (!this.hasBlueskyPosted && this.form?.controls.blueskyPost.value) {
      change = true;
      model.blueskyPost = true;
    }
    if (change) {
      this.isSending.set(true);
      var token = firstValueFrom(this.auth.authService.getAccessTokenSilently({
        authorizationParams: {
          audience: `https://api.cultpodcasts.com/`,
          scope: 'curate'
        }
      }));
      token.then(_token => {
        let headers: HttpHeaders = new HttpHeaders();
        headers = headers.set("Authorization", "Bearer " + _token);
        // Kind publish for Film / News / TV; podcast episodes stay on guid-only /episode/publish/:id.
        const episodeEndpoint = new URL(
          playablePublishPath(this.episodeId, this.contentKind),
          environment.api
        ).toString();
        this.http.post<EpisodePublishResponse>(episodeEndpoint, model, { headers: headers })
          .subscribe(
            {
              next: resp => {
                this.isSending.set(false);
                this.dialogRef.close({ response: resp, expectation: model, contentKind: this.contentKind })
              },
              error: e => {
                console.error(e);
                this.isSending.set(false);
                if (e.status == 400) {
                  const _resp = e.error as EpisodePublishResponse;
                  console.error(_resp);
                  this.dialogRef.close({ response: _resp, expectation: model, contentKind: this.contentKind })
                } else {
                  this.isInError.set(true);
                }
              }
            }
          )
      }).catch(x => {
        this.isSending.set(false);
        this.isInError.set(true);
      });
    } else {
      this.dialogRef.close({ noChange: true, contentKind: this.contentKind });
    }
  }
}
