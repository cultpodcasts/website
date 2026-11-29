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
    function renderFlags(): HTMLElement {
      const model = catalogueParentEditModel({
        id: 'show',
        name: 'Nightly',
        indexRemoved: true
      } as CatalogueParentDto);
      const fixture = TestBed.createComponent(CatalogueParentFieldsComponent);
      fixture.componentRef.setInput('part', 'flags');
      fixture.componentRef.setInput('model', model);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    it('is shown to an admin', () => {
      const host = renderFlags();

      expect(host.textContent).toContain('Index removed');
      expect(host.querySelector('input[name="indexRemoved"]')).not.toBeNull();
    });

    it('is hidden from a curator who is not an admin', () => {
      roles.next(['Curator']);

      const host = renderFlags();

      expect(host.querySelector('.flags')).not.toBeNull();
      expect(host.textContent).not.toContain('Index removed');
      expect(host.querySelector('input[name="indexRemoved"]')).toBeNull();
    });
  });
});
