import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { bindTabBusy } from './bind-tab-busy';
import { TabBusyIndicatorService } from './tab-busy-indicator.service';

@Component({
  template: '',
  changeDetection: ChangeDetectionStrategy.OnPush
})
class HostComponent {
  readonly busy = signal(false);

  constructor() {
    bindTabBusy(this.busy);
  }
}

describe('bindTabBusy', () => {
  let tabBusy: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    tabBusy = { start: vi.fn(), stop: vi.fn() };
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: TabBusyIndicatorService, useValue: tabBusy }
      ]
    });
  });

  it('starts when the signal becomes true and stops when it becomes false', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    expect(tabBusy.start).not.toHaveBeenCalled();

    fixture.componentInstance.busy.set(true);
    fixture.detectChanges();
    expect(tabBusy.start).toHaveBeenCalledTimes(1);

    fixture.componentInstance.busy.set(false);
    fixture.detectChanges();
    expect(tabBusy.stop).toHaveBeenCalledTimes(1);
  });

  it('stops on destroy if still holding', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.busy.set(true);
    fixture.detectChanges();
    expect(tabBusy.start).toHaveBeenCalledTimes(1);

    fixture.destroy();
    expect(tabBusy.stop).toHaveBeenCalled();
  });
});
