import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReplaySubject } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { CatalogueParentDto } from '../catalogue-parent.interface';
import { catalogueParentEditModel } from '../catalogue-parent-edit';
import { CatalogueParentEditor } from '../catalogue-parent-editor';
import { PODCAST_REGEXS_TAB_INDEX } from '../podcast-form.util';
import { RegexPresetsService } from '../regex-presets.service';
import { CatalogueParentFieldsComponent } from './catalogue-parent-fields.component';

describe('CatalogueParentFieldsComponent', () => {
  let roles: ReplaySubject<string[]>;

  beforeEach(() => {
    roles = new ReplaySubject<string[]>(1);
    roles.next(['Curator', 'Admin']);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthServiceWrapper, useValue: { roles } }
      ]
    });
  });

  it('the include-title override moves to the regex tab', () => {
    const selected = signal(0);
    const editor = new CatalogueParentEditor(
      TestBed.inject(RegexPresetsService),
      () => 'Nightly',
      selected,
      () => undefined
    );
    const model = catalogueParentEditModel({
      id: 'show',
      name: 'Nightly',
      episodeIncludeTitleRegex: 'Intro',
      indexAllEpisodes: true
    } as CatalogueParentDto);
    const fixture: ComponentFixture<CatalogueParentFieldsComponent> = TestBed.createComponent(CatalogueParentFieldsComponent);
    fixture.componentRef.setInput('part', 'flags');
    fixture.componentRef.setInput('model', model);
    fixture.componentRef.setInput('editor', editor);
    fixture.detectChanges();

    const button = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((item) => item.textContent?.includes('Overridden by Episode Include Title Regex'));
    expect(button).toBeTruthy();
    button!.click();

    expect(selected()).toBe(PODCAST_REGEXS_TAB_INDEX);
    expect(editor.highlightIncludeTitleRegex()).toBe(true);
  });

  describe('Index removed checkbox (RPP #1606)', () => {
    function renderFlags(overrides: Partial<CatalogueParentDto> = {}): {
      host: HTMLElement;
      model: ReturnType<typeof catalogueParentEditModel>;
      fixture: ReturnType<typeof TestBed.createComponent<CatalogueParentFieldsComponent>>;
    } {
      const model = catalogueParentEditModel({
        id: 'show',
        name: 'Nightly',
        removed: true,
        indexRemoved: true,
        ...overrides
      } as CatalogueParentDto);
      const fixture = TestBed.createComponent(CatalogueParentFieldsComponent);
      fixture.componentRef.setInput('part', 'flags');
      fixture.componentRef.setInput('model', model);
      fixture.detectChanges();
      return { host: fixture.nativeElement as HTMLElement, model, fixture };
    }

    it('is shown to an admin only when the parent is Removed', () => {
      const { host } = renderFlags();

      expect(host.textContent).toContain('Index removed');
      expect(host.querySelector('input[name="indexRemoved"]')).not.toBeNull();
    });

    it('is hidden when the parent is not Removed, even for an admin', () => {
      const { host } = renderFlags({ removed: false, indexRemoved: false });

      expect(host.querySelector('.flags')).not.toBeNull();
      expect(host.textContent).not.toContain('Index removed');
      expect(host.querySelector('input[name="indexRemoved"]')).toBeNull();
    });

    it('is hidden from a curator who is not an admin', () => {
      roles.next(['Curator']);

      const { host } = renderFlags();

      expect(host.querySelector('.flags')).not.toBeNull();
      expect(host.textContent).not.toContain('Index removed');
      expect(host.querySelector('input[name="indexRemoved"]')).toBeNull();
    });

    it('clears indexRemoved when Removed is unchecked', () => {
      const { host, model, fixture } = renderFlags();

      expect(model.indexRemoved).toBe(true);
      expect(host.querySelector('input[name="indexRemoved"]')).not.toBeNull();

      const removedBox = Array.from(host.querySelectorAll('mat-checkbox')).find(
        (el) => (el.textContent ?? '').trim() === 'Removed'
      ) as HTMLElement | undefined;
      expect(removedBox).toBeDefined();
      removedBox!.querySelector('input')!.click();
      fixture.detectChanges();

      expect(model.removed).toBe(false);
      expect(model.indexRemoved).toBe(false);
      expect(host.textContent).not.toContain('Index removed');
    });
  });
});
