import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { bindTabBusy } from '../bind-tab-busy';
import { ConfirmComponent } from '../confirm/confirm.component';
import { EliminationTermsService } from './elimination-terms.service';
import {
  ELIMINATION_TERM_MAX_LENGTH,
  ELIMINATION_TERMS_LIMIT,
  eliminationTermAddBlocked,
  eliminationTermErrorMessage,
  normaliseEliminationTerm
} from './elimination-terms.util';

/**
 * Admin page (`/elimination-terms`, website #811, RPP #1975): the words that make the indexer drop a candidate
 * episode. Admin only (route guard and the Worker/Azure `admin` permission). Add and Remove answer an empty 202, then
 * the page GETs the list and binds that body (CQRS); it never binds a command response. A blocked action shows its
 * reason beside the button instead of a silently disabled control.
 */
@Component({
  selector: 'app-elimination-terms',
  imports: [MatButtonModule, MatFormFieldModule, MatIconModule, MatInputModule, MatProgressBarModule],
  templateUrl: './elimination-terms.component.html',
  styleUrl: './elimination-terms.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { ngSkipHydration: 'true' }
})
export class EliminationTermsComponent implements OnInit {
  private readonly service = inject(EliminationTermsService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly platformId = inject(PLATFORM_ID);

  protected readonly isLoading = signal(true);
  protected readonly isWorking = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly terms = signal<string[]>([]);
  protected readonly input = signal('');
  protected readonly maxLength = ELIMINATION_TERM_MAX_LENGTH;
  protected readonly limit = ELIMINATION_TERMS_LIMIT;

  private readonly _tabBusy = (bindTabBusy(this.isWorking), true);

  protected readonly preview = computed(() => normaliseEliminationTerm(this.input()));
  /** The reason Add cannot run now (validation, or a command already in flight), else null. */
  protected readonly addBlocked = computed(() =>
    this.isLoading() ? 'Loading the list…'
      : this.loadError() ? 'The list did not load: use Try again first.'
        : this.isWorking() ? 'Saving…'
          : eliminationTermAddBlocked(this.input(), this.terms()));
  protected readonly removeBlocked = computed(() =>
    this.isWorking() ? 'Saving…' : this.isLoading() ? 'Loading the list…' : null);

  ngOnInit(): void {
    if (isPlatformBrowser(this.platformId)) {
      void this.load();
    }
  }

  protected onInput(event: Event): void {
    this.input.set((event.target as HTMLInputElement).value);
  }

  /** GET the list and bind that body. */
  async load(): Promise<void> {
    this.isLoading.set(true);
    this.loadError.set(null);
    try {
      this.terms.set((await firstValueFrom(this.service.list())).terms ?? []);
    } catch (error) {
      console.error(error);
      this.loadError.set(eliminationTermErrorMessage(this.statusOf(error), 'load'));
    } finally {
      this.isLoading.set(false);
    }
  }

  async add(): Promise<void> {
    if (this.addBlocked()) {
      return;
    }
    const raw = this.input().trim();
    const stored = normaliseEliminationTerm(raw);
    const confirmed = await this.confirm('Add elimination term',
      `Add “${stored}”? Any episode whose title or description contains it, including inside longer words, is affected.`);
    // Checked again: the list or a command can have changed while the question was open.
    if (!confirmed || this.addBlocked()) {
      return;
    }
    this.isWorking.set(true);
    try {
      try {
        await firstValueFrom(this.service.add(raw));
      } catch (error) {
        console.error(error);
        this.snackBar.open(eliminationTermErrorMessage(this.statusOf(error), 'add'), 'Ok', { duration: 8000 });
        await this.reloadQuietly();
        return;
      }
      this.input.set('');
      this.snackBar.open(`Added “${stored}”.`, 'Ok', { duration: 5000 });
      await this.reloadQuietly();
    } finally {
      this.isWorking.set(false);
    }
  }

  async remove(term: string): Promise<void> {
    if (this.removeBlocked()) {
      return;
    }
    const confirmed = await this.confirm('Remove elimination term',
      `Remove “${term}”? Episodes whose title or description contains it will no longer be dropped when a podcast is indexed.`);
    if (!confirmed) {
      return;
    }
    this.isWorking.set(true);
    try {
      try {
        await firstValueFrom(this.service.remove(term));
      } catch (error) {
        console.error(error);
        this.snackBar.open(eliminationTermErrorMessage(this.statusOf(error), 'remove'), 'Ok', { duration: 8000 });
        await this.reloadQuietly();
        return;
      }
      this.snackBar.open(`Removed “${term}”.`, 'Ok', { duration: 5000 });
      await this.reloadQuietly();
    } finally {
      this.isWorking.set(false);
    }
  }

  private async confirm(title: string, question: string): Promise<boolean> {
    const ref = this.dialog.open(ConfirmComponent, { data: { title, question }, disableClose: true, autoFocus: true });
    return (await firstValueFrom(ref.afterClosed()))?.result === true;
  }

  /**
   * GET the list after a command (a 409 means it changed too). A failing GET is a load error, never a failed command.
   */
  private async reloadQuietly(): Promise<void> {
    try {
      this.terms.set((await firstValueFrom(this.service.list())).terms ?? []);
    } catch (error) {
      console.error(error);
      this.loadError.set(eliminationTermErrorMessage(this.statusOf(error), 'load'));
    }
  }

  private statusOf(error: unknown): number {
    return error instanceof HttpErrorResponse ? error.status : 0;
  }
}
