import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, Signal, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { SignedOutPreviewState, SignedOutPreviews } from './signed-out-previews.service';
import { promoteLines } from './signed-out-promote-lines';

/** What one signed-out link is, and what promoting it would do (website #880). */
@Component({
  selector: 'app-signed-out-preview',
  imports: [MatButtonModule],
  templateUrl: './signed-out-preview.component.html',
  styleUrl: './signed-out-preview.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SignedOutPreviewComponent implements OnInit {
  readonly id = input.required<number>();
  readonly url = input.required<string>();

  private readonly previews = inject(SignedOutPreviews);
  private readonly entry = signal<Signal<SignedOutPreviewState> | null>(null);
  protected readonly state = computed(() => this.entry()?.() ?? { state: 'loading' as const });
  protected readonly preview = computed(() => {
    const state = this.state();
    return state.state === 'done' ? state.preview : null;
  });
  protected readonly lines = computed(() => {
    const preview = this.preview();
    return preview ? promoteLines(preview) : [];
  });

  ngOnInit(): void {
    this.entry.set(this.previews.get(this.id(), this.url()));
  }

  protected retry(): void {
    this.previews.retry(this.id(), this.url());
  }
}
