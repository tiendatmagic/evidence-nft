import {
  Component,
  signal,
  computed,
  inject,
  ChangeDetectionStrategy
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { StateService } from '@core/services/state.service';
import { TranslationService } from '@core/services/translation.service';
import { ToastService } from '@core/services/toast.service';
import {
  EvidenceService,
  EvidenceProofFile,
  EvidenceRecordItem,
  PublicEvidenceMetadata,
  SensitiveEvidencePayload
} from '@core/services/evidence.service';
import { IconComponent } from '@shared/components/icon/icon.component';
import { BadgeComponent } from '@shared/components/badge/badge.component';
import { ButtonComponent } from '@shared/components/button/button.component';
import { CustomInputComponent } from '@shared/components/custom-input/custom-input.component';
import { CustomSelectComponent } from '@shared/components/custom-select/custom-select.component';
import { FileUploadComponent, UploadFileItem } from '@shared/components/file-upload/file-upload.component';
import { TabGroupComponent, TabOption } from '@shared/components/tab-group/tab-group.component';
import { EmptyStateComponent } from '@shared/components/empty-state/empty-state.component';
import { TranslatePipe } from '@shared/pipes/translate.pipe';

@Component({
  selector: 'app-evidence',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    FormsModule,
    IconComponent,
    BadgeComponent,
    ButtonComponent,
    CustomInputComponent,
    CustomSelectComponent,
    FileUploadComponent,
    TabGroupComponent,
    EmptyStateComponent,
    TranslatePipe
  ],
  templateUrl: './evidence.component.html',
  host: {
    class: 'block w-full min-h-screen'
  }
})
export class EvidenceComponent {
  public readonly stateService = inject(StateService);
  public readonly translationService = inject(TranslationService);
  public readonly toastService = inject(ToastService);
  public readonly evidenceService = inject(EvidenceService);

  public readonly activeTab = signal<'create' | 'verify' | 'history'>('create');

  // Form Fields - Public Layer
  public readonly assetName = signal<string>('MacBook Pro 16 M1 Max');
  public readonly category = signal<string>('hardware_damage');
  public readonly description = signal<string>(
    'Phát hiện vết nứt góc dưới viền màn hình lúc nhận máy từ bộ phận IT công ty.'
  );
  public readonly imageUrl = signal<string>('');
  public readonly imageFileName = signal<string>('');

  // Form Fields - Private Layer (Sealed via Commit-Reveal)
  public readonly deviceSerial = signal<string>('C02G9988MD6R');
  public readonly deviceModel = signal<string>('Apple MacBookPro18,2 (32GB / 512GB)');
  public readonly privateNotes = signal<string>(
    'Máy được giao tại văn phòng Tầng 4, tòa nhà Landmark 81. Có anh Nam IT chứng kiến trước khi bàn giao.'
  );
  public readonly salt = signal<string>(this.evidenceService.generateRandomSalt());
  public readonly gps = signal<{ lat: number; lng: number; accuracy?: number } | null>(null);

  // States
  public readonly isFetchingGps = signal<boolean>(false);
  public readonly isMinting = signal<boolean>(false);
  public readonly lastMintResult = signal<{
    record: EvidenceRecordItem;
    proofFile: EvidenceProofFile;
  } | null>(null);

  // Verification Tab States
  public readonly verifyTokenId = signal<string>('');
  public readonly verifyProofFile = signal<EvidenceProofFile | null>(null);
  public readonly verifyResult = signal<{
    isValid: boolean;
    calculatedHash: string;
    expectedHash: string;
  } | null>(null);
  public readonly isVerifying = signal<boolean>(false);

  // Details Modal for History
  public readonly selectedRecord = signal<EvidenceRecordItem | null>(null);

  public readonly tabOptions = computed<TabOption[]>(() => [
    {
      value: 'create',
      label: this.translationService.t('evidence.tab_create'),
      icon: 'camera'
    },
    {
      value: 'verify',
      label: this.translationService.t('evidence.tab_verify'),
      icon: 'shield-check'
    },
    {
      value: 'history',
      label: this.translationService.t('evidence.tab_history'),
      icon: 'archive',
      badge: this.evidenceService.evidenceList().length
    }
  ]);

  public readonly categoryOptions = computed(() => [
    {
      value: 'hardware_damage',
      label: this.translationService.t('evidence.form.category_hardware')
    },
    {
      value: 'handover',
      label: this.translationService.t('evidence.form.category_handover')
    },
    {
      value: 'damage',
      label: this.translationService.t('evidence.form.category_damage')
    },
    {
      value: 'incident',
      label: this.translationService.t('evidence.form.category_incident')
    }
  ]);

  public readonly liveCommitmentHash = computed<string>(() => {
    const payload: SensitiveEvidencePayload = {
      salt: this.salt(),
      gps: this.gps(),
      deviceSerial: this.deviceSerial().trim(),
      deviceModel: this.deviceModel().trim(),
      privateNotes: this.privateNotes().trim(),
      clientTimestamp: 0 // Normalizer for preview
    };
    return this.evidenceService.calculateCommitmentHash(payload);
  });

  public onTabChange(tab: 'create' | 'verify' | 'history'): void {
    this.activeTab.set(tab);
  }

  public refreshSalt(): void {
    this.salt.set(this.evidenceService.generateRandomSalt());
    this.toastService.success('Đã sinh khóa Salt ngẫu nhiên 32-byte mới!');
  }

  public async fetchGpsLocation(): Promise<void> {
    this.isFetchingGps.set(true);
    try {
      const loc = await this.evidenceService.getCurrentLocation();
      this.gps.set(loc);
      this.toastService.success(`Đã lấy vị trí GPS: ${loc.lat}, ${loc.lng}`);
    } catch (err: any) {
      this.toastService.error(
        err?.message || 'Không thể lấy GPS (Vui lòng kiểm tra quyền truy cập vị trí trên trình duyệt)'
      );
    } finally {
      this.isFetchingGps.set(false);
    }
  }

  public onPhotoFilesChange(files: UploadFileItem[]): void {
    if (files.length > 0 && files[0].file) {
      const file = files[0].file;
      this.imageFileName.set(file.name);
      const reader = new FileReader();
      reader.onload = () => {
        this.imageUrl.set(reader.result as string);
      };
      reader.readAsDataURL(file);
    } else {
      this.imageUrl.set('');
      this.imageFileName.set('');
    }
  }

  public async onSubmitMint(): Promise<void> {
    if (!this.assetName().trim()) {
      this.toastService.warning('Vui lòng nhập tên tài sản/thiết bị!');
      return;
    }

    this.isMinting.set(true);

    const publicMetadata: PublicEvidenceMetadata = {
      assetName: this.assetName().trim(),
      category: this.category(),
      description: this.description().trim(),
      imageUrl:
        this.imageUrl() ||
        'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=800&q=80',
      imageFileName: this.imageFileName() || 'macbook-evidence.jpg'
    };

    const sensitivePayload: SensitiveEvidencePayload = {
      salt: this.salt(),
      gps: this.gps(),
      deviceSerial: this.deviceSerial().trim(),
      deviceModel: this.deviceModel().trim(),
      privateNotes: this.privateNotes().trim(),
      clientTimestamp: Date.now()
    };

    try {
      const result = await this.evidenceService.mintEvidence(publicMetadata, sensitivePayload);
      this.lastMintResult.set(result);
      this.toastService.success(this.translationService.t('evidence.form.success_title'));
    } catch (err: any) {
      this.toastService.error(err?.message || 'Có lỗi xảy ra khi mint bằng chứng!');
    } finally {
      this.isMinting.set(false);
    }
  }

  public downloadProofAgain(): void {
    const mintRes = this.lastMintResult();
    if (mintRes) {
      this.evidenceService.downloadProofFile(mintRes.proofFile);
      this.toastService.success('Đã tải lại tệp chìa khóa bí mật!');
    }
  }

  // Verification Methods
  public onProofFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      const file = input.files[0];
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result as string) as EvidenceProofFile;
          if (!parsed.commitmentHash || !parsed.sensitivePayload) {
            this.toastService.error('Tệp JSON không đúng định dạng bằng chứng Commit-Reveal!');
            return;
          }
          this.verifyProofFile.set(parsed);
          this.verifyResult.set(null);
          this.toastService.success('Đã nạp tệp chìa khóa thành công!');
        } catch {
          this.toastService.error('Không thể đọc tệp JSON!');
        }
      };
      reader.readAsText(file);
    }
  }

  public executeVerification(): void {
    const proof = this.verifyProofFile();
    if (!proof) {
      this.toastService.warning('Vui lòng chọn tệp chìa khóa evidence-proof-*.json trước!');
      return;
    }

    this.isVerifying.set(true);
    setTimeout(() => {
      const res = this.evidenceService.verifyProofLocally(proof);
      this.verifyResult.set(res);
      this.isVerifying.set(false);

      if (res.isValid) {
        this.toastService.success(this.translationService.t('evidence.verify.result_valid'));
      } else {
        this.toastService.error(this.translationService.t('evidence.verify.result_invalid'));
      }
    }, 400);
  }

  public openRecordDetails(record: EvidenceRecordItem): void {
    this.selectedRecord.set(record);
  }

  public closeRecordDetails(): void {
    this.selectedRecord.set(null);
  }

  public deleteRecord(id: string): void {
    this.evidenceService.deleteEvidenceRecord(id);
    this.toastService.warning('Đã xóa bằng chứng khỏi lịch sử cục bộ.');
    if (this.selectedRecord()?.id === id) {
      this.selectedRecord.set(null);
    }
  }
}
