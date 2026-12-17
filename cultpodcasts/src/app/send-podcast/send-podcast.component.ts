import { HttpClient, HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import { Component, ChangeDetectionStrategy, OnDestroy, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDialog, MatDialogRef, MatDialogModule } from '@angular/material/dialog';
import { Share } from '../share.interface';
import { ShareMode } from "../share-mode.enum";
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { environment } from './../../environments/environment';
import { firstValueFrom } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { SubmitDialogResponse } from '../submit-dialog-response.interface';
import { SubmitUrlOriginResponse } from "../submit-url-origin-response.interface";
import { parseSubmittablePodcastUrl } from '../podcast-url-matcher';
import { resolveSubmitNameConflict } from '../submit-series-conflict';
import { SubmitSeriesResolveService } from '../submit-series-resolve.service';
import { submitEpisodePostBody, submitParentPostBody } from '../submit-series.util';
import { UnsupportedLanguagePrompt } from '../unsupported-language-dialog/unsupported-language-dialog.component';
import { AmbiguousIdentityPrompt } from '../ambiguous-identity-dialog/ambiguous-identity-dialog.component';
import { ServiceLinkConflictPrompt } from '../service-link-conflict-dialog/service-link-conflict-dialog.component';
import {
  promptAmbiguousIdentity,
  promptServiceLinkConflict,
  promptUnsupportedLanguage
} from '../submit-language-identity-prompts';
import { GENERIC_SUBMIT_URL_ERROR, submitUrlErrorDisplay } from '../submit-url-rejection';
import { sendingBusyTitle } from '../content-kind-label';
import { TabBusyIndicatorService } from '../tab-busy-indicator.service';
import { StagedSubmissionLauncher } from '../staged-submission-launcher.service';
import type { StagedSubmitAcknowledgement } from '../staged-submission.interface';
import { isStagedAcknowledgement, stagedSubmitHeaders } from '../staged-submission.util';

@Component({
  selector: 'app-send-podcast',
  templateUrl: './send-podcast.component.html',
  styleUrls: ['./send-podcast.component.sass'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, MatProgressSpinnerModule, MatButtonModule]
})

export class SendPodcastComponent implements OnDestroy {
  submitted = false;
  /** "Sending" until prepare/submit (or an identity classifier) names the catalogue kind. */
  readonly busyTitle = signal('Sending');
  readonly isSending = signal(false);
  readonly urlShareError = signal(false);
  readonly urlTextError = signal(false);
  readonly unknownError = signal(false);
  readonly submitError = signal(false);
  /** Shown when submitError is set — server rejection message or generic fallback. */
  readonly submitErrorMessage = signal(GENERIC_SUBMIT_URL_ERROR);
  readonly conflictDismissed = signal(false);
  readonly shareUrl = signal<URL | undefined>(undefined);
  originResponse: SubmitUrlOriginResponse | undefined;
  /** Set when the server staged the link (`{ staged }`, RPP #1211) instead of writing it. */
  private stagedAcknowledgement: StagedSubmitAcknowledgement | undefined;

  private auth = inject(AuthServiceWrapper);
  private readonly dialog = inject(MatDialog);
  private readonly seriesResolve = inject(SubmitSeriesResolveService);
  private readonly tabBusy = inject(TabBusyIndicatorService);
  private readonly stagedLauncher = inject(StagedSubmissionLauncher);
  /**
   * True while this dialog owns a {@link TabBusyIndicatorService} hold.
   * Same pattern as `bindTabBusy`'s `holding` — never `stop()` unless we `start()`'d,
   * so close/destroy cannot steal another surface's hold (#730 / PR #732 P1).
   */
  private holdingTabBusy = false;
  private readonly isAuthenticated = toSignal(this.auth.authService.isAuthenticated$, { initialValue: false });
  private readonly authRoles = toSignal(this.auth.roles, { initialValue: [] as string[] });

  constructor(
    private http: HttpClient,
    private dialogRef: MatDialogRef<SendPodcastComponent, SubmitDialogResponse>) {
  }

  ngOnDestroy(): void {
    this.releaseTabBusyHold();
  }

  /**
   * Same dialog: once a catalogue kind is known, replace "Sending" with
   * "Sending Podcast" / "Sending Film" / "Sending News" / "Sending TV".
   * Unknown values leave the current title alone. Re-entry from `beginBusy` does not clear it.
   */
  public noteContentKind(kind: string | null | undefined) {
    const title = sendingBusyTitle(kind);
    if (title !== 'Sending') {
      this.busyTitle.set(title);
    }
  }

  /**
   * Spinner / disableClose busy. Toolbar may call this before `prepare` (lookup on
   * general drop/share). `submit()` always calls it again for POST so POST owns busy
   * when there is no prepare — re-entry is intentional (resets error flags).
   * Does not reset `busyTitle`; a kind learned during prepare stays visible through POST.
   * Also starts the shared tab favicon busy indicator (#730).
   */
  public beginBusy() {
    this.isSending.set(true);
    // Re-entry while already holding must not nest another tab-busy hold (#730 refcount).
    if (!this.holdingTabBusy) {
      this.tabBusy.start();
      this.holdingTabBusy = true;
    }
    this.urlShareError.set(false);
    this.urlTextError.set(false);
    this.unknownError.set(false);
    this.submitError.set(false);
    this.submitErrorMessage.set(GENERIC_SUBMIT_URL_ERROR);
    this.conflictDismissed.set(false);
  }

  public markSubmitError(message?: string) {
    this.endBusy();
    this.submitErrorMessage.set(message?.trim() || GENERIC_SUBMIT_URL_ERROR);
    this.submitError.set(true);
  }

  close() {
    this.releaseTabBusyHold();
    this.dialogRef.close({
      submitted: this.submitted,
      originResponse: this.originResponse,
      ...(this.stagedAcknowledgement ? { staged: this.stagedAcknowledgement } : {})
    });
  }

  /**
   * Hide in-page spinner and release this dialog's tab-busy hold (success, error, or cancel).
   * No-op for the favicon when this surface never held / already released.
   */
  private endBusy(notify?: { title: string; body?: string }) {
    this.isSending.set(false);
    if (!this.holdingTabBusy) {
      return;
    }
    this.holdingTabBusy = false;
    this.tabBusy.stop(
      notify
        ? { notify: true, title: notify.title, body: notify.body }
        : undefined
    );
  }

  /** Release our hold only — never `stop()` if we never acquired one. */
  private releaseTabBusyHold(): void {
    if (!this.holdingTabBusy) {
      return;
    }
    this.holdingTabBusy = false;
    this.tabBusy.stop();
  }

  public async submit(data: Share) {
    const url = parseSubmittablePodcastUrl(data.url.toString());

    if (url) {
      this.beginBusy();
      const body = data.parent
        ? submitParentPostBody(url, data.parent)
        : submitEpisodePostBody(url, { podcastId: data.podcastId, podcastName: data.podcastName });
      let headers: HttpHeaders = new HttpHeaders();
      if (this.isAuthenticated() || localStorage.getItem("hasLoggedIn")) {
        let token: string | undefined;
        try {
          token = await firstValueFrom(this.auth.authService.getAccessTokenSilently({
            authorizationParams: {
              audience: `https://api.cultpodcasts.com/`,
              scope: this.authRoles().includes('Curator') ? 'curate' : 'submit'
            }
          }));
        } catch (e) {
          console.error(e);
        }
        if (token) {
          headers = headers.set("Authorization", "Bearer " + token);
          // Opt in to staging (RPP #1813). With the server flag off the response is the pre-staging one.
          for (const [name, value] of Object.entries(stagedSubmitHeaders())) {
            headers = headers.set(name, value);
          }
        }
      }

      try {
        let submitBody: Record<string, unknown> = { ...body as object };
        let resp = await this.postSubmit(submitBody, headers);
        // RPP #1122 / #1416 SubmitUrlService: one gate per 200 (language, identity, service-link conflict).
        // Loop so a body that still carries a decision after another answer, or several on one body, is handled.
        const maxGatePosts = 4;
        for (let gate = 0; gate < maxGatePosts; gate++) {
          this.noteContentKind(contentKindFromSubmitBody(resp.body));
          if (resp.status != 200) {
            break;
          }
          if (resp.body?.languageDecision) {
            const answer = await promptUnsupportedLanguage(
              this.dialog, resp.body.languageDecision as UnsupportedLanguagePrompt);
            if (answer !== 'add' && answer !== 'continue') {
              this.endBusy();
              return;
            }
            submitBody = { ...submitBody, languageDecision: answer };
            resp = await this.postSubmit(submitBody, headers);
            continue;
          }
          if (resp.body?.identityDecision) {
            const identity = await promptAmbiguousIdentity(
              this.dialog, resp.body.identityDecision as AmbiguousIdentityPrompt);
            if (!identity || identity.decision === 'cancel') {
              this.endBusy();
              return;
            }
            submitBody = {
              ...submitBody,
              identityDecision: identity.decision,
              ...(identity.decision === 'select' ? { selectedIdentityKey: identity.key } : {})
            };
            resp = await this.postSubmit(submitBody, headers);
            continue;
          }
          if (resp.body?.serviceLinkConflict) {
            const conflict = resp.body.serviceLinkConflict as ServiceLinkConflictPrompt;
            const decision = await promptServiceLinkConflict(this.dialog, conflict);
            if (decision !== 'overwrite' && decision !== 'create-new') {
              this.endBusy();
              return;
            }
            // RPP #1484: drop an episode id left from an earlier overwrite answer, so create-new never carries it.
            const withoutEpisodeId: Record<string, unknown> = { ...submitBody };
            delete withoutEpisodeId['serviceLinkConflictEpisodeId'];
            submitBody = {
              ...withoutEpisodeId,
              serviceLinkConflictDecision: decision,
              // Overwrite is only applied to the episode the curator was shown; otherwise the API asks again.
              ...(decision === 'overwrite' ? { serviceLinkConflictEpisodeId: conflict.episodeId } : {})
            };
            resp = await this.postSubmit(submitBody, headers);
            continue;
          }
          break;
        }
        this.finishSubmit(resp);
      } catch (error) {
        if (error instanceof HttpErrorResponse) {
          this.noteContentKind(contentKindFromSubmitBody(error.error));
        }
        if (!data.parent && !data.podcastId && error instanceof HttpErrorResponse && error.status === 409) {
          this.endBusy();
          const conflict = await resolveSubmitNameConflict(
            this.seriesResolve,
            this.dialog,
            error,
            data.podcastName
          );
          if (conflict.kind === 'cancelled') {
            this.conflictDismissed.set(true);
            return;
          }
          if (conflict.kind === 'selection' && conflict.selection.podcastId) {
            await this.submit({
              ...data,
              podcastId: conflict.selection.podcastId,
              podcastName: conflict.selection.podcastName
            });
            return;
          }
        }
        this.endBusy();
        this.submitErrorMessage.set(submitUrlErrorDisplay(error));
        this.submitError.set(true);
      }
      return;
    }

    if (data.shareMode == ShareMode.Share) {
      this.urlShareError.set(true);
      this.shareUrl.set(data.url);
    } else if (data.shareMode == ShareMode.Text) {
      this.urlTextError.set(true);
      this.shareUrl.set(data.url);
    } else {
      this.unknownError.set(true);
    }
  }

  private postSubmit(body: object, headers: HttpHeaders) {
    return firstValueFrom<HttpResponse<any>>(this.http.post(
      new URL("/submit", environment.api).toString(),
      body,
      { headers: headers, observe: 'response' }));
  }

  private finishSubmit(resp: HttpResponse<any>) {
    if (resp.status == 200 && isStagedAcknowledgement(resp.body)) {
      // Staged: nothing is in the catalogue yet, so this is not "submitted". A Curator confirms the kind and parent
      // in the Add dialog; anyone else is told it awaits review.
      const acknowledgement = resp.body;
      this.stagedAcknowledgement = acknowledgement;
      this.endBusy();
      this.close();
      void this.stagedLauncher.afterStagedSubmit(acknowledgement, this.authRoles().includes('Curator'));
      return;
    }
    if (resp.status == 200 &&
      !resp.body?.languageDecision &&
      !resp.body?.identityDecision &&
      !resp.body?.serviceLinkConflict &&
      !resp.body?.cancelled) {
      this.submitted = true;
      if (resp.headers.get('X-Origin')) {
        this.originResponse = resp.body;
      }
      // Clear favicon busy + optional Notification if permission already granted (#730).
      this.endBusy({
        title: 'URL submitted',
        body: 'Cult Podcasts finished submitting the URL.'
      });
    } else {
      // Leftover language/identity/service-link gate after the capped loop, cancelled, or non-200 — not success.
      this.submitError.set(true);
      this.endBusy();
    }
    this.close();
  }
}

/** Catalogue kind on a submit body: top-level, `success.contentKind`, or identity classifier `target`. */
function contentKindFromSubmitBody(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') {
    return undefined;
  }
  const record = body as Record<string, unknown>;
  const direct = stringField(record['contentKind']);
  if (direct) {
    return direct;
  }
  const success = record['success'];
  if (success && typeof success === 'object') {
    const nested = stringField((success as Record<string, unknown>)['contentKind']);
    if (nested) {
      return nested;
    }
  }
  const identity = record['identityDecision'];
  if (identity && typeof identity === 'object') {
    return stringField((identity as Record<string, unknown>)['target']);
  }
  return undefined;
}

function stringField(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}
