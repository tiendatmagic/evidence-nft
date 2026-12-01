import { TestBed, ComponentFixture } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { provideRouter } from '@angular/router';
import { SidebarComponent } from './sidebar.component';
import { StateService } from '@core/services/state.service';
import { TranslationService } from '@core/services/translation.service';

describe('SidebarComponent', () => {
  let fixture: ComponentFixture<SidebarComponent>;
  let component: SidebarComponent;
  let stateService: StateService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SidebarComponent],
      providers: [
        provideRouter([]),
        StateService,
        TranslationService
      ]
    }).compileComponents();

    stateService = TestBed.inject(StateService);
    stateService.isSidebarCollapsed.set(false);
    fixture = TestBed.createComponent(SidebarComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should render expanded state when isSidebarCollapsed is false', () => {
    const el = fixture.nativeElement as HTMLElement;
    const aside = el.querySelector('aside');
    expect(aside?.classList.contains('w-72')).toBe(true);
    expect(aside?.classList.contains('w-20')).toBe(false);
    expect(aside?.textContent).toContain('Evidence');
    expect(aside?.textContent).toContain('Tạo Bằng Chứng');
    expect(aside?.textContent).toContain('Bằng Chứng Của Bạn');
    expect(aside?.textContent).toContain('Xác Thực Bằng Chứng');
  });

  it('should render collapsed state when isSidebarCollapsed is true', () => {
    stateService.isSidebarCollapsed.set(true);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const aside = el.querySelector('aside');
    expect(aside?.classList.contains('w-20')).toBe(true);
    expect(aside?.classList.contains('w-72')).toBe(false);
    expect(aside?.textContent).not.toContain('Evidence');
    expect(aside?.textContent).not.toContain('Tạo Bằng Chứng');
  });

  it('should toggle collapse smoothly using width transition without snapping min/max width', () => {
    const el = fixture.nativeElement as HTMLElement;
    const aside = el.querySelector('aside') as HTMLElement;
    const toggleBtn = aside.querySelector('button') as HTMLButtonElement;

    expect(aside.classList.contains('transition-[width]')).toBe(true);
    expect(aside.classList.contains('min-w-72')).toBe(false);
    expect(aside.classList.contains('max-w-72')).toBe(false);

    toggleBtn.click();
    fixture.detectChanges();

    expect(stateService.isSidebarCollapsed()).toBe(true);
    expect(aside.classList.contains('w-20')).toBe(true);
    expect(aside.classList.contains('min-w-20')).toBe(false);
    expect(aside.classList.contains('max-w-20')).toBe(false);
  });

  it('should wrap expanded content inside an overflow-hidden shell and fixed-width footer to prevent text squishing during transition', () => {
    const el = fixture.nativeElement as HTMLElement;
    const aside = el.querySelector('aside') as HTMLElement;
    const clippingShell = aside.querySelector(':scope > div.overflow-hidden');
    const footerInner = aside.querySelector('.w-\\[247px\\]');

    expect(aside.classList.contains('overflow-hidden')).toBe(false);
    expect(clippingShell).toBeTruthy();
    expect(footerInner).toBeTruthy();
  });
});
