import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { SEARCH_BUSY_MESSAGE } from '../search-busy';

/** #904: what a page shows when search is still busy after its automatic retry. */
@Component({
  selector: 'app-search-busy-notice',
  imports: [MatButtonModule],
  template: `
    <h2>{{ message }}</h2>
    <button mat-flat-button color="primary" type="button" (click)="tryAgain.emit()">Try again</button>
  `,
  styles: `
:host
  display: block
  text-align: center
`,
  host: { role: 'status' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SearchBusyNoticeComponent {
  readonly tryAgain = output<void>();
  protected readonly message = SEARCH_BUSY_MESSAGE;
}
