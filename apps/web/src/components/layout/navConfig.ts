import type { LucideIcon } from 'lucide-react';
import { Activity, BrainCircuit, CalendarDays, LayoutDashboard, Newspaper, Server, Settings2, TrendingUp, Users } from 'lucide-react';

export type NavItem = { label: string; path: string; icon: LucideIcon; badge?: string; end?: boolean; adminOnly?: boolean };

export const navItems: NavItem[] = [
  { label: 'Tableau de bord', path: '/', icon: LayoutDashboard, end: true },
  { label: 'Actualités', path: '/news', icon: Newspaper, badge: '12' },
  { label: 'Analyse fondamentale', path: '/fundamental-analysis', icon: BrainCircuit },
  { label: 'Prédictions', path: '/predictions', icon: TrendingUp },
  { label: 'Calendrier économique', path: '/calendar', icon: CalendarDays },
];

export const manageItems: NavItem[] = [
  { label: 'Utilisateurs', path: '/users', icon: Users, adminOnly: true },
  { label: 'Paramètres', path: '/settings', icon: Settings2 },
  { label: 'État des services', path: '/system-health', icon: Server },
];

export const pageTitles: Record<string, string> = {
  '/': 'Tableau de bord',
  '/news': 'Actualités',
  '/fundamental-analysis': 'Analyse fondamentale',
  '/predictions': 'Prédictions',
  '/calendar': 'Calendrier économique',
  '/users': 'Utilisateurs',
  '/settings': 'Paramètres',
  '/system-health': 'État des services',
};

export const brandIcon = Activity;
