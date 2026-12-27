import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AmbiguousNameCandidate } from '../ambiguous-name-candidate';
import { PodcastCandidatePickerComponent } from './podcast-candidate-picker.component';

const a: AmbiguousNameCandidate = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Alpha Show' };
const b: AmbiguousNameCandidate = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  name: 'Beta Show',
  spotifyId: 'sp1',
  youTubeChannelId: 'UCchannel',
  removed: false
};

describe('PodcastCandidatePickerComponent', () => {
  let fixture: ComponentFixture<PodcastCandidatePickerComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PodcastCandidatePickerComponent],
      providers: [provideZonelessChangeDetection()]
    }).compileComponents();
    fixture = TestBed.createComponent(PodcastCandidatePickerComponent);
  });

  function options(): HTMLButtonElement[] {
    return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button[role="radio"]'));
  }

  it('shows the distinguishing platform ids only for a candidate that carries them (the Submit URL 409 shape)', async () => {
    fixture.componentRef.setInput('candidates', [a, b]);
    await fixture.whenStable();
    const [first, second] = options();
    expect(first.textContent).toContain('Alpha Show');
    expect(first.textContent).not.toContain('Spotify');
    expect(second.textContent).toContain('Spotify: sp1');
    expect(second.textContent).toContain('YouTube channel: UCchannel');
  });

  it('marks the selected candidate checked and reports the clicked one', async () => {
    const picked: AmbiguousNameCandidate[] = [];
    fixture.componentInstance.picked.subscribe((c) => picked.push(c));
    fixture.componentRef.setInput('candidates', [a, b]);
    fixture.componentRef.setInput('selectedId', b.id);
    await fixture.whenStable();
    const [first, second] = options();
    expect(first.getAttribute('aria-checked')).toBe('false');
    expect(second.getAttribute('aria-checked')).toBe('true');
    first.click();
    expect(picked).toEqual([a]);
  });

  it('ignores clicks while disabled', async () => {
    const picked: AmbiguousNameCandidate[] = [];
    fixture.componentInstance.picked.subscribe((c) => picked.push(c));
    fixture.componentRef.setInput('candidates', [a]);
    fixture.componentRef.setInput('disabled', true);
    await fixture.whenStable();
    options()[0].click();
    expect(picked).toEqual([]);
  });

  describe('arrow keys (website#846)', () => {
    let picked: AmbiguousNameCandidate[];

    beforeEach(async () => {
      picked = [];
      fixture.componentInstance.picked.subscribe((c) => picked.push(c));
      fixture.componentRef.setInput('candidates', [a, b]);
      document.body.appendChild(fixture.nativeElement);
      await fixture.whenStable();
    });

    afterEach(() => (fixture.nativeElement as HTMLElement).remove());

    async function press(key: string, init: KeyboardEventInit = {}): Promise<KeyboardEvent> {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
      (document.activeElement as HTMLElement).dispatchEvent(event);
      await fixture.whenStable();
      return event;
    }

    const tabStops = () => options().map((o) => o.tabIndex);

    it('is one tab stop: the selected card, or the first', async () => {
      expect(tabStops()).toEqual([0, -1]);
      fixture.componentRef.setInput('selectedId', b.id);
      await fixture.whenStable();
      expect(tabStops()).toEqual([-1, 0]);
    });

    it('moves focus with the four arrows, wrapping, without picking (the dialog closes on a pick)', async () => {
      const [first, second] = options();
      first.focus();
      for (const [key, expected] of [['ArrowDown', second], ['ArrowDown', first], ['ArrowUp', second],
        ['ArrowRight', first], ['ArrowLeft', second]] as const) {
        const event = await press(key);
        expect(document.activeElement).toBe(expected);
        expect(event.defaultPrevented).toBe(true);
      }
      expect(tabStops()).toEqual([-1, 0]);
      expect(picked).toEqual([]);
      second.blur();
      await fixture.whenStable();
      expect(tabStops()).toEqual([0, -1]);
    });

    it('selects the card it moves to when the host keeps a selection', async () => {
      fixture.componentRef.setInput('selectOnArrow', true);
      await fixture.whenStable();
      options()[0].focus();
      await press('ArrowDown');
      expect(picked).toEqual([b]);
    });

    it('leaves other keys and browser shortcuts alone', async () => {
      const [first] = options();
      first.focus();
      expect((await press('Tab')).defaultPrevented).toBe(false);
      expect((await press('ArrowLeft', { altKey: true })).defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(first);
    });
  });
});
