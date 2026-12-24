import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { DiscoverySuggestionDraftsComponent } from './discovery-suggestion-drafts.component';
import { SuggestionDraftStore } from './suggestion-draft.store';

/** Website #822: a supervised curator drafts advisory subject suggestions on a result before Save. */
describe('Discovery subject suggestion drafts', () => {
  const id = 'b6f1c2d4-0000-4000-8000-000000000001';
  const other = 'b6f1c2d4-0000-4000-8000-000000000002';
  let store: SuggestionDraftStore;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [DiscoverySuggestionDraftsComponent],
      providers: [provideZonelessChangeDetection(), SuggestionDraftStore]
    }).compileComponents();
    store = TestBed.inject(SuggestionDraftStore);
  });

  async function render() {
    const fixture = TestBed.createComponent(DiscoverySuggestionDraftsComponent);
    fixture.componentRef.setInput('resultId', id);
    fixture.detectChanges();
    await fixture.whenStable();
    const host: HTMLElement = fixture.nativeElement;
    const type = (name: string, value: string) => {
      const field = host.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
    };
    const add = async () => {
      host.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await fixture.whenStable();
    };
    return { fixture, host, type, add };
  }

  it('Add turns the typed fields into a suggestion with trimmed, comma-separated matched terms', async () => {
    const { host, type, add } = await render();
    type('subject', '  Flat Earth ');
    type('reason', ' The show is about it. ');
    type('matchedTerms', 'flat earth, globe, ,');
    await add();

    expect(store.payload([id])).toEqual([
      { resultId: id, subject: 'Flat Earth', reason: 'The show is about it.', matchedTerms: ['flat earth', 'globe'] }
    ]);
    expect(host.querySelector('.draft__subject')!.textContent).toContain('Flat Earth');
    expect(host.querySelector<HTMLInputElement>('[name="subject"]')!.value).toBe('');
    expect(store.unaddedCount([id])).toBe(0);
  });

  it('Remove takes the suggestion out before Save', async () => {
    const { fixture, host, type, add } = await render();
    type('subject', 'Flat Earth');
    type('reason', 'why');
    await add();

    host.querySelector<HTMLButtonElement>('button[aria-label="Remove suggestion Flat Earth"]')!.click();
    await fixture.whenStable();

    expect(store.payload([id])).toEqual([]);
    expect(host.querySelector('.draft__subject')).toBeNull();
  });

  it('a blank subject or reason adds nothing, says so and keeps what was typed', async () => {
    const { host, type, add } = await render();
    type('subject', 'Flat Earth');
    type('reason', '   ');
    await add();

    expect(store.payload([id])).toEqual([]);
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('subject and a reason');
    expect(host.querySelector<HTMLInputElement>('[name="subject"]')!.value).toBe('Flat Earth');
    expect(store.unaddedCount([id])).toBe(1);
  });

  it('typed text and added suggestions survive the card being re-created by a filter change', async () => {
    const first = await render();
    first.type('subject', 'Half typed');
    first.fixture.destroy();

    const second = await render();

    expect(second.host.querySelector<HTMLInputElement>('[name="subject"]')!.value).toBe('Half typed');
  });

  it('a click in the form does not reach the card, so it never toggles selection', async () => {
    const { host } = await render();
    const outside = vi.fn();
    document.body.appendChild(host);
    document.body.addEventListener('click', outside);

    host.querySelector<HTMLInputElement>('[name="subject"]')!.click();

    document.body.removeEventListener('click', outside);
    host.remove();
    expect(outside).not.toHaveBeenCalled();
  });

  it('only sends suggestions for results still in the loaded reports', async () => {
    const { type, add } = await render();
    type('subject', 'Flat Earth');
    type('reason', 'why');
    await add();

    expect(store.payload([other])).toEqual([]);
    store.clear();
    expect(store.payload([id])).toEqual([]);
  });
});
