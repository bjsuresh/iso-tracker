import { Routes } from '@angular/router';
import { TabsPage } from './pages/tabs.page';

export const routes: Routes = [
  {
    path: 'tabs',
    component: TabsPage,
    children: [
      { path: 'dashboard', loadComponent: () => import('./pages/dashboard.page').then((m) => m.DashboardPage) },
      { path: 'works', loadComponent: () => import('./pages/works.page').then((m) => m.WorksPage) },
      { path: 'docs', loadComponent: () => import('./pages/docs.page').then((m) => m.DocsPage) },
      { path: 'docs/:id', loadComponent: () => import('./pages/doc-view.page').then((m) => m.DocViewPage) },
      { path: 'projects', loadComponent: () => import('./pages/projects.page').then((m) => m.ProjectsPage) },
      { path: 'settings', loadComponent: () => import('./pages/settings.page').then((m) => m.SettingsPage) },
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
    ],
  },
  { path: '', redirectTo: 'tabs/dashboard', pathMatch: 'full' },
  { path: '**', redirectTo: 'tabs/dashboard' },
];
