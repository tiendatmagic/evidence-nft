import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', redirectTo: 'evidence', pathMatch: 'full' },
  {
    path: 'evidence',
    loadComponent: () => import('@features/evidence/evidence.component').then(m => m.EvidenceComponent)
  },
  {
    path: 'my-evidences',
    loadComponent: () => import('@features/my-evidences/my-evidences.component').then(m => m.MyEvidencesComponent)
  },
  {
    path: 'my-evidences/:tokenId',
    loadComponent: () =>
      import('@features/my-evidences/evidence-detail/evidence-detail.component').then(
        (m) => m.EvidenceDetailComponent
      )
  },
  {
    path: 'verify',
    loadComponent: () => import('@features/verify/verify.component').then(m => m.VerifyComponent)
  },
  { path: '**', redirectTo: 'evidence' }
];
