import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  ViewChild,
  computed,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, from } from 'rxjs';
import { debounceTime, distinctUntilChanged, filter, switchMap } from 'rxjs/operators';
import { SearchBoxMode } from '../search-box-mode.enum';
import { NavigationEnd, Router } from '@angular/router';
import { SiteService } from '../site.service';
import { SearchSuggestionsService } from '../search-suggestions.service';
import { Suggestion } from '../search-suggestions.interface';
import { GuidService } from '../guid.service';
import { MatButtonModule } from '@angular/material/button';
import { FormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatChipsModule } from '@angular/material/chips';
import { MatInputModule } from '@angular/material/input';
import { MatIconModule } from '@angular/material/icon';
import { TextFieldModule } from '@angular/cdk/text-field';
import { displayCatalogName } from '../display-catalog-name';
import { subjectColor } from '../subject-color';
import { suggestionCommands, suggestionIcon, suggestionKindLabel } from '../search-suggestion-route';

const SUGGESTION_DEBOUNCE_MS = 150;

@Component({
  selector: 'app-search-bar',
  imports: [
    MatButtonModule,
    FormsModule,
    MatFormFieldModule,
    MatChipsModule,
    MatInputModule,
    MatIconModule,
    TextFieldModule
  ],
  templateUrl: './search-bar.component.html',
  styleUrl: './search-bar.component.sass',
  // Chip @if is kept SSR/client-aligned via applyChipFromUrl (SiteService is not
  // transferred). Do not skip hydration — that leaves a dead search DOM with no
  // suggestion listeners on cold-load content pages.
  changeDetection: ChangeDetectionStrategy.OnPush
})

export class SearchBarComponent {
  protected readonly SearchBoxMode = SearchBoxMode;
  protected readonly suggestionIcon = suggestionIcon;
  protected readonly suggestionKindLabel = suggestionKindLabel;
  protected readonly searchChip = signal<string | null>(null);
  protected readonly searchBoxMode = signal(SearchBoxMode.Default);
  protected readonly suggestions = signal<Suggestion[]>([]);
  protected readonly suggestionsOpen = signal<boolean>(false);
  protected readonly activeSuggestionIndex = signal<number>(-1);

  /** Subject-mode chip uses the same deterministic colour as app-subject-chip. */
  protected readonly subjectChipColor = computed(() => {
    if (this.searchBoxMode() !== SearchBoxMode.Subject) {
      return null;
    }
    const chip = this.searchChip();
    return chip ? subjectColor(chip) : null;
  });

  protected readonly chipLabel = computed(() => {
    const chip = this.searchChip();
    return chip ? displayCatalogName(chip) : '';
  });

  @ViewChild('searchBox', { static: true })
  searchBox: ElementRef | undefined;

  private readonly queryInput$ = new Subject<string>();

  constructor(
    private router: Router,
    private siteService: SiteService,
    private suggestionsService: SearchSuggestionsService,
    private guidService: GuidService) {
    // Derive the chip from the URL before the first template pass so SSR and
    // client hydration agree. SiteService is not transferred across hydration,
    // so waiting for podcast-api/subject-api to call setPodcast/setSubject
    // leaves a structural @if (searchChip) mismatch on browse routes.
    this.applyChipFromUrl(this.router.url);

    this.siteService.currentSiteData
      .pipe(takeUntilDestroyed())
      .subscribe(siteData => {
        if (this.searchBox) {
          this.searchBox.nativeElement.value = siteData.query ?? "";
        }
        if (siteData.podcast != null) {
          this.searchChip.set(siteData.podcast);
          this.searchBoxMode.set(SearchBoxMode.Podcast);
        } else if (siteData.subject != null) {
          this.searchChip.set(siteData.subject);
          this.searchBoxMode.set(SearchBoxMode.Subject);
        } else {
          // Re-derive from the URL instead of clearing — the initial
          // BehaviorSubject emit is always nulls and would wipe the URL chip.
          this.applyChipFromUrl(this.router.url);
        }
      });

    // Most pages never reset SiteService, so the URL they land on decides what may stay.
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed()
      )
      .subscribe(event => this.dropStaleSiteData(event.urlAfterRedirects));

    this.queryInput$
      .pipe(
        takeUntilDestroyed(),
        debounceTime(SUGGESTION_DEBOUNCE_MS),
        distinctUntilChanged(),
        switchMap(term => from(this.suggestionsService.suggest(term)))
      )
      .subscribe(results => {
        this.suggestions.set(results);
        this.activeSuggestionIndex.set(-1);
        this.suggestionsOpen.set(results.length > 0);
      });

    this.siteService.searchFocus$
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.focusSearchInput());
  }

  private focusSearchInput(): void {
    const el = this.searchBox?.nativeElement as HTMLInputElement | undefined;
    if (!el) {
      return;
    }
    // Skip zero-rect instances so a visible search field can take focus.
    if (!el.getClientRects().length) {
      return;
    }
    el.focus();
  }

  onFocus(): void {
    this.suggestionsService.preload();
    if (this.searchBox?.nativeElement.value) {
      this.queryInput$.next(this.searchBox.nativeElement.value);
    }
  }

  onInput(value: string): void {
    this.queryInput$.next(value);
  }

  onBlur(): void {
    setTimeout(() => this.suggestionsOpen.set(false), 100);
  }

  onKeydown(event: KeyboardEvent, input: HTMLInputElement): void {
    const items = this.suggestions();
    switch (event.key) {
      case 'ArrowDown':
        if (this.suggestionsOpen() && items.length > 0) {
          event.preventDefault();
          this.activeSuggestionIndex.set((this.activeSuggestionIndex() + 1) % items.length);
        }
        break;
      case 'ArrowUp':
        if (this.suggestionsOpen() && items.length > 0) {
          event.preventDefault();
          this.activeSuggestionIndex.set(
            (this.activeSuggestionIndex() - 1 + items.length) % items.length
          );
        }
        break;
      case 'Enter': {
        const activeIndex = this.activeSuggestionIndex();
        if (this.suggestionsOpen() && activeIndex >= 0 && activeIndex < items.length) {
          event.preventDefault();
          this.selectSuggestion(items[activeIndex]);
        } else {
          this.suggestionsOpen.set(false);
          this.search(input);
        }
        break;
      }
      case 'Escape':
        if (this.suggestionsOpen()) {
          this.suggestionsOpen.set(false);
          this.activeSuggestionIndex.set(-1);
        }
        break;
    }
  }

  /** Bound via (mousedown) with preventDefault so selecting a suggestion never blurs the input first. */
  selectSuggestion(suggestion: Suggestion): void {
    this.suggestionsOpen.set(false);
    this.activeSuggestionIndex.set(-1);
    if (this.searchBox) {
      this.searchBox.nativeElement.value = '';
    }
    this.router.navigate(suggestionCommands(suggestion));
  }

  search = (input: HTMLInputElement) => {
    input.blur();
    this.suggestionsOpen.set(false);
    // The text is its own route segment, so "/" in it (or in the chip's name) does not split the URL (website#879).
    const chip = this.searchChip();
    const query = input.value;
    if (chip) {
      const root = this.searchBoxMode() == SearchBoxMode.Subject ? '/subject' : '/podcast';
      this.router.navigate(query ? [root, chip, query] : [root, chip]);
    } else if (query) {
      this.router.navigate(['/search', query]);
    }
  };

  removeSearchChip() {
    this.searchChip.set(null);
    const query = this.siteService.getSiteData().query;
    // Focus after navigation completes so a newly mounted homepage search bar
    // is subscribed; setTimeout lets Angular finish creating it first.
    void this.router.navigate(query ? ['/search', query] : ['/']).then(() => {
      setTimeout(() => this.siteService.requestSearchFocus(), 0);
    });
  }

  /**
   * Only /podcast and /subject pages own a chip, and only they and /search own a query. Those pages set
   * their values while being activated, before NavigationEnd, so theirs are left alone (an episode page's
   * chip comes from the page, not from its URL). Values already empty are not written, which keeps text
   * typed before hydration.
   */
  private dropStaleSiteData(url: string): void {
    const path = url.split('?')[0].split('#')[0];
    if (/^\/(podcast|subject)\/[^/]/.test(path)) {
      return;
    }
    this.searchChip.set(null);
    this.searchBoxMode.set(SearchBoxMode.Default);
    const { query, podcast, subject } = this.siteService.getSiteData();
    if (query && !path.startsWith('/search/')) {
      this.siteService.setQuery(null);
    }
    if (podcast) {
      this.siteService.setPodcast(null);
    }
    if (subject) {
      this.siteService.setSubject(null);
    }
  }

  /** Keep search-chip DOM stable across SSR/client by reading browse routes from the URL. */
  private applyChipFromUrl(url: string): void {
    const path = url.split('?')[0].split('#')[0];
    const podcastMatch = path.match(/^\/podcast\/([^/]+)(?:\/([^/]+))?/);
    if (podcastMatch) {
      const rest = podcastMatch[2] ? decodeURIComponent(podcastMatch[2]) : '';
      // Episode SSR never mounts podcast-episode (so never setPodcast). Keep the
      // first paint chip-less on episode URLs so client hydration matches SSR.
      if (rest && this.guidService.getEpisodeUuid(rest)) {
        this.searchChip.set(null);
        this.searchBoxMode.set(SearchBoxMode.Default);
        return;
      }
      this.searchChip.set(decodeURIComponent(podcastMatch[1]));
      this.searchBoxMode.set(SearchBoxMode.Podcast);
      return;
    }
    const subjectMatch = path.match(/^\/subject\/([^/]+)/);
    if (subjectMatch) {
      this.searchChip.set(decodeURIComponent(subjectMatch[1]));
      this.searchBoxMode.set(SearchBoxMode.Subject);
      return;
    }
    this.searchChip.set(null);
    this.searchBoxMode.set(SearchBoxMode.Default);
  }
}
