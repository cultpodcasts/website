import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { Subject } from 'rxjs';
import { CurationSubmitService } from '../curation-submit.service';
import { Podcast } from '../podcast.interface';
import { IdentityHoldPlaylistScopeComponent } from './identity-hold-playlist-scope.component';

/** Website #841: an answer for an earlier candidate never reaches the offer now shown. */
describe('IdentityHoldPlaylistScopeComponent', () => {
  const channel = 'UCsynthetic';
  let fixture: ComponentFixture<IdentityHoldPlaylistScopeComponent>;
  let reads: Subject<Podcast>[];
  let writes: Subject<unknown>[];
  let getPodcast: ReturnType<typeof vi.fn>;
  let patchPodcast: ReturnType<typeof vi.fn>;

  const root = () => fixture.nativeElement as HTMLElement;
  const q = <T extends Element>(selector: string) => root().querySelector<T>(selector);
  const podcast = (id: string, playlist: string) =>
    ({ id, youTubeChannelId: channel, youTubePlaylistId: playlist }) as unknown as Podcast;

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function choose(id: string) {
    fixture.componentRef.setInput('podcastId', id);
    await settle();
  }

  async function click(selector: string) {
    q<HTMLButtonElement>(selector)!.click();
    await settle();
  }

  beforeEach(async () => {
    reads = [];
    writes = [];
    getPodcast = vi.fn(() => {
      const read = new Subject<Podcast>();
      reads.push(read);
      return read;
    });
    patchPodcast = vi.fn(() => {
      const write = new Subject<unknown>();
      writes.push(write);
      return write;
    });
    await TestBed.configureTestingModule({
      imports: [IdentityHoldPlaylistScopeComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        { provide: CurationSubmitService, useValue: { getPodcast, patchPodcast } }
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(IdentityHoldPlaylistScopeComponent);
    fixture.componentRef.setInput('channelId', channel);
    await choose('a');
  });

  it('drops a podcast read that answers after the candidate changed', async () => {
    await click('.playlist-scope__toggle');
    await choose('b');

    reads[0].next(podcast('a', 'PLa'));
    await settle();
    await click('.playlist-scope__toggle');

    expect(getPodcast.mock.calls).toEqual([['a'], ['b']]);
    expect(root().textContent).toContain('Loading podcast');
    reads[1].next(podcast('b', 'PLb'));
    await settle();
    expect(q<HTMLInputElement>('input[name="playlist"]')!.value).toBe('PLb');
  });

  it('does not mark the new offer saved when an earlier save finishes', async () => {
    await click('.playlist-scope__toggle');
    reads[0].next(podcast('a', 'PLa'));
    await settle();
    await click('.playlist-scope__save');
    await choose('b');

    writes[0].next(null);
    await settle();

    expect(q('.playlist-scope__saved')).toBeNull();
    await click('.playlist-scope__toggle');
    reads[1].next(podcast('b', 'PLb'));
    await settle();
    expect(q<HTMLButtonElement>('.playlist-scope__save')!.disabled).toBe(false);
  });
});
