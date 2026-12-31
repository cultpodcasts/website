import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltip } from '@angular/material/tooltip';
import { DiscoveryResult } from '../discovery-result.interface';
import { DiscoveryItemComponent } from './discovery-item.component';

describe('DiscoveryItemComponent subject reasons', () => {
  let fixture: ComponentFixture<DiscoveryItemComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DiscoveryItemComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        { provide: MatDialog, useValue: { open: vi.fn() } },
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(DiscoveryItemComponent);
  });

it('shows markdown in descriptions as formatting, and following its link is not a pick (RPP #2214)', async () => {
    fixture.componentRef.setInput('result', result({
      episodeDescription: 'A **bold** claim, [read](https://example.com/x). <img src="x" onerror="alert(1)">'
    }));
    fixture.detectChanges();
    await fixture.whenStable();
    const description = (fixture.nativeElement as HTMLElement).querySelector('.resultdescription')!;
    expect(description.querySelector('strong')!.textContent).toBe('bold');
    expect(description.textContent).not.toContain('**');
    expect(description.innerHTML).not.toContain('onerror');
    const picks: unknown[] = [];
    fixture.componentInstance.changeState.subscribe(change => picks.push(change));
    const link = description.querySelector('a')!;
    link.addEventListener('click', event => event.preventDefault());
    link.click();
    expect(picks).toEqual([]);
  });

  it('business rule: a description that is not a string still renders the card', async () => {
    const address = new URL('https://example.com/support') as unknown as string;
    fixture.componentRef.setInput('result', result({
      episodeDescription: address, showDescription: address, matchingPodcasts: null
    }));
    fixture.detectChanges();
    await fixture.whenStable();
    const card = fixture.nativeElement as HTMLElement;
    expect(card.querySelector('.showDescription')!.textContent).toContain('https://example.com/support');
    expect(card.querySelector('.resultdescription')!.textContent).toContain('https://example.com/support');
  });

  function result(overrides: Partial<DiscoveryResult>): DiscoveryResult {
    return {
      id: 'b6f1c2d4-0000-4000-8000-000000000001',
      urls: { spotify: undefined, apple: undefined, youtube: undefined },
      episodeName: 'Episode',
      showName: 'Show',
      episodeDescription: 'Description',
      showDescription: undefined,
      released: new Date('2026-10-01T10:00:00Z'),
      duration: undefined,
      subjects: ['Scientology'],
      youTubeViews: undefined,
      youTubeChannelMembers: undefined,
      containsSyntheticMedia: undefined,
      guests: undefined,
      imageUrl: undefined,
      enrichedTimeFromApple: false,
      enrichedUrlFromSpotify: false,
      matchingPodcasts: null,
      acceptProbability: null,
      autoHidden: false,
      isFocused: undefined,
      ...overrides,
    } as DiscoveryResult;
  }

  async function render(item: DiscoveryResult): Promise<MatTooltip> {
    fixture.componentRef.setInput('result', item);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.debugElement.query(By.directive(MatTooltip)).injector.get(MatTooltip);
  }

  it('passes subjectMatches through so the subject chip explains why it matched', async () => {
    const tooltip = await render(result({
      subjectMatches: [{ subject: 'Scientology', term: 'Hubbard', source: 'Title' }],
    }));

    expect(tooltip.message).toBe('matched "Hubbard" in title');
    expect(tooltip.disabled).toBe(false);
  });

  it('keeps plain chips for older results where subjectMatches is null', async () => {
    const tooltip = await render(result({ subjectMatches: null }));

    expect(tooltip.disabled).toBe(true);
  });

  it('asks for confirmation and emits the card when the curator removes the podcast', async () => {
    const dialog = TestBed.inject(MatDialog);
    vi.mocked(dialog.open).mockReturnValue({ afterClosed: () => of({ result: true }) } as never);
    const item = result({ showName: 'Northwind Briefing' });
    const emitted: DiscoveryResult[] = [];
    fixture.componentInstance.removePodcast.subscribe(card => emitted.push(card));
    fixture.componentRef.setInput('result', item);
    fixture.detectChanges();
    await fixture.whenStable();

    const button = fixture.debugElement.query(By.css('button.ban-channel'));
    button.triggerEventHandler('click', new MouseEvent('click'));

    expect(dialog.open).toHaveBeenCalled();
    expect(emitted).toEqual([item]);
  });
});

describe('business rule: a result with no link is marked as one that cannot be added (#859)', () => {
  const link = new URL('https://example.com/episode');

  async function warning(urls: Partial<Record<'spotify' | 'apple' | 'youtube', URL>>): Promise<HTMLElement | null> {
    await TestBed.configureTestingModule({
      imports: [DiscoveryItemComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        { provide: MatDialog, useValue: { open: vi.fn() } },
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(DiscoveryItemComponent);
    fixture.componentRef.setInput('result', {
      id: 'b6f1c2d4-0000-4000-8000-000000000002', urls, episodeName: 'Episode', showName: 'Show',
      episodeDescription: '', released: new Date('2026-10-01T10:00:00Z'), matchingPodcasts: null,
    } as unknown as DiscoveryResult);
    fixture.detectChanges();
    await fixture.whenStable();
    return (fixture.nativeElement as HTMLElement).querySelector('.curator-card__no-link');
  }

  it('warns when there is no Spotify, Apple or YouTube link', async () => {
    expect((await warning({}))?.textContent).toContain('No Spotify, Apple or YouTube link: this cannot be added');
  });

  it.each(['spotify', 'apple', 'youtube'] as const)('does not warn when there is a %s link', async service => {
    expect(await warning({ [service]: link })).toBeNull();
  });
});
