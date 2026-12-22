import { PLATFORM_ID, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, GuardResult, MaybeAsync, Router, RouterStateSnapshot } from '@angular/router';
import { BehaviorSubject, firstValueFrom, isObservable } from 'rxjs';
import { vi } from 'vitest';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { hasRoleGuard } from '../has-role.guard';
import { routes } from '../app.routes';

/** The elimination terms page is admin only (website #811): a curator, supervisor or submitter must not reach it. */
describe('elimination-terms route', () => {
  const route = routes.find(r => r.path === 'elimination-terms');
  let navigate: ReturnType<typeof vi.fn>;

  async function canActivateAs(roles: string[]): Promise<GuardResult> {
    navigate = vi.fn().mockResolvedValue(true);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: AuthServiceWrapper,
          useValue: {
            authService: {
              isLoading$: new BehaviorSubject(false),
              user$: new BehaviorSubject({ 'https://api.cultpodcasts.com/roles': roles })
            }
          }
        },
        { provide: Router, useValue: { navigate } }
      ]
    });
    const snapshot = { data: route!.data } as unknown as ActivatedRouteSnapshot;
    const guards = route!.canActivate!;
    expect(guards).toEqual([hasRoleGuard]);
    const result: MaybeAsync<GuardResult> = TestBed.runInInjectionContext(() => hasRoleGuard(snapshot, {} as RouterStateSnapshot));
    return isObservable(result) ? firstValueFrom(result) : await result;
  }

  it('is registered behind the role guard with only the Admin role', () => {
    expect(route).toBeDefined();
    expect(route!.data!['roles']).toEqual(['Admin']);
  });

  it('lets an admin in', async () => {
    expect(await canActivateAs(['Admin'])).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each([['Curator'], ['SupervisedCurator'], ['Supervisor'], ['Submitter'], ['Curator', 'Supervisor'], []])(
    'sends a non-admin (%s) to /unauthorised',
    async (...roles) => {
      expect(await canActivateAs(roles)).toBe(false);
      expect(navigate).toHaveBeenCalledWith(['/unauthorised']);
    }
  );
});
