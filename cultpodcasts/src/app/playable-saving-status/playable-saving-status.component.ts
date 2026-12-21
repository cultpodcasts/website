import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

/**
 * The saving cue of a curator edit dialog (#802): an always-present polite status region that holds a small
 * spinner and "Saving…" while `saving` is true, and nothing otherwise. The region stays in the DOM so a screen
 * reader announces the text when it appears. Sits next to Close / Submit in `mat-dialog-actions`.
 */
@Component({
  selector: 'app-playable-saving-status',
  imports: [MatProgressSpinnerModule],
  template: `<span class="playable-saving-status" role="status">@if (saving()) {<mat-spinner diameter="20" mode="indeterminate" aria-hidden="true"></mat-spinner><span>Saving…</span>}</span>`,
  styleUrl: './playable-saving-status.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PlayableSavingStatusComponent {
  readonly saving = input.required<boolean>();
}
