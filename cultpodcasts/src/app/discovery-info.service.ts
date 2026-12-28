import { Injectable, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AuthServiceWrapper } from './auth-service-wrapper.class';
import { firstValueFrom, ReplaySubject, Subscription } from 'rxjs';
import { DOCUMENT } from '@angular/common';
import { everyWhileVisible } from './every-while-visible';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { environment } from './..//environments/environment';
import { DiscoveryInfo } from './discovery-info.interface';

const interval = 60000;

@Injectable({
  providedIn: 'root'
})
export class DiscoveryInfoService {
  public discoveryInfo: ReplaySubject<DiscoveryInfo> = new ReplaySubject<DiscoveryInfo>(1);
  private timer: Subscription | undefined;
  private currentDiscoveryInfo: DiscoveryInfo | undefined;

  private readonly auth = inject(AuthServiceWrapper);
  private readonly http = inject(HttpClient);
  private readonly document = inject(DOCUMENT);
  /** Curator roles drive whether the poll loop calls the API. */
  private readonly roles = toSignal(this.auth.roles, { initialValue: [] as string[] });

  constructor() {
    this.auth.roles.subscribe(() => {
      this.getDiscoveryInfo();
    });
  }

  getDiscoveryInfo() {
    if (this.timer) {
      this.timer.unsubscribe();
    }
    this.timer = everyWhileVisible(this.document, interval).subscribe(() => {
      if (this.roles().includes("Curator")) {
        var token = firstValueFrom(this.auth.authService.getAccessTokenSilently({
          authorizationParams: {
            audience: `https://api.cultpodcasts.com/`,
            scope: 'curate'
          }
        }));
        token.then(_token => {
          let headers: HttpHeaders = new HttpHeaders();
          headers = headers.set("Authorization", "Bearer " + _token);
          const endpoint = new URL("/discovery-info", environment.api).toString();
          this.http.get<DiscoveryInfo>(endpoint, { headers: headers })
            .subscribe({
              next: resp => {
                if (!this.same(this.currentDiscoveryInfo, resp)) {
                  this.currentDiscoveryInfo = resp;
                  this.discoveryInfo.next(this.currentDiscoveryInfo);
                }
              },
              error: e => {
                console.error(e);
              }
            })
        }).catch(e => {
          // Expected until re-login after refresh-token / scope config changes,
          // or when Firefox blocks iframe silent auth.
          const code = e?.error ?? e?.message;
          if (
            code !== 'login_required' &&
            code !== 'Login required' &&
            code !== 'missing_refresh_token' &&
            !String(e?.message ?? '').startsWith('Missing Refresh Token')
          ) {
            console.error(e);
          }
        });
      }
    });
  }

  same(a: DiscoveryInfo | undefined, b: DiscoveryInfo): boolean {
    return a?.documentCount === b?.documentCount &&
      a.numberOfResults === b.numberOfResults &&
      a.discoveryBegan?.getTime() === b.discoveryBegan?.getTime();
  }
}
