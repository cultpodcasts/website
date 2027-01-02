import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  computed,
  effect,
  inject,
  input,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DiscoveryResult, DiscoverySubjectSuggestion } from "../discovery-result.interface";
import { Observable } from 'rxjs';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { HideDirective } from '../hide.directive';
import { DatePipe } from '@angular/common';
import { MatCardModule } from '@angular/material/card';
import { EpisodeImageComponent } from "../episode-image/episode-image.component";
import { SubjectsComponent } from "../subjects/subjects.component";
import { ApplePodcastsSvgComponent } from "../apple-podcasts-svg/apple-podcasts-svg.component";
import { Router, RouterLink } from '@angular/router';
import { ClampableTextComponent } from '../clampable-text/clampable-text.component';
import { MatDialog } from '@angular/material/dialog';
import { ConfirmComponent } from '../confirm/confirm.component';
import { MatSnackBar } from '@angular/material/snack-bar';
import { EditPodcastDialogComponent } from '../edit-podcast-dialog/edit-podcast-dialog.component';
import { EditPodcastDialogResponse, podcastPostUpdateFlags } from '../edit-podcast-dialog-response.interface';
import { applyTransferredPodcastKindClose } from '../catalogue-links';
import { subjectMatchReasons } from '../subject-match-reasons';
import { runtimeLabel } from '../runtime-label.util';
import { markdownToHtml } from '../markdown-lite';

export interface DiscoveryScoreDisplay {
  label: string;
  tier: 'likely' | 'review' | 'unlikely' | 'unscored';
  percent: string | null;
}

@Component({
  selector: 'discovery-item',
  templateUrl: './discovery-item.component.html',
  styleUrls: ['./discovery-item.component.sass'],
  imports: [
    RouterLink,
    MatCardModule,
    HideDirective,
    MatButtonModule,
    MatIconModule,
    MatTooltipModule,
    DatePipe,
    EpisodeImageComponent,
    SubjectsComponent,
    ApplePodcastsSvgComponent,
    ClampableTextComponent
  ],
  changeDetection: ChangeDetectionStrategy.OnPush
})

export class DiscoveryItemComponent implements OnInit {
  result = input.required<DiscoveryResult>();
  selectedIds = input<string[]>([]);
  @Output() changeState = new EventEmitter<{ id: string, selected: boolean }>();
  /** Show the remove control on each advisory subject suggestion (supervisor on a reviewable submission). */
  suggestionsRemovable = input(false);
  /** Suggestion ids whose removal is in flight. */
  removingSuggestionIds = input<string[]>([]);
  @Output() removeSuggestion = new EventEmitter<string>();
  @Output() removePodcast = new EventEmitter<DiscoveryResult>();
  /** The podcast was removed: the card stays in its place, faded, and takes no input. */
  readonly removed = input(false);
  /** Removal is waiting for an answer, so it cannot be asked for again. */
  readonly removing = input(false);
  @Input() selectedEvent: Observable<boolean> | undefined;
  @Input() resultFilterEvent: Observable<string> | undefined;
  @Input() erroredEvent: Observable<string[]> | undefined;

  protected readonly selected = signal(false);
  protected readonly submitted = signal(false);
  protected readonly resultsFilter = signal("");
  protected readonly errored = signal(false);
  protected readonly subjectReasons = computed(() =>
    subjectMatchReasons(this.result().subjectMatches)
  );
  protected readonly expandedSuggestionIds = signal<string[]>([]);
  protected readonly scoreDisplay = computed(() =>
    this.buildScoreDisplay(this.result().acceptProbability)
  );

  private readonly destroyRef = inject(DestroyRef);

  constructor(
    private dialog: MatDialog,
    private snackBar: MatSnackBar,
    private router: Router
  ) {
    effect(() => {
      this.selected.set(this.selectedIds().includes(this.result().id));
    });
  }

  /** Tap / Enter on a suggestion chip toggles its reason inline (touch has no hover). */
  toggleSuggestion(id: string, $event: Event) {
    $event.stopPropagation();
    this.expandedSuggestionIds.update(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]);
  }

  suggestionTooltip(s: DiscoverySubjectSuggestion): string {
    return s.matchedTerms.length ? `${s.reason} Matched: ${s.matchedTerms.join(', ')}` : s.reason;
  }

  onRemoveSuggestion(id: string, $event: Event) {
    $event.stopPropagation();
    this.removeSuggestion.emit(id);
  }

  duration(): { known: boolean, text: string } {
    const result = this.result();
    const text = runtimeLabel(result.duration);
    if (text) {
      return { known: true, text };
    }
    return { known: false, text: "Unknown" };
  }

  matchingPodcastNames(): string {
    return this.result().matchingPodcasts?.map((podcast) => `${podcast.name} (Visible=${podcast.visible}, Episodes=${podcast.visibleEpisodes})`).join(", ") ?? "";
  }

  ngOnInit() {
    if (this.selectedEvent) {
      this.selectedEvent
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(x => this.submitted.set(x));
    }
    if (this.resultFilterEvent) {
      this.resultFilterEvent
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(x => this.resultsFilter.set(x));
    }
    if (this.erroredEvent) {
      this.erroredEvent
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(x => this.errored.set(x.indexOf(this.result().id) >= 0));
    }
  }

  protected readonly episodeDescriptionHtml = computed(() => markdownToHtml(this.result().episodeDescription));
  protected readonly showDescriptionHtml = computed(() => markdownToHtml(this.result().showDescription));

  handleResult($event: Event, result: DiscoveryResult) {
    if (this.submitted() || this.removed())
      return;
    let element: Element = $event.target as Element;
    // Following a link in a description is not a pick.
    if (element.closest('a')) {
      return;
    }
    var isButton = false;
    isButton = element.nodeName.toLowerCase() === 'button' || element.getAttribute("mat-icon-button") != null;
    while (!isButton && element.nodeName.toLowerCase() != "mat-card") {
      element = element.parentElement!;
      isButton = isButton
        || element.nodeName.toLowerCase() === 'button'
        || element.getAttribute("mat-icon-button") != null;
    }
    let nextSelected = false;
    if (!isButton && !this.selected()) {
      nextSelected = true;
    }
    this.selected.set(nextSelected);
    this.changeState.emit({ id: this.result().id, selected: nextSelected });
  }

  allowLink($event: Event) {
    $event.stopPropagation();
  }

  confirmRemove($event: Event): void {
    $event.stopPropagation();
    if (this.submitted() || this.removed() || this.removing()) {
      return;
    }
    const name = this.result().showName?.trim() || 'this podcast';
    const dialogRef = this.dialog.open(ConfirmComponent, {
      data: {
        title: 'Remove podcast',
        question: `Remove "${name}"? It will be hidden from this queue, rejected if you save, and skipped by future discovery runs.`
      },
      disableClose: true,
      autoFocus: true
    });
    dialogRef.afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(closed => {
        if (closed?.result === true) {
          this.removePodcast.emit(this.result());
        }
      });
  }

  editPodcast($event: Event) {
    $event.stopPropagation();
    const podcastName = this.result().matchingPodcasts?.[0]?.name;
    if (!podcastName) {
      return;
    }

    const dialogRef = this.dialog.open(EditPodcastDialogComponent, {
      data: { podcastName, episodeId: undefined },
      disableClose: true,
      autoFocus: true,
      width: '90%'
    });
    dialogRef.afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result: EditPodcastDialogResponse | undefined) => {
        if (applyTransferredPodcastKindClose(result, podcastName, this.snackBar, this.router)) {
          return;
        }
        if (result?.updated) {
          let message = 'Podcast updated';
          if (podcastPostUpdateFlags(result.response).failureIndexingEpisodes) {
            message += '. Some episodes failed to index';
          }
          this.snackBar.open(message, 'Ok', { duration: 10000 });
        } else if (result?.noChange) {
          this.snackBar.open('No change', 'Ok', { duration: 3000 });
        }
      });
  }

  private buildScoreDisplay(acceptProbability: number | null | undefined): DiscoveryScoreDisplay {
    if (acceptProbability == null) {
      return { label: 'Unscored', tier: 'unscored', percent: null };
    }
    const percent = `${Math.round(acceptProbability * 100)}%`;
    if (acceptProbability >= 0.5) {
      return { label: 'Likely match', tier: 'likely', percent };
    }
    if (acceptProbability < 0.05) {
      return { label: 'Unlikely', tier: 'unlikely', percent };
    }
    return { label: 'Review', tier: 'review', percent };
  }
}
