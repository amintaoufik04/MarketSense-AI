import { Inbox, Loader2, TriangleAlert, type LucideIcon } from 'lucide-react';

type PanelStateProps = {
  variant: 'loading' | 'empty' | 'error';
  title?: string;
  message?: string;
  icon?: LucideIcon;
};

export default function PanelState({ variant, title, message, icon }: PanelStateProps) {
  if (variant === 'loading') {
    return (
      <div className="dash-state dash-state--loading" role="status" aria-live="polite">
        <Loader2 size={18} className="dash-spinner" />
        <b>{title ?? 'Chargement des données…'}</b>
        <span>{message ?? 'Synchronisation avec la source de démonstration.'}</span>
        <div className="dash-skeleton" aria-hidden="true">
          <i /><i /><i />
        </div>
      </div>
    );
  }

  const Icon = icon ?? (variant === 'error' ? TriangleAlert : Inbox);
  return (
    <div className={`dash-state dash-state--${variant}`} role={variant === 'error' ? 'alert' : 'status'}>
      <span className="dash-state-icon"><Icon size={20} /></span>
      <b>{title ?? (variant === 'error' ? 'Impossible de charger les données' : 'Aucune donnée disponible')}</b>
      <span>{message ?? 'Aucune donnée à afficher pour la période sélectionnée.'}</span>
    </div>
  );
}
