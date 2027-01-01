import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter, Router } from '@angular/router';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { CurationSubmitService } from '../curation-submit.service';
import { SearchResult } from '../search-result.interface';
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

const film = (id: string, name: string, match = 'strong') => ({
  id,
  name,
  year: 2020,
  description: `About ${name}`,
  subjects: ['Cults', '_hidden'],
  duration: '00:59:00',
  match
});

const found = (films: ReturnType<typeof film>[], total = films.length) => of({ query: '', total, films });

describe('FilmQuestionComponent', () => {
  let roles: BehaviorSubject<string[]>;
  let getPodcast: ReturnType<typeof vi.fn>;
  let getFilmCandidates: ReturnType<typeof vi.fn>;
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
    getFilmCandidates = vi.fn(() => found([film('film-1', 'Manic')]));
    open = vi.fn<(...args: any[]) => unknown>(() => ({ afterClosed: () => of({ moved: false }) }));
    await TestBed.configureTestingModule({
      imports: [FilmQuestionComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: AuthServiceWrapper, useValue: { roles } },
        { provide: CurationSubmitService, useValue: { getPodcast, getFilmCandidates } },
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
    expect(getFilmCandidates).not.toHaveBeenCalled();
  });

  it('asks nothing when the podcast does not carry films, or the item is not a podcast episode', async () => {
    getPodcast.mockReturnValue(of({ id: 'podcast-1', carriesFilms: false }));
    await create();
    expect(element().textContent).not.toContain('Is this a film?');
    getPodcast.mockClear();
    await create({ ...episode, contentKind: 'Film' });
    expect(getPodcast).not.toHaveBeenCalled();
    expect(getFilmCandidates).not.toHaveBeenCalled();
  });

  it('asks the server for this episode\'s film candidates at once and shows each with its details', async () => {
    await create();
    expect(getPodcast).toHaveBeenCalledWith('Synthetic Show', 'episode-1');
    expect(getFilmCandidates).toHaveBeenCalledWith('podcast-1', 'episode-1', null, 200);
    expect(element().querySelector('input')!.value).toBe('Synthetic Manic Episode');
    const result = element().querySelector('.film-result')!.textContent!;
    expect(result).toContain('Manic');
    expect(result).toContain('2020');
    expect(result).toContain('59:00');
    expect(result).toContain('About Manic');
    expect(result).toContain('Cults');
    expect(result).not.toContain('_hidden');
    expect(result).not.toContain('Weak match');
    expect(element().querySelector('.film-question__episode')!.textContent).toContain('Episode words');
  });

  it('keeps the server\'s order and labels only the films it calls weak', async () => {
    getFilmCandidates.mockReturnValue(found([film('b', 'Beta', 'weak'), film('a', 'Alpha', 'id')]));
    await create();
    expect(titles()).toEqual(['Beta', 'Alpha']);
    const results = [...element().querySelectorAll('.film-result')].map(r => r.textContent!.includes('Weak match'));
    expect(results).toEqual([true, false]);
  });

  it('shows the best five first, then the rest on request', async () => {
    getFilmCandidates.mockReturnValue(found([1, 2, 3, 4, 5, 6, 7].map(n => film(`f${n}`, `Film ${n}`))));
    await create();
    expect(titles()).toHaveLength(5);
    button('Show all 7').click();
    await settle();
    expect(titles()).toHaveLength(7);
    expect(element().textContent).not.toContain('Showing the best');
  });

  it('gives the real total when the server holds more matches than it returns', async () => {
    getFilmCandidates.mockReturnValue(found([1, 2, 3, 4, 5, 6].map(n => film(`f${n}`, `Film ${n}`)), 340));
    await create();
    button('Show 6 of 340').click();
    await settle();
    expect(titles()).toHaveLength(6);
    expect(element().textContent).toContain('Showing the best 6 of 340. Type more to narrow.');
  });

  it('sends a typed name or id without leaving the panel, and says when nothing matches', async () => {
    await create();
    getFilmCandidates.mockReturnValue(found([]));
    await search('  https://www.imdb.com/title/tt1234567/  ');
    expect(getFilmCandidates.mock.lastCall![2]).toBe('https://www.imdb.com/title/tt1234567/');
    expect(element().textContent).toContain('No film found');
    await search('Synthetic Manic Episode');
    expect(getFilmCandidates.mock.lastCall![2]).toBeNull();
  });

  it('says the search failed, not that nothing was found, and lets the curator try again', async () => {
    getFilmCandidates.mockReturnValue(throwError(() => new Error('down')));
    await create();
    expect(element().textContent).toContain('The film search failed');
    expect(element().textContent).not.toContain('No film found');
    getFilmCandidates.mockReturnValue(found([film('film-1', 'Manic')]));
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
  it('business rule: a single result is shown open and ready to accept, several are not (#890)', async () => {
    const results = () => [...element().querySelectorAll('.film-result')];
    const add = () => button('Add to this film');
    await create();
    expect(results().map(r => r.classList.contains('film-result--open'))).toEqual([true]);
    expect(add().classList).toContain('mat-mdc-unelevated-button');
    expect(open).not.toHaveBeenCalled();

    getFilmCandidates.mockReturnValue(found([film('film-1', 'Manic'), film('film-2', 'Manic Two')]));
    await search('manic');
    expect(results().map(r => r.classList.contains('film-result--open'))).toEqual([false, false]);
    expect(add().classList).not.toContain('mat-mdc-unelevated-button');
  });
});
