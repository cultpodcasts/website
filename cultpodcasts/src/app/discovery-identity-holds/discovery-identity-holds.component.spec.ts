import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import type { DiscoveryIdentityHoldDto } from '@cultpodcasts/contracts';
import { BehaviorSubject, of } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { authInterceptor } from '../auth.interceptor';
import { DiscoveryIdentityHoldsComponent } from './discovery-identity-holds.component';
import { DiscoveryIdentityHoldsService } from './discovery-identity-holds.service';

const url = (path: string) => new URL(path, environment.api).toString();
const holdsUrl = url('/discovery-curation/holds');
const podcastA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const podcastB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const holdOne = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const holdTwo = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const channel = 'UCsharedchannel000000001';

function hold(id: string, over: Partial<DiscoveryIdentityHoldDto> = {}): DiscoveryIdentityHoldDto {
  return {
    id,
    discoveryResultsDocumentId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    createdUtc: '2026-12-18T10:00:00Z',
    videoUrl: 'https://www.youtube.com/watch?v=synthetic0001',
    title: `Synthetic video ${id.slice(0, 2)}`,
    thumbnailUrl: 'https://i.ytimg.com/vi/synthetic0001/hqdefault.jpg',
    channelId: channel,
    channelTitle: 'Shared Channel',
    candidates: [{ podcastId: podcastA, name: 'Alpha Show' }, { podcastId: podcastB, name: 'Beta Show' }],
    ...over
  };
}

describe('DiscoveryIdentityHoldsComponent', () => {
  let fixture: ComponentFixture<DiscoveryIdentityHoldsComponent>;
  let http: HttpTestingController;
  let roles: BehaviorSubject<string[]>;
  let snack: { open: ReturnType<typeof vi.fn> };
  let changed: number;

  beforeEach(async () => {
    roles = new BehaviorSubject<string[]>(['Curator']);
    snack = { open: vi.fn() };
    changed = 0;
    await TestBed.configureTestingModule({
      imports: [DiscoveryIdentityHoldsComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: MatSnackBar, useValue: snack },
        {
          provide: AuthServiceWrapper,
          useValue: { roles, authService: { getAccessTokenSilently: () => of('test-token') } }
        }
      ]
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DiscoveryIdentityHoldsComponent);
    fixture.componentInstance.changed.subscribe(() => changed++);
  });

  afterEach(() => http.verify());

  function root(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  async function load(holds: DiscoveryIdentityHoldDto[]) {
    fixture.detectChanges();
    http.expectOne(holdsUrl).flush({ count: holds.length, holds });
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const card = (id: string) => root().querySelector(`[data-hold-id="${id}"]`) as HTMLElement;
  const button = (scope: HTMLElement, text: string) =>
    Array.from(scope.querySelectorAll('button')).find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;

  it('shows nothing while no hold is open', async () => {
    await load([]);
    expect(root().querySelector('.identity-holds')).toBeNull();
  });

  it('shows the notice and a card with title, thumbnail and channel, and preselects the server choice', async () => {
    await load([hold(holdOne, { preselectedPodcastId: podcastB })]);
    expect(root().querySelector('#identity-holds-heading')?.textContent).toContain('1 video(s) waiting for a podcast choice');
    const c = card(holdOne);
    expect(c.textContent).toContain('Synthetic video cc');
    expect(c.textContent).toContain('Shared Channel');
    expect(c.querySelector('img')?.getAttribute('src')).toBe('https://i.ytimg.com/vi/synthetic0001/hqdefault.jpg');
    const options = Array.from(c.querySelectorAll('button[role="radio"]'));
    expect(options.map((o) => o.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    expect(button(c, 'Resolve')!.disabled).toBe(false);
  });

  it('keeps Resolve disabled until a podcast is chosen when the server preselected none', async () => {
    await load([hold(holdOne)]);
    const c = card(holdOne);
    expect(button(c, 'Resolve')!.disabled).toBe(true);
    (c.querySelector(`button[data-podcast-id="${podcastA}"]`) as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(button(c, 'Resolve')!.disabled).toBe(false);
  });

  it('resolve POSTs the chosen podcast, then GETs the holds again and asks the parent to reload Discovery (the 202 is not bound)', async () => {
    await load([hold(holdOne, { preselectedPodcastId: podcastA }), hold(holdTwo)]);
    button(card(holdOne), 'Resolve')!.click();
    const post = http.expectOne(url(`/discovery-curation/holds/${holdOne}/resolve`));
    expect(post.request.body).toEqual({ podcastId: podcastA });
    post.flush(null, { status: 202, statusText: 'Accepted' });
    const refetch = http.expectOne(holdsUrl);
    expect(changed).toBe(1);
    refetch.flush({ count: 1, holds: [hold(holdTwo)] });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(card(holdOne)).toBeNull();
    expect(card(holdTwo)).not.toBeNull();
  });

  it('dismiss POSTs then re-GETs the holds', async () => {
    await load([hold(holdOne)]);
    button(card(holdOne), 'Dismiss')!.click();
    http.expectOne(url(`/discovery-curation/holds/${holdOne}/dismiss`)).flush(null, { status: 202, statusText: 'Accepted' });
    http.expectOne(holdsUrl).flush({ count: 0, holds: [] });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root().querySelector('.identity-holds')).toBeNull();
    expect(changed).toBe(1);
  });

  it('on a resolve 409 explains it, refreshes the holds and does not reload Discovery', async () => {
    await load([hold(holdOne, { preselectedPodcastId: podcastA })]);
    button(card(holdOne), 'Resolve')!.click();
    http.expectOne(url(`/discovery-curation/holds/${holdOne}/resolve`)).flush({}, { status: 409, statusText: 'Conflict' });
    http.expectOne(holdsUrl).flush({ count: 1, holds: [hold(holdOne, { preselectedPodcastId: podcastA })] });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(card(holdOne).querySelector('.identity-hold__error')?.textContent).toContain('different podcast was already chosen');
    expect(changed).toBe(0);
  });

  it('on a resolve 500 keeps the hold open with a retryable message and no refresh', async () => {
    await load([hold(holdOne, { preselectedPodcastId: podcastA })]);
    button(card(holdOne), 'Resolve')!.click();
    http.expectOne(url(`/discovery-curation/holds/${holdOne}/resolve`)).flush({ error: 'boom' }, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(card(holdOne).querySelector('.identity-hold__error')?.textContent).toContain('The hold is still open');
    expect(button(card(holdOne), 'Resolve')!.disabled).toBe(false);
  });

  it('for a supervised curator has no Resolve and no playlist-scope offer but still allows Dismiss', async () => {
    roles.next(['SupervisedCurator']);
    await load([hold(holdOne, { preselectedPodcastId: podcastA })]);
    const c = card(holdOne);
    expect(button(c, 'Resolve')).toBeUndefined();
    expect(c.textContent).not.toContain('Set playlist scope');
    expect(button(c, 'Dismiss')).toBeDefined();
    expect(root().textContent).toContain('held for a supervisor');
  });

  it('offers the playlist scope for the chosen podcast and PATCHes the main playlist, never resolving the hold', async () => {
    await load([hold(holdOne, { preselectedPodcastId: podcastA })]);
    const c = card(holdOne);
    button(c, 'Set playlist scope for this podcast')!.click();
    http.expectOne(url(`/podcast/${podcastA}`)).flush({ id: podcastA, youTubeChannelId: channel, youTubePlaylistId: '' });
    await fixture.whenStable();
    fixture.detectChanges();
    const input = c.querySelector('input') as HTMLInputElement;
    input.value = 'PLsynthetic0001';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    button(c, 'Save playlist scope')!.click();
    const patch = http.expectOne(url(`/podcast/${podcastA}`));
    expect(patch.request.method).toBe('PATCH');
    expect(patch.request.body).toEqual({ youTubePlaylistId: 'PLsynthetic0001' });
    patch.flush(null, { status: 202, statusText: 'Accepted' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(c.textContent).toContain('Playlist scope saved');
    http.expectNone(holdsUrl);
  });

  it('the shared service count follows the last GET of the holds', async () => {
    await load([hold(holdOne), hold(holdTwo)]);
    expect(TestBed.inject(DiscoveryIdentityHoldsService).count()).toBe(2);
  });
});
