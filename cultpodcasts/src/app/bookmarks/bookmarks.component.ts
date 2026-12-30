import { ChangeDetectionStrategy, Component } from '@angular/core';
import { BookmarksApiComponent } from "../bookmarks-api/bookmarks-api.component";
import { LoadErrorComponent } from '../load-recovery/load-error.component';

@Component({
  selector: 'app-bookmarks',
  imports: [LoadErrorComponent, BookmarksApiComponent],
  templateUrl: './bookmarks.component.html',
  styleUrl: './bookmarks.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class BookmarksComponent {

}
