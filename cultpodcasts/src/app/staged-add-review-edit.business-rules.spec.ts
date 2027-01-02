import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of } from 'rxjs';
import { AuthServiceWrapper } from './auth-service-wrapper.class';
import { StagedSubmissionLauncher } from './staged-submission-launcher.service';
import { SubmitUrlOriginResponseSnackbarComponent } from './submit-url-origin-response-snackbar/submit-url-origin-response-snackbar.component';

const parentId = '11111111-1111-4111-8111-111111111111';
const childId = '22222222-2222-4222-8222-222222222222';

describe('A staged Add offers what a direct submit offers (#965)', () => {
  let open: ReturnType<typeof vi.fn>;
  let openFromComponent: ReturnType<typeof vi.fn>;

  function launcher(roles: string[]): StagedSubmissionLauncher {
    open = vi.fn();
    openFromComponent = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthServiceWrapper, useValue: { roles: of(roles) } },
        { provide: MatDialog, useValue: {} },
        { provide: MatSnackBar, useValue: { open, openFromComponent } }
      ]
    });
    return TestBed.inject(StagedSubmissionLauncher);
  }

  const data = () => openFromComponent.mock.calls[0][1].data;

  it('a Curator gets Review and Edit on a podcast episode, with the new podcast noted', () => {
    launcher(['Curator']).announceAdded(
      { outcome: 'Committed', kind: 'Episode', parentId, childId, parentCreated: true }, 'Podcast episode added.');
    expect(openFromComponent.mock.calls[0][0]).toBe(SubmitUrlOriginResponseSnackbarComponent);
    expect(data()).toMatchObject({
      headline: 'Podcast episode added.',
      response: { episode: 'Created', podcast: 'Created', podcastId: parentId, episodeId: childId }
    });
  });

  it.each(['TvShowEpisode', 'Film', 'NewsReport'])('a Curator gets Review and Edit on a %s', kind => {
    launcher(['Curator']).announceAdded({ outcome: 'Committed', kind, childId, parentCreated: false }, 'Added.');
    expect(data().response).toMatchObject({ contentKind: kind, playableId: childId });
  });

  it('an item already added can be edited, not added again', () => {
    launcher(['Curator']).announceAdded(
      { outcome: 'AlreadyCommitted', kind: 'Episode', parentId, childId, parentCreated: false }, 'Podcast episode was already added.');
    expect(data().response.episode).toBe('EpisodeAlreadyExists');
  });

  it.each([
    ['held for a supervisor', ['Curator'], { outcome: 'AwaitingSupervisorReview', kind: 'Film', childId, parentCreated: false }],
    ['without ids', ['Curator'], { outcome: 'Committed', kind: 'Film', parentCreated: false }],
    ['seen by a non-Curator', ['Supervisor'], { outcome: 'Committed', kind: 'Film', childId, parentCreated: false }]
  ])('an outcome %s is only announced', (_, roles, outcome) => {
    launcher(roles).announceAdded(outcome, 'Said.');
    expect(openFromComponent).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith('Said.', 'Ok', { duration: 8000 });
  });
});
