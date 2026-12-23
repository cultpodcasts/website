import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatSnackBar } from '@angular/material/snack-bar';
import type { DiscoveryIdentityHoldDto } from '@cultpodcasts/contracts';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { PodcastCandidatePickerComponent } from '../podcast-candidate-picker/podcast-candidate-picker.component';
import { IdentityHoldPlaylistScopeComponent } from './identity-hold-playlist-scope.component';
import {
  IdentityHoldCommand,
  canResolveIdentityHold,
  holdCandidates,
  identityHoldCommandFailure,
  preselectedPodcastId
} from './discovery-identity-hold.util';
import { DiscoveryIdentityHoldsService } from './discovery-identity-holds.service';

/**
 * Discovery identity holds (#780, RPP #1703): a shared-channel YouTube video no podcast could claim waits here for the
 * curator's choice. Resolve and Dismiss are commands (empty 202); the cards are rebound from a fresh GET of the holds
 * and the parent reloads the Discovery list, never from the command response.
 */
@Component({
  selector: 'app-discovery-identity-holds',
  imports: [
    DatePipe,
    MatButtonModule,
    MatCardModule,
    PodcastCandidatePickerComponent,
    IdentityHoldPlaylistScopeComponent
  ],
  templateUrl: './discovery-identity-holds.component.html',
  styleUrl: './discovery-identity-holds.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DiscoveryIdentityHoldsComponent implements OnInit {
  private readonly service = inject(DiscoveryIdentityHoldsService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);
  private readonly roles = toSignal(inject(AuthServiceWrapper).roles, { initialValue: [] as string[] });

  /** A command settled (202) and the holds were fetched again: the parent reloads the Discovery list. */
  readonly changed = output<void>();

  protected readonly holds = signal<DiscoveryIdentityHoldDto[]>([]);
  protected readonly loadError = signal(false);
  /** Chosen podcast per hold id. Seeded from the server's preselection, kept across reloads. */
  protected readonly chosen = signal<Record<string, string>>({});
  protected readonly busyHoldId = signal<string | null>(null);
  protected readonly errors = signal<Record<string, string>>({});

  protected readonly canResolve = () => canResolveIdentityHold(this.roles());
  protected readonly canSetPlaylistScope = () => canResolveIdentityHold(this.roles());
  protected readonly candidatesOf = holdCandidates;

  ngOnInit(): void {
    this.reload();
  }

  /** GET the holds and bind that body. */
  reload(): void {
    this.service.list().subscribe({
      next: (response) => {
        this.loadError.set(false);
        this.holds.set(response.holds);
        const chosen = { ...this.chosen() };
        const open = new Set(response.holds.map((h) => h.id));
        for (const id of Object.keys(chosen)) {
          if (!open.has(id)) {
            delete chosen[id];
          }
        }
        for (const hold of response.holds) {
          const pre = preselectedPodcastId(hold);
          if (!(hold.id in chosen) && pre) {
            chosen[hold.id] = pre;
          }
        }
        this.chosen.set(chosen);
      },
      error: () => this.loadError.set(true)
    });
  }

  protected choose(hold: DiscoveryIdentityHoldDto, podcastId: string): void {
    this.chosen.update((c) => ({ ...c, [hold.id]: podcastId }));
    this.setError(hold.id, null);
  }

  protected chosenName(hold: DiscoveryIdentityHoldDto): string {
    const id = this.chosen()[hold.id];
    return hold.candidates.find((c) => c.podcastId === id)?.name ?? '';
  }

  protected resolve(hold: DiscoveryIdentityHoldDto): void {
    const podcastId = this.chosen()[hold.id];
    if (!podcastId || !this.canResolve() || this.busyHoldId()) {
      return;
    }
    this.busyHoldId.set(hold.id);
    this.setError(hold.id, null);
    this.service.resolve(hold.id, podcastId).subscribe({
      next: () => this.settled('Hold resolved: the episode was added.'),
      error: (e) => this.failed('resolve', hold.id, e)
    });
  }

  protected dismiss(hold: DiscoveryIdentityHoldDto): void {
    if (this.busyHoldId()) {
      return;
    }
    this.busyHoldId.set(hold.id);
    this.setError(hold.id, null);
    this.service.dismiss(hold.id).subscribe({
      next: () => this.settled('Hold dismissed.'),
      error: (e) => this.failed('dismiss', hold.id, e)
    });
  }

  private settled(message: string): void {
    this.busyHoldId.set(null);
    this.snackBar.open(message, 'Ok', { duration: 5000 });
    this.reload();
    this.changed.emit();
  }

  private failed(command: IdentityHoldCommand, holdId: string, error: unknown): void {
    this.busyHoldId.set(null);
    const failure = identityHoldCommandFailure(command, error);
    this.setError(holdId, failure.message);
    if (failure.reloadHolds) {
      this.reload();
    }
  }

  private setError(holdId: string, message: string | null): void {
    this.errors.update((errors) => {
      const next = { ...errors };
      if (message) {
        next[holdId] = message;
      } else {
        delete next[holdId];
      }
      return next;
    });
  }
}
