import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { DiscoveryInfoService } from '../discovery-info.service';
import { environment } from '../../environments/environment';
import { DiscoverySubmitComponent } from './discovery-submit.component';
import { TabBusyIndicatorService } from '../tab-busy-indicator.service';

describe('DiscoverySubmitComponent tab busy favicon', () => {
  let http: HttpTestingController;
  let tabBusy: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    tabBusy = { start: vi.fn(), stop: vi.fn() };
    TestBed.configureTestingModule({
      imports: [DiscoverySubmitComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
        { provide: MatDialog, useValue: {} },
        {
          provide: AuthServiceWrapper,
          useValue: {
            authService: { getAccessTokenSilently: () => of('token') }
          }
        },
        { provide: DiscoveryInfoService, useValue: { getDiscoveryInfo: vi.fn() } },
        { provide: TabBusyIndicatorService, useValue: tabBusy }
      ]
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('starts tab busy while discovery submit is sending and stops when the request finishes', async () => {
    const fixture = TestBed.createComponent(DiscoverySubmitComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const done = component.submit({
      documentIds: ['doc-1'],
      resultIds: ['res-1']
    });
    await vi.waitFor(() => expect(tabBusy.start).toHaveBeenCalled());
    expect(component.isSending()).toBe(true);

    const req = http.expectOne(new URL('/discovery-curation', environment.api).toString());
    req.flush({ results: [] }, { status: 200, statusText: 'OK' });
    await done;
    fixture.detectChanges();

    expect(component.isSending()).toBe(false);
    expect(tabBusy.stop).toHaveBeenCalled();
  });
});
