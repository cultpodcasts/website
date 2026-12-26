import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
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
  eliminationTermMatchesText,
  normaliseEliminationTerm
} from './elimination-terms.util';

/**
 * Admin page (`/elimination-terms`, website #811, RPP #1975): the words that make the indexer drop a candidate
 * episode. Admin only (route guard and the Worker/Azure `admin` permission). Add and Remove answer an empty 202, then
 * the page GETs the list and binds that body (CQRS); it never binds a command response. A blocked action shows its
 * reason beside the button instead of a silently disabled control. A retroactive add (#845) counts the matches first,
 * saves nothing if the count fails, and confirms with the counts.
 */
@Component({
  selector: 'app-elimination-terms',
  imports: [MatButtonModule, MatCheckboxModule, MatFormFieldModule, MatIconModule, MatInputModule, MatProgressBarModule],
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
  protected readonly retroactive = signal(false);
  private readonly isCounting = signal(false);
  /**
   * Terms saved by a retroactive add whose removal job was not queued (503), as sent: sending one again queues it.
   * Each stays offered until its own retry succeeds or the term is removed.
   */
  protected readonly unswept = signal<string[]>([]);
  protected readonly normalise = normaliseEliminationTerm;
  protected readonly maxLength = ELIMINATION_TERM_MAX_LENGTH;
  protected readonly limit = ELIMINATION_TERMS_LIMIT;

  private readonly _tabBusy = (bindTabBusy(this.isWorking), true);

  protected readonly preview = computed(() => normaliseEliminationTerm(this.input()));
  /** The reason Add cannot run now (validation, or a command already in flight), else null. */
  protected readonly addBlocked = computed(() =>
    this.isLoading() ? 'Loading the list…'
      : this.loadError() ? 'The list did not load: use Try again first.'
        : this.isCounting() ? 'Counting what it would remove…'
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
    const retroactive = this.retroactive();
    let question = `Add “${stored}”? Any episode whose title or description contains it, including inside longer words, is affected.`;
    if (retroactive) {
      const matches = await this.countMatches(raw);
      if (!matches) {
        return;
      }
      question = `${question} ${eliminationTermMatchesText(matches)}`;
    }
    const confirmed = await this.confirm('Add elimination term', question);
    // Checked again: the list or a command can have changed while the question was open.
    if (!confirmed || this.addBlocked()) {
      return;
    }
    await this.save(raw, retroactive);
  }

  /** Sends a saved term again so that its removal job is queued. */
  async retrySweep(raw: string): Promise<void> {
    if (!this.isWorking()) {
      await this.save(raw, true);
    }
  }

  /** The counts a retroactive add would remove, or null when they cannot be had: then nothing is saved. */
  private async countMatches(raw: string) {
    this.isWorking.set(true);
    this.isCounting.set(true);
    try {
      return await firstValueFrom(this.service.matches(raw));
    } catch (error) {
      console.error(error);
      this.snackBar.open('The matches could not be counted, so nothing was saved.', 'Ok', { duration: 8000 });
      return null;
    } finally {
      this.isCounting.set(false);
      this.isWorking.set(false);
    }
  }

  private async save(raw: string, retroactive: boolean): Promise<void> {
    const stored = normaliseEliminationTerm(raw);
    this.isWorking.set(true);
    try {
      try {
        await firstValueFrom(this.service.add(raw, retroactive));
      } catch (error) {
        console.error(error);
        if (retroactive && this.statusOf(error) === 503) {
          this.forgetUnswept(stored);
          this.unswept.update(terms => [...terms, raw]);
          this.clearForm(raw);
        } else {
          this.snackBar.open(eliminationTermErrorMessage(this.statusOf(error), 'add'), 'Ok', { duration: 8000 });
        }
        await this.reloadQuietly();
        return;
      }
      this.forgetUnswept(stored);
      this.clearForm(raw);
      this.snackBar.open(
        retroactive ? `Added “${stored}”. Stored matches are being removed in the background.` : `Added “${stored}”.`,
        'Ok', { duration: 5000 });
      await this.reloadQuietly();
    } finally {
      this.isWorking.set(false);
    }
  }

  /** Clears the add form, unless it now holds something else (a retry leaves what is being typed). */
  private clearForm(sent: string): void {
    if (this.input().trim() === sent) {
      this.input.set('');
      this.retroactive.set(false);
    }
  }

  private forgetUnswept(term: string): void {
    this.unswept.update(terms => terms.filter(t => normaliseEliminationTerm(t) !== term));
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
      this.forgetUnswept(term);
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
