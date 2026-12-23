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
});
