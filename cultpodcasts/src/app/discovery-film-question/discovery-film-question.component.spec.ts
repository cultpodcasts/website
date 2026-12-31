import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { CurationSubmitService } from '../curation-submit.service';
import { DiscoveryResult } from '../discovery-result.interface';
import { DiscoveryFilmQuestionComponent } from './discovery-film-question.component';

const result = { id: 'result-1', episodeName: 'Synthetic Manic Result' } as DiscoveryResult;
const film = { id: 'film-1', name: 'Manic', description: 'About it', subjects: [], match: 'strong' };

describe('DiscoveryFilmQuestionComponent (website#887)', () => {
  let getDiscoveryFilmCandidates: ReturnType<typeof vi.fn>;
  let fixture: ComponentFixture<DiscoveryFilmQuestionComponent>;
  let picked: unknown[];
  let dismissals: number;
  const element = () => fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...element().querySelectorAll('button')].find(b => b.textContent!.trim() === text) as HTMLButtonElement;

  async function settle() {
    for (let i = 0; i < 4; i++) {
      await fixture.whenStable();
      fixture.detectChanges();
    }
  }

  async function create(dismissed = false) {
    fixture = TestBed.createComponent(DiscoveryFilmQuestionComponent);
    fixture.componentRef.setInput('result', result);
    fixture.componentRef.setInput('dismissed', dismissed);
    picked = [];
    dismissals = 0;
    fixture.componentInstance.dismiss.subscribe(() => dismissals++);
    fixture.componentInstance.picked.subscribe(x => picked.push(x));
    await settle();
  }

  const answer = (carriesFilms: boolean, films = [film]) => of({ query: '', total: films.length, films, carriesFilms });

  beforeEach(async () => {
    getDiscoveryFilmCandidates = vi.fn(() => answer(true));
    await TestBed.configureTestingModule({
      imports: [DiscoveryFilmQuestionComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: CurationSubmitService, useValue: { getDiscoveryFilmCandidates } }
      ]
    }).compileComponents();
  });

  it('asks with the result\'s own title left to the server, and offers the films without creating one', async () => {
    await create();
    expect(getDiscoveryFilmCandidates).toHaveBeenCalledWith('result-1', null, 200);
    expect(element().textContent).toContain('Is this a film?');
    expect(element().textContent).not.toContain('This episode');
    expect(button('Create a new film')).toBeUndefined();
    expect(picked).toEqual([]);
    button('Add to this film').click();
    expect(picked).toEqual([film]);
  });

  it('shows nothing when the podcast carries no films', async () => {
    getDiscoveryFilmCandidates.mockReturnValue(answer(false, []));
    await create();
    expect(element().textContent!.trim()).toBe('');
  });

  it('shows nothing while the route is not there (404)', async () => {
    getDiscoveryFilmCandidates.mockReturnValue(throwError(() => ({ status: 404 })));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await create();
    expect(element().textContent!.trim()).toBe('');
  });

  it('asks the page to hide it, and stays hidden when rebuilt', async () => {
    await create();
    button('Hide for now').click();
    expect(dismissals).toBe(1);
    fixture.componentRef.setInput('dismissed', true);
    await settle();
    expect(element().textContent!.trim()).toBe('');

    getDiscoveryFilmCandidates.mockClear();
    await create(true);
    expect(element().textContent!.trim()).toBe('');
    expect(getDiscoveryFilmCandidates).not.toHaveBeenCalled();
  });

  it('offers "Keep as podcast" and hands the answer to the page, writing nothing itself (website#941)', async () => {
    await create();
    let kept = 0;
    fixture.componentInstance.kept.subscribe(() => kept++);
    button('Keep as podcast').click();
    expect(kept).toBe(1);
    expect(picked).toEqual([]);
  });

  it('shows "Keep as podcast" as waiting for Save, with Undo, in place of the results (website#941)', async () => {
    await create();
    const undone = vi.fn();
    fixture.componentInstance.undone.subscribe(undone);
    fixture.componentRef.setInput('choice', { keepAsPodcast: true, wasSelected: false });
    await settle();
    expect(element().querySelector('[role=status]')!.textContent!.replace(/\s+/g, ' ').trim())
      .toBe('Will be kept as a podcast when you Save. Only your Save includes this choice.');
    expect(button('Keep as podcast')).toBeUndefined();
    expect(button('Add to this film')).toBeUndefined();
    button('Undo').click();
    expect(undone).toHaveBeenCalled();
  });

  it('shows the pick as waiting for Save, with Undo, in place of the results', async () => {
    await create();
    const undone = vi.fn();
    fixture.componentInstance.undone.subscribe(undone);
    fixture.componentRef.setInput('choice', { id: 'film-1', name: 'Manic', wasSelected: false });
    await settle();
    expect(element().textContent!.replace(/\s+/g, ' ')).toContain('Will be added to “Manic” when you Save. Only your Save includes this choice.');
    expect(button('Hide for now')).toBeUndefined();
    expect(button('Add to this film')).toBeUndefined();
    button('Undo').click();
    expect(undone).toHaveBeenCalled();
  });
});
