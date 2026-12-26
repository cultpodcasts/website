import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter, Router } from '@angular/router';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { CurationSubmitService } from '../curation-submit.service';
import { ODataService } from '../odata.service';
import { SearchResult } from '../search-result.interface';
import { SearchSuggestionsService } from '../search-suggestions.service';
import { FilmQuestionComponent } from './film-question.component';

const GUID = '925e2a11-668f-4dfa-a78d-57dd4de0051f';

const episode: SearchResult = {
  id: 'episode-1',
  podcastName: 'Synthetic Show',
  episodeTitle: 'Synthetic Manic Episode',
  episodeDescription: 'Episode words',
  release: new Date('2026-05-01'),
  duration: '01:00:00'
};

const film = (id: string, title: string): Record<string, unknown> => ({
  id,
  title,
  description: `About ${title}`,
  release: '2020-01-01',
  duration: '00:59:00',
  subjects: ['Cults', '_hidden']
});

describe('FilmQuestionComponent', () => {
  let roles: BehaviorSubject<string[]>;
  let getPodcast: ReturnType<typeof vi.fn>;
  let getEntities: ReturnType<typeof vi.fn>;
  let suggest: ReturnType<typeof vi.fn>;
  let open: ReturnType<typeof vi.fn<(...args: any[]) => unknown>>;
  let fixture: ComponentFixture<FilmQuestionComponent>;

  const element = () => fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...element().querySelectorAll('button')].find(b => b.textContent!.trim() === text) as HTMLButtonElement;
  const titles = () => [...element().querySelectorAll('.film-result__title')].map(e => e.textContent!.trim());

  async function settle() {
    for (let i = 0; i < 4; i++) {
      await fixture.whenStable();
      fixture.detectChanges();
    }
  }

  async function create(item: SearchResult = episode) {
    fixture = TestBed.createComponent(FilmQuestionComponent);
    fixture.componentRef.setInput('episode', item);
    await settle();
  }

  async function search(text: string) {
    const input = element().querySelector('input')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    element().querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle();
  }

  beforeEach(async () => {
    roles = new BehaviorSubject<string[]>(['Curator']);
    getPodcast = vi.fn(() => of({ id: 'podcast-1', name: 'Synthetic Show', carriesFilms: true }));
    getEntities = vi.fn(() => of({ entities: [film('film-1', 'Manic')] }));
    suggest = vi.fn(async () => []);
    open = vi.fn<(...args: any[]) => unknown>(() => ({ afterClosed: () => of({ moved: false }) }));
    await TestBed.configureTestingModule({
      imports: [FilmQuestionComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: AuthServiceWrapper, useValue: { roles } },
        { provide: CurationSubmitService, useValue: { getPodcast } },
        { provide: ODataService, useValue: { getEntities } },
        { provide: SearchSuggestionsService, useValue: { suggest } },
        { provide: MatSnackBar, useValue: { open: vi.fn() } }
      ]
    })
      .overrideProvider(MatDialog, { useValue: { open: (...args: unknown[]) => open(...args) } })
      .compileComponents();
  });

  it('asks nothing and sends nothing for a visitor who is not a curator', async () => {
    roles.next([]);
    await create();
    expect(element().textContent).not.toContain('Is this a film?');
    expect(getPodcast).not.toHaveBeenCalled();
    expect(getEntities).not.toHaveBeenCalled();
  });

  it('asks nothing when the podcast does not carry films, or the item is not a podcast episode', async () => {
    getPodcast.mockReturnValue(of({ id: 'podcast-1', carriesFilms: false }));
    await create();
    expect(element().textContent).not.toContain('Is this a film?');
    getPodcast.mockClear();
    await create({ ...episode, contentKind: 'Film' });
    expect(getPodcast).not.toHaveBeenCalled();
    expect(getEntities).not.toHaveBeenCalled();
  });

  it('searches films at once from the episode title and shows each result with its details', async () => {
    await create();
    expect(getPodcast).toHaveBeenCalledWith('Synthetic Show', 'episode-1');
    expect(getEntities.mock.calls[0][1]).toMatchObject({
      search: 'Synthetic Manic Episode', filter: "(contentKind eq 'Film')", searchMode: 'any'
    });
    const result = element().querySelector('.film-result')!.textContent!;
    expect(result).toContain('Manic');
    expect(result).toContain('2020');
    expect(result).toContain('59:00');
    expect(result).toContain('About Manic');
    expect(result).toContain('Cults');
    expect(result).not.toContain('_hidden');
    expect(element().querySelector('.film-question__episode')!.textContent).toContain('Episode words');
  });

  it('shows the best five first, then the rest on request', async () => {
    getEntities.mockReturnValue(of({ entities: [1, 2, 3, 4, 5, 6, 7].map(n => film(`f${n}`, `Film ${n}`)) }));
    await create();
    expect(titles()).toHaveLength(5);
    button('Show all 7').click();
    await settle();
    expect(titles()).toHaveLength(7);
  });

  it('searches again for a typed name without leaving the panel, and says when nothing matches', async () => {
    await create();
    getEntities.mockReturnValue(of({ entities: [] }));
    await search("Another name");
    expect(getEntities.mock.lastCall![1].search).toBe('Another name');
    expect(element().textContent).toContain('No film found');
  });

  it('finds a pasted film id by id, and an IMDb id through the suggestions alias', async () => {
    await create();
    await search(GUID.toUpperCase());
    expect(getEntities.mock.lastCall![1]).toMatchObject({ search: '', filter: `(contentKind eq 'Film') and (id eq '${GUID}')` });
    suggest.mockResolvedValue([{ type: 'film', value: 'Manic', label: 'Manic', itemId: GUID, matchedAlias: 'tt1234567' }]);
    await search('https://www.imdb.com/title/tt1234567/');
    expect(suggest).toHaveBeenCalledWith('tt1234567', 10, 'film', { allExactNames: true });
    expect(getEntities.mock.lastCall![1].filter).toBe(`(contentKind eq 'Film') and (id eq '${GUID}')`);
  });

  it('says the search failed and lets the curator try again', async () => {
    getEntities.mockReturnValue(throwError(() => new Error('down')));
    await create();
    expect(element().textContent).toContain('The film search failed');
    getEntities.mockReturnValue(of({ entities: [film('film-1', 'Manic')] }));
    button('Search').click();
    await settle();
    expect(titles()).toEqual(['Manic']);
  });

  it('attaches nothing until pressed; Add to this film opens Move to film with that film selected', async () => {
    await create();
    expect(open).not.toHaveBeenCalled();
    button('Add to this film').click();
    await settle();
    expect(open.mock.calls[0][1].data).toMatchObject({
      podcastId: 'podcast-1', episodeId: 'episode-1', film: { id: 'film-1', name: 'Manic' }
    });
  });

  it('Create a new film opens Move to film with no film picked; a finished move goes to the film page', async () => {
    open.mockReturnValue({ afterClosed: () => of({ moved: true, filmId: GUID, name: 'Manic' }) });
    await create();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    button('Create a new film').click();
    await settle();
    expect(open.mock.calls[0][1].data.film).toBeUndefined();
    expect(navigate).toHaveBeenCalled();
    expect(element().textContent).not.toContain('Is this a film?');
  });

  it('can be hidden for this visit', async () => {
    await create();
    button('Hide for now').click();
    await settle();
    expect(element().textContent).not.toContain('Is this a film?');
  });
});
