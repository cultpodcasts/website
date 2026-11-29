import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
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

    function indexRemovedCheckbox(
      fixture: ReturnType<typeof TestBed.createComponent<CatalogueParentFieldsComponent>>
    ): { disabled: boolean } | null {
      const de = fixture.debugElement.query(By.css('mat-checkbox[name="indexRemoved"]'));
      return de ? (de.componentInstance as { disabled: boolean }) : null;
    }

    it('is shown enabled to an admin when the parent is Removed', () => {
      const { host, fixture } = renderFlags();

      expect(host.textContent).toContain('Index removed');
      expect(indexRemovedCheckbox(fixture)?.disabled).toBe(false);
    });

    it('stays visible but disabled when the parent is not Removed (Admin, no layout shift)', () => {
      const { host, fixture } = renderFlags({ removed: false, indexRemoved: false });

      expect(host.querySelector('.flags')).not.toBeNull();
      expect(host.textContent).toContain('Index removed');
      expect(indexRemovedCheckbox(fixture)?.disabled).toBe(true);
    });

    it('is hidden from a curator who is not an admin', () => {
      roles.next(['Curator']);

      const { host, fixture } = renderFlags();

      expect(host.querySelector('.flags')).not.toBeNull();
      expect(host.textContent).not.toContain('Index removed');
      expect(indexRemovedCheckbox(fixture)).toBeNull();
    });

    it('clears indexRemoved when Removed is unchecked', () => {
      const { model, fixture } = renderFlags();

      expect(model.indexRemoved).toBe(true);
      // Same path as template (ngModelChange)="onRemovedChange($event)".
      // Disabled-when-not-Removed is covered by the layout-stability fact above.
      fixture.componentInstance.onRemovedChange(false);

      expect(model.indexRemoved).toBe(false);
      expect(indexRemovedCheckbox(fixture)).not.toBeNull();
    });
  });
});
