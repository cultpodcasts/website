import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { catchError, of } from 'rxjs';
import { environment } from '../../environments/environment';
import { TvShowLinks, tvShowWatchLinks } from '../tv-show-watch-links';

/**
 * The TV show page's "Watch on ..." buttons (RPP #1895), for everyone. Nothing is rendered when the show has no
 * watch link or the file cannot be read (including an API that does not serve `/tvshow-links` yet).
 */
@Component({
  selector: 'app-tv-show-watch-links',
  imports: [MatButtonModule, MatIconModule],
  templateUrl: './tv-show-watch-links.component.html',
  styleUrl: './tv-show-watch-links.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TvShowWatchLinksComponent {
  /** The show's name (the `/tv/{name}` slug). */
  readonly showName = input.required<string>();

  private readonly file = toSignal<TvShowLinks | null>(
    inject(HttpClient)
      .get<TvShowLinks>(new URL('/tvshow-links', environment.api).toString())
      .pipe(catchError(() => of(null))));
  protected readonly links = computed(() => tvShowWatchLinks(this.file(), this.showName()));
}
