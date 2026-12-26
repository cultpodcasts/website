import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { ExternalIdPasteDirective } from './external-id-paste.directive';

@Component({
  imports: [ReactiveFormsModule, FormsModule, ExternalIdPasteDirective],
  template: `
    <input class="reactive" [formControl]="control" appExternalIdPaste="imdb">
    <input class="model" [(ngModel)]="tmdb" appExternalIdPaste="tmdbTv">
    <input class="off" [formControl]="off" [appExternalIdPaste]="null">
  `
})
class HostComponent {
  readonly control = new FormControl('', { nonNullable: true });
  readonly off = new FormControl('', { nonNullable: true });
  tmdb = '';
}

describe('ExternalIdPasteDirective', () => {
  async function create() {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const field = (name: string) => fixture.nativeElement.querySelector(`input.${name}`) as HTMLInputElement;
    return { host: fixture.componentInstance, field };
  }

  function paste(target: HTMLInputElement, text: string): Event {
    const event = new Event('paste', { cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } });
    target.dispatchEvent(event);
    return event;
  }

  it('puts the id from a pasted URL into a form control and an ngModel', async () => {
    const { host, field } = await create();

    expect(paste(field('reactive'), 'https://www.imdb.com/title/tt7580972/').defaultPrevented).toBe(true);
    paste(field('model'), 'https://www.themoviedb.org/tv/34-synthetic-show');

    expect(host.control.value).toBe('tt7580972');
    expect(host.control.dirty).toBe(true);
    expect(host.tmdb).toBe('34');
  });

  it('leaves plain ids, other URLs and switched-off fields to the browser', async () => {
    const { host, field } = await create();

    expect(paste(field('reactive'), 'tt7580972').defaultPrevented).toBe(false);
    expect(paste(field('model'), 'https://www.themoviedb.org/movie/12').defaultPrevented).toBe(false);
    expect(paste(field('off'), 'https://www.imdb.com/title/tt7580972/').defaultPrevented).toBe(false);
    expect(host.control.value).toBe('');
  });

  it('reads a URL that was typed or dropped when the field is left', async () => {
    const { host, field } = await create();
    const input = field('reactive');
    input.value = 'https://www.imdb.com/title/tt7580972/';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('change'));

    expect(host.control.value).toBe('tt7580972');
  });
});
