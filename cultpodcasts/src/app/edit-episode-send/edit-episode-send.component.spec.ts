import { HttpResponse } from '@angular/common/http';
import { MatDialogRef } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { CurationSubmitService } from '../curation-submit.service';
import { EditEpisodeSendComponent } from './edit-episode-send.component';

describe('EditEpisodeSendComponent', () => {
  const podcastId = '3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
  const episodeId = '7e6d5c4b-3a29-4180-9f8e-7d6c5b4a3921';

  function failWith(error: unknown) {
    const component = new EditEpisodeSendComponent(
      { close: vi.fn() } as unknown as MatDialogRef<EditEpisodeSendComponent>,
      { patchEpisode: vi.fn(() => throwError(() => error)) } as unknown as CurationSubmitService);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    component.submit(podcastId, episodeId, { approvalDecision: 'Approve' });
    return component;
  }

  it("shows the API's 400 message, e.g. a split-off approval rule (RPP #1484)", () => {
    const component = failWith({ status: 400, error: { message: 'A rejected split-off stays removed.' } });

    expect(component.sendError()).toBe(true);
    expect(component.errorMessage()).toBe('A rejected split-off stays removed.');
  });

  it('shows the close-and-reopen message when the episode PATCH returns 409 for an unexpected YouTube id', () => {
    const component = failWith({
      status: 409,
      error: { unexpectedAdditionalYouTubeIds: ['VCRf_qazO9s'] }
    });

    expect(component.sendError()).toBe(true);
    expect(component.errorMessage()).toContain('added to this episode');
  });

  it('keeps only the generic error for other failures', () => {
    const component = failWith({ status: 500, error: { message: 'boom' } });

    expect(component.sendError()).toBe(true);
    expect(component.errorMessage()).toBeNull();
  });
});

describe('EditEpisodeSendComponent answer', () => {
  it('hands back the 202 body, not the HTTP response, so its flags are read (website#885)', () => {
    const close = vi.fn();
    const body = { noChange: true, tweetDeleted: null };
    const component = new EditEpisodeSendComponent(
      { close } as unknown as MatDialogRef<EditEpisodeSendComponent>,
      { patchEpisode: vi.fn(() => of(new HttpResponse({ status: 202, body }))) } as unknown as CurationSubmitService);

    component.submit('p', 'e', { title: 'x' });

    expect(close).toHaveBeenCalledWith({ updated: true, response: body });
  });
});
