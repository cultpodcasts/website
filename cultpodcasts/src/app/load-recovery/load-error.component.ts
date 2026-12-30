import { ChangeDetectionStrategy, Component, OnInit, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { ChunkLoadRecoveryService } from './chunk-load-recovery.service';

/** The `@error` block of a `@defer`: reloads once by itself, otherwise says what happened and offers Reload. */
@Component({
  selector: 'app-load-error',
  imports: [MatButtonModule, MatIconModule],
  template: `
    @if (!reloading()) {
      @if (compact()) {
      <button matIconButton type="button" [attr.aria-label]="message() + ' Reload'" [title]="message() + ' Reload'"
        (click)="reload()">
        <mat-icon>refresh</mat-icon>
      </button>
      } @else {
      <section class="browse-empty" role="alert">
        <h2>{{ message() }}</h2>
        <p>Reload the page to try again.</p>
        <button matButton="filled" type="button" (click)="reload()">Reload</button>
      </section>
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LoadErrorComponent implements OnInit {
  readonly message = input.required<string>();
  /** For a small control inside a page: an icon button instead of a section. */
  readonly compact = input(false);

  private readonly recovery = inject(ChunkLoadRecoveryService);
  protected readonly reloading = signal(false);

  ngOnInit(): void {
    this.reloading.set(this.recovery.tryAutoReload(undefined, undefined, () => this.reloading.set(false)));
  }

  protected reload(): void {
    void this.recovery.reload();
  }
}
