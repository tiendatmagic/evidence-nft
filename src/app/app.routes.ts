import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', redirectTo: 'evidence', pathMatch: 'full' },
  {
    path: 'evidence',
    loadComponent: () => import('@features/evidence/evidence.component').then(m => m.EvidenceComponent)
  },
  {
    path: 'verify',
    loadComponent: () => import('@features/verify/verify.component').then(m => m.VerifyComponent)
  },
  { path: '**', redirectTo: 'evidence' }
];
