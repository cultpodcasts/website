import { Directive, ElementRef, inject, input } from '@angular/core';
import { ExternalIdKind, externalIdFromUrl } from './film-external-id.util';

/**
 * Turns a pasted (or dropped / typed, on leaving the field) IMDb or TMDB URL into the id the field holds. It writes
 * the input and raises `input`, so the form control or model updates as if the id had been typed. Anything else is
 * left for the field's own validation.
 */
@Directive({
  selector: 'input[appExternalIdPaste]',
  host: {
    '(paste)': 'onPaste($event)',
    '(change)': 'onChange()'
  }
})
export class ExternalIdPasteDirective {
  /** Null turns it off (a field whose ids have no URL of their own). */
  readonly appExternalIdPaste = input.required<ExternalIdKind | null>();

  private readonly element = inject<ElementRef<HTMLInputElement>>(ElementRef);

  onPaste(event: ClipboardEvent): void {
    if (this.write(event.clipboardData?.getData('text') ?? '')) {
      event.preventDefault();
    }
  }

  onChange(): void {
    this.write(this.element.nativeElement.value);
  }

  private write(text: string): boolean {
    const kind = this.appExternalIdPaste();
    const target = this.element.nativeElement;
    const id = kind && !target.readOnly && !target.disabled ? externalIdFromUrl(text, kind) : null;
    if (!id) {
      return false;
    }
    target.value = id;
    target.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
}
