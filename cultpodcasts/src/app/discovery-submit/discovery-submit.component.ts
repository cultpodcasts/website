import { HttpClient, HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import { DISCOVERY_SUBMIT_SCOPE, describeSubmissionError } from '../discovery-supervision/discovery-supervision';
import { DiscoverySubmissionHeld } from '../discovery-supervision/discovery-supervision.models';
import { Component, ChangeDetectionStrategy, computed, signal } from '@angular/core';
import { MatDialog, MatDialogRef, MatDialogModule } from '@angular/material/dialog';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { DiscoverySubmit } from '../discovery-submit.interface';
import { firstValueFrom } from 'rxjs';
import { environment } from 'src/environments/environment';
import { SubmitDiscoveryResponse } from '../submit-discovery-response.interface';
import { SubmitDiscoveryState } from '../submit-discovery-state.interface';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { DiscoveryInfoService } from '../discovery-info.service';
import { UnsupportedLanguageAnswer } from '../unsupported-language-dialog/unsupported-language-dialog.component';
import {
  promptAmbiguousIdentities,
  promptDiscoveryKinds,
  promptUnsupportedLanguages
} from '../submit-language-identity-prompts';
import {
  DiscoverySubmitOutcomeItem,
  DiscoverySubmitOutcomeResponse,
  DiscoverySubmitOutcomeState
} from '../discovery-submit-outcome.interface';
import { bindTabBusy } from '../bind-tab-busy';
import { stagedDiscoveryIds } from '../pending-submissions.util';

@Component({
  selector: 'app-discovery-submit',
  templateUrl: './discovery-submit.component.html',
  styleUrls: ['./discovery-submit.component.sass'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, MatProgressSpinnerModule, MatButtonModule]
})

export class DiscoverySubmitComponent {
  isSending = signal(false);

  submitState = signal<SubmitDiscoveryState>({
    hasErrors: false,
    erroredItems: [],
    allErrored: false,
    endpointError: false
  });

  reconciledSubmitted = computed(() =>
    (this.submitState().reconciledOutcomes ?? []).filter(x =>
      x.state === DiscoverySubmitOutcomeState.Accepted));
  reconciledErrored = computed(() =>
    (this.submitState().reconciledOutcomes ?? []).filter(x =>
      x.state === DiscoverySubmitOutcomeState.AcceptError));
  reconciledRejected = computed(() =>
    (this.submitState().reconciledOutcomes ?? []).filter(x =>
      x.state === DiscoverySubmitOutcomeState.Rejected));
  reconciledPending = computed(() =>
    (this.submitState().reconciledOutcomes ?? []).filter(x =>
      x.state === DiscoverySubmitOutcomeState.Pending
      || x.state === DiscoverySubmitOutcomeState.Unknown));

  constructor(
    private http: HttpClient,
    private dialogRef: MatDialogRef<DiscoverySubmitComponent, SubmitDiscoveryState>,
    private auth: AuthServiceWrapper,
    private discoveryInfoSvc: DiscoveryInfoService,
    private dialog: MatDialog) {
    bindTabBusy(this.isSending);
  }

  public async submit(data: DiscoverySubmit) {
    let headers: HttpHeaders | undefined;
    let resultIds = data.resultIds;
    const suggestions = data.subjectSuggestions?.length ? { subjectSuggestions: data.subjectSuggestions } : {};
    try {
      var token = await firstValueFrom(this.auth.authService.getAccessTokenSilently({
        authorizationParams: {
          audience: `https://api.cultpodcasts.com/`,
          scope: DISCOVERY_SUBMIT_SCOPE
        }
      }));
      if (token === "") {
        throw new Error("Unable to get access-token");
      }
      headers = new HttpHeaders().set("Authorization", "Bearer " + token);
      const endpoint = new URL("/discovery-curation", environment.api).toString();
      this.isSending.set(true);
      let languageDecisions: Record<string, UnsupportedLanguageAnswer> | undefined;
      // A film picked in the queue, or "Keep as podcast", is a kind decision made up front (RPP #2058, website#941),
      // so the server does not ask it again.
      let kindDecisions: Record<string, 'select' | 'continue'> | undefined;
      let selectedKindKeys: Record<string, string> | undefined;
      const films = Object.entries(data.filmIds ?? {}).filter(([resultId]) => data.resultIds.includes(resultId));
      if (films.length > 0) {
        kindDecisions = Object.fromEntries(films.map(([resultId]) => [resultId, 'select' as const]));
        selectedKindKeys = Object.fromEntries(films.map(([resultId, filmId]) => [resultId, `catalogue:film:${filmId}`]));
      }
      const kept = (data.keptIds ?? []).filter(resultId => data.resultIds.includes(resultId));
      if (kept.length > 0) {
        kindDecisions = { ...kindDecisions, ...Object.fromEntries(kept.map(resultId => [resultId, 'continue' as const])) };
      }
      const filmFields = kindDecisions ? { kindDecisions, ...(selectedKindKeys ? { selectedKindKeys } : {}) } : {};
      let identityDecisions: Record<string, 'select' | 'continue'> | undefined;
      let selectedIdentityKeys: Record<string, string> | undefined;
      var resp = await firstValueFrom<HttpResponse<SubmitDiscoveryResponse | DiscoverySubmissionHeld>>(
        this.http.post<SubmitDiscoveryResponse | DiscoverySubmissionHeld>(
          endpoint,
          { ids: data.documentIds, resultIds, ...filmFields, ...suggestions },
          { headers: headers, observe: "response" }
        ));
      if (resp.status === 200) {
        const prompted = resp.body as SubmitDiscoveryResponse | null;
        const required = prompted?.languageDecisionsRequired ?? [];
        if (required.length > 0) {
          const language = await promptUnsupportedLanguages(this.dialog, required, resultIds);
          resultIds = language.idsToCreate;
          if (resultIds.length === 0) {
            this.isSending.set(false);
            return;
          }
          languageDecisions = language.languageDecisions;
          resp = await firstValueFrom<HttpResponse<SubmitDiscoveryResponse | DiscoverySubmissionHeld>>(
            this.http.post<SubmitDiscoveryResponse | DiscoverySubmissionHeld>(
              endpoint,
              { ids: data.documentIds, resultIds, languageDecisions, ...filmFields, ...suggestions },
              { headers: headers, observe: "response" }
            ));
        }
      }
      if (resp.status === 200) {
        const prompted = resp.body as SubmitDiscoveryResponse | null;
        const required = prompted?.kindDecisionsRequired ?? [];
        if (required.length > 0) {
          const kind = await promptDiscoveryKinds(this.dialog, required, resultIds);
          resultIds = kind.idsToCreate;
          if (resultIds.length === 0) {
            this.isSending.set(false);
            return;
          }
          kindDecisions = { ...kindDecisions, ...kind.kindDecisions };
          selectedKindKeys = { ...selectedKindKeys, ...kind.selectedKindKeys };
          resp = await firstValueFrom<HttpResponse<SubmitDiscoveryResponse | DiscoverySubmissionHeld>>(
            this.http.post<SubmitDiscoveryResponse | DiscoverySubmissionHeld>(
              endpoint,
              {
                ids: data.documentIds,
                resultIds,
                ...suggestions,
                ...(languageDecisions ? { languageDecisions } : {}),
                kindDecisions,
                ...(selectedKindKeys && Object.keys(selectedKindKeys).length > 0 ? { selectedKindKeys } : {})
              },
              { headers: headers, observe: "response" }
            ));
        }
      }
      if (resp.status === 200) {
        const prompted = resp.body as SubmitDiscoveryResponse | null;
        const required = prompted?.identityDecisionsRequired ?? [];
        if (required.length > 0) {
          const identity = await promptAmbiguousIdentities(this.dialog, required, resultIds);
          resultIds = identity.idsToCreate;
          if (resultIds.length === 0) {
            this.isSending.set(false);
            return;
          }
          identityDecisions = identity.identityDecisions;
          selectedIdentityKeys = identity.selectedIdentityKeys;
          resp = await firstValueFrom<HttpResponse<SubmitDiscoveryResponse | DiscoverySubmissionHeld>>(
            this.http.post<SubmitDiscoveryResponse | DiscoverySubmissionHeld>(
              endpoint,
              {
                ids: data.documentIds,
                resultIds,
                ...suggestions,
                ...(languageDecisions ? { languageDecisions } : {}),
                ...(kindDecisions ? { kindDecisions } : {}),
                ...(selectedKindKeys && Object.keys(selectedKindKeys).length > 0 ? { selectedKindKeys } : {}),
                identityDecisions,
                ...(Object.keys(selectedIdentityKeys).length > 0 ? { selectedIdentityKeys } : {})
              },
              { headers: headers, observe: "response" }
            ));
        }
      }
      if (resp.status === 202) {
        // Supervised curator: held for supervisor review; nothing was ingested.
        const held = resp.body as DiscoverySubmissionHeld | null;
        this.isSending.set(false);
        this.submitState.update(s => ({ ...s, heldSubmissionId: held?.submissionId ?? '' }));
        this.discoveryInfoSvc.getDiscoveryInfo();
        this.close();
      } else if (resp.status === 200) {
        this.isSending.set(false);
        const body = resp.body as SubmitDiscoveryResponse | null;
        const podcastEpisodeIds = (body?.results ?? [])
          .filter(x => x.podcastId != null && x.episodeId != null)
          .map(x => `${x.podcastId!}/${x.episodeId!}`);
        const uniquePodcastEpisodeIds = [...new Set(podcastEpisodeIds)];
        if (body?.errorsOccurred) {
          const erroredItems = body.results.filter(x => x.message == "Error").map(x => x.discoveryItemId);
          const containsAll = (arr1: string[], arr2: string[]) => arr2.every(arr2Item => arr1.includes(arr2Item))
          const sameMembers = (arr1: string[], arr2: string[]) => containsAll(arr1, arr2) && containsAll(arr2, arr1);
          const allErrored = sameMembers(erroredItems, data.resultIds);
          this.submitState.update(s => ({
            ...s,
            episodeIds: uniquePodcastEpisodeIds,
            stagedSubmissionIds: stagedDiscoveryIds(body?.results),
            hasErrors: true,
            erroredItems,
            allErrored
          }));
        } else {
          this.submitState.update(s => ({
            ...s,
            episodeIds: uniquePodcastEpisodeIds,
            stagedSubmissionIds: stagedDiscoveryIds(body?.results)
          }));
          this.discoveryInfoSvc.getDiscoveryInfo();
          this.close();
        }
      } else {
        // Unexpected 2xx (HttpClient rejects non-2xx into catch). Treat as endpoint error.
        this.isSending.set(false);
        this.submitState.update(s => ({
          ...s,
          endpointError: true,
          errorMessage: describeSubmissionError({ status: resp.status, error: resp.body })
        }));
      }
    } catch (error) {
      this.isSending.set(false);
      const status = error instanceof HttpErrorResponse ? error.status : 0;
      // 4xx are definitive. 5xx / network (0) may mean Azure finished after the edge dropped.
      if (status > 0 && status < 500) {
        this.submitState.update(s => ({
          ...s,
          endpointError: true,
          errorMessage: describeSubmissionError(error)
        }));
        return;
      }
      await this.reconcileAfterEndpointError(
        data.documentIds,
        resultIds,
        headers,
        describeSubmissionError(error));
    }
  }

  private async reconcileAfterEndpointError(
    documentIds: string[],
    resultIds: string[],
    headers: HttpHeaders | undefined,
    errorMessage: string
  ) {
    if (!headers || documentIds.length === 0 || resultIds.length === 0) {
      this.submitState.update(s => ({ ...s, endpointError: true, errorMessage }));
      return;
    }
    try {
      const outcomeUrl = new URL('/discovery-curation/submit-outcome', environment.api).toString();
      const outcome = await firstValueFrom(
        this.http.post<DiscoverySubmitOutcomeResponse>(
          outcomeUrl,
          { ids: documentIds, resultIds },
          { headers }
        ));
      const results = outcome?.results ?? [];
      const episodeIds = results
        .filter((x): x is DiscoverySubmitOutcomeItem & { podcastId: string; episodeId: string } =>
          x.state === DiscoverySubmitOutcomeState.Accepted && !!x.podcastId && !!x.episodeId)
        .map(x => `${x.podcastId}/${x.episodeId}`);
      const accepted = results.filter(x => x.state === DiscoverySubmitOutcomeState.Accepted);
      const errored = results.filter(x => x.state === DiscoverySubmitOutcomeState.AcceptError);
      // Any non-empty stamp set is useful — including all-Pending/Rejected when Azure never finished.
      if (results.length > 0) {
        this.submitState.update(s => ({
          ...s,
          endpointError: true,
          errorMessage,
          reconciledOutcomes: results,
          episodeIds,
          stagedSubmissionIds: stagedDiscoveryIds(results),
          hasErrors: errored.length > 0,
          erroredItems: errored.map(x => x.discoveryItemId),
          allErrored: accepted.length === 0 && errored.length === resultIds.length
        }));
        if (accepted.length > 0) {
          this.discoveryInfoSvc.getDiscoveryInfo();
        }
        return;
      }
    } catch {
      /* fall through to generic error */
    }
    this.submitState.update(s => ({ ...s, endpointError: true, errorMessage }));
  }

  close() {
    this.dialogRef.close(this.submitState());
  }
}
