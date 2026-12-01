import {
  Injectable,
  ApplicationRef,
  ComponentRef,
  createComponent,
  Type,
  Injector
} from '@angular/core';
import { ModalRef, MODAL_DATA, ModalConfig, ConfirmConfig } from './modal-ref';
import { ModalWrapperComponent } from '@shared/components/modal/modal-wrapper.component';
import { ConfirmModalComponent } from '@shared/components/confirm-modal/confirm-modal.component';
import { DeleteConfirmModalComponent } from '@shared/components/delete-confirm-modal/delete-confirm-modal.component';
import {
  DeleteConfirmModalData,
  DeleteConfirmModalResult
} from '@shared/components/delete-confirm-modal/delete-confirm-modal.types';
import { TxSuccessModalComponent } from '@shared/components/tx-success-modal/tx-success-modal.component';
import { TxSuccessModalData } from '@shared/components/tx-success-modal/tx-success-modal.types';
import {
  MintSuccessModalComponent,
  MintSuccessModalData,
  MintSuccessModalResult
} from '@shared/components/mint-success-modal/mint-success-modal.component';
import {
  EvidenceDetailModalComponent,
  EvidenceDetailModalData,
  EvidenceDetailModalResult
} from '@shared/components/evidence-detail-modal/evidence-detail-modal.component';
import { TranslationService } from './translation.service';

@Injectable({
  providedIn: 'root'
})
export class ModalService {
  constructor(
    private appRef: ApplicationRef,
    private injector: Injector,
    private translationService: TranslationService
  ) {}

  open<T, D = any, R = any>(
    component: Type<T>,
    config: ModalConfig<D>
  ): ModalRef<R> {
    let componentRef: ComponentRef<ModalWrapperComponent> | null = null;

    const modalRef = new ModalRef<R>((result?: R) => {
      if (componentRef) {
        this.appRef.detachView(componentRef.hostView);
        componentRef.destroy();
      }
    });

    const childInjector = Injector.create({
      providers: [
        { provide: ModalRef, useValue: modalRef },
        { provide: MODAL_DATA, useValue: config.data }
      ],
      parent: this.injector
    });

    componentRef = createComponent(ModalWrapperComponent, {
      environmentInjector: this.appRef.injector,
      elementInjector: childInjector
    });

    componentRef.instance.title = config.title;
    componentRef.instance.size = config.size || 'md';
    componentRef.instance.closeOnBackdropClick = config.closeOnBackdropClick ?? true;
    componentRef.instance.showHeader = config.showHeader ?? true;
    componentRef.instance.childComponent = component;
    componentRef.instance.childInjector = childInjector;

    this.appRef.attachView(componentRef.hostView);

    const domElem = (componentRef.hostView as any).rootNodes[0] as HTMLElement;
    document.body.appendChild(domElem);

    return modalRef;
  }

  confirm(config: ConfirmConfig): ModalRef<boolean> {
    return this.open(ConfirmModalComponent, {
      title: config.title || this.translationService.t('showcase.confirm_action'),
      size: 'sm',
      closeOnBackdropClick: false,
      showHeader: false,
      data: config
    });
  }

  deleteConfirm(data: DeleteConfirmModalData): ModalRef<DeleteConfirmModalResult> {
    return this.open(DeleteConfirmModalComponent, {
      title: data.title || this.translationService.t('delete_modal.default_title'),
      size: 'md',
      closeOnBackdropClick: false,
      showHeader: false,
      data
    });
  }

  showTransactionSuccess(data: TxSuccessModalData): ModalRef<void> {
    return this.open(TxSuccessModalComponent, {
      title: data.title || this.translationService.t('showcase.tx_modal_title'),
      size: 'md',
      closeOnBackdropClick: true,
      showHeader: false,
      data
    });
  }

  showMintSuccess(data: MintSuccessModalData): ModalRef<MintSuccessModalResult> {
    return this.open<MintSuccessModalComponent, MintSuccessModalData, MintSuccessModalResult>(
      MintSuccessModalComponent,
      {
        title: this.translationService.t('evidence.mint_modal.title'),
        size: 'md',
        closeOnBackdropClick: true,
        showHeader: false,
        data
      }
    );
  }

  showEvidenceDetail(data: EvidenceDetailModalData): ModalRef<EvidenceDetailModalResult> {
    return this.open<EvidenceDetailModalComponent, EvidenceDetailModalData, EvidenceDetailModalResult>(
      EvidenceDetailModalComponent,
      {
        title: data.record.publicMetadata.assetName,
        size: 'xl',
        closeOnBackdropClick: true,
        showHeader: false,
        data
      }
    );
  }
}
