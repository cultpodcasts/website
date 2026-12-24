import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { CurationSubmitService } from '../curation-submit.service';
import { Podcast } from '../podcast.interface';
import { youtubePlaylistEditError } from '../youtube-playlist-edit-error';
import { PlaylistScopePlan, playlistScopePatch, playlistScopePlan } from './discovery-identity-hold.util';

/**
 * "Set playlist scope for this podcast" (#780): the chosen podcast gets a YouTube playlist for the held video's
 * channel through the existing podcast PATCH (`youTubePlaylistId`, or the matching `additionalYouTubeChannels` row),
 * so later videos from the channel resolve through the playlist-membership rule. No new endpoint. It does not
 * resolve the hold: the curator still chooses Resolve.
 */
@Component({
  selector: 'app-identity-hold-playlist-scope',
  imports: [FormsModule, MatButtonModule, MatFormFieldModule, MatInputModule],
  templateUrl: './identity-hold-playlist-scope.component.html',
  styleUrl: './identity-hold-playlist-scope.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class IdentityHoldPlaylistScopeComponent {
  readonly podcastId = input.required<string>();
  readonly podcastName = input<string>('');
  readonly channelId = input.required<string>();

  private readonly curation = inject(CurationSubmitService);

  protected readonly open = signal(false);
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly podcast = signal<Podcast | null>(null);
  protected readonly plan = signal<PlaylistScopePlan | null>(null);
  protected readonly playlist = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly saved = signal(false);
  /** Bumped when the podcast or channel changes: an answer for an earlier offer is dropped. */
  private offer = 0;

  constructor() {
    // A different podcast (or channel) is a different offer: forget the previous podcast's state.
    effect(() => {
      this.podcastId();
      this.channelId();
      this.offer++;
      this.loading.set(false);
      this.saving.set(false);
      this.open.set(false);
      this.podcast.set(null);
      this.plan.set(null);
      this.playlist.set('');
      this.error.set(null);
      this.saved.set(false);
    });
  }

  protected toggle(): void {
    if (this.open()) {
      this.open.set(false);
      return;
    }
    this.open.set(true);
    this.saved.set(false);
    this.error.set(null);
    if (this.podcast()) {
      return;
    }
    this.loading.set(true);
    const offer = this.offer;
    this.curation.getPodcast(this.podcastId()).subscribe({
      next: (podcast) => {
        if (offer !== this.offer) {
          return;
        }
        const plan = playlistScopePlan(podcast, this.channelId());
        this.podcast.set(podcast);
        this.plan.set(plan);
        this.playlist.set(plan.kind === 'none' ? '' : plan.current);
        this.loading.set(false);
      },
      error: () => {
        if (offer !== this.offer) {
          return;
        }
        this.loading.set(false);
        this.error.set('The podcast could not be loaded. Try again.');
      }
    });
  }

  protected save(): void {
    const podcast = this.podcast();
    const plan = this.plan();
    if (!podcast || !plan || this.saving()) {
      return;
    }
    const patch = playlistScopePatch(podcast, plan, this.playlist());
    if (!patch) {
      this.error.set('Enter the YouTube playlist id (PL…) that holds this podcast’s videos on the channel.');
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    const offer = this.offer;
    this.curation.patchPodcast(this.podcastId(), patch).subscribe({
      next: () => {
        if (offer !== this.offer) {
          return;
        }
        // The PATCH answers an acknowledgement; the stored value is now what the curator typed.
        this.saving.set(false);
        this.saved.set(true);
        this.open.set(false);
        this.podcast.set(null);
      },
      error: (e) => {
        if (offer !== this.offer) {
          return;
        }
        this.saving.set(false);
        this.error.set(youtubePlaylistEditError(e)?.message ?? 'The playlist could not be saved. Try again.');
      }
    });
  }
}
