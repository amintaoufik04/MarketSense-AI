import { ArrowRight, PlugZap, ShieldCheck, Sparkles, TriangleAlert, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { DataStatus } from '../../data/dashboard';
import { formatUtcDateTime } from '../../lib/format';
import { DataStatusBadge } from './Badges';

const STATUS_CONFIG: Record<DataStatus, { icon: LucideIcon; title: string; message: string }> = {
  DEMO: {
    icon: Sparkles,
    title: 'Mode démonstration',
    message: 'Les indicateurs, actualités et événements affichés sont des exemples statiques. Aucune donnée de marché réelle n’est connectée.',
  },
  REAL: {
    icon: ShieldCheck,
    title: 'Données réelles',
    message: 'Les indicateurs affichés proviennent des sources connectées et sont synchronisés avec le service de données.',
  },
  NOT_CONFIGURED: {
    icon: PlugZap,
    title: 'Source non configurée',
    message: 'Une source de données requise n’est pas encore configurée. Les sections concernées restent vides jusqu’à sa mise en service.',
  },
  ERROR: {
    icon: TriangleAlert,
    title: 'Source indisponible',
    message: 'La synchronisation avec une source de données a échoué. Les dernières valeurs connues peuvent être incomplètes.',
  },
};

type DataStatusBannerProps = {
  status: DataStatus;
  modelStatus: DataStatus;
  lastGeneratedAt: string | null;
};

export default function DataStatusBanner({ status, modelStatus, lastGeneratedAt }: DataStatusBannerProps) {
  const config = STATUS_CONFIG[status];
  const Icon = config.icon;

  return (
    <div className={`data-banner data-banner--${status.toLowerCase().replace('_', '-')}`} role="status">
      <div className="data-banner-main">
        <span className="data-banner-icon"><Icon size={16} /></span>
        <div className="data-banner-text">
          <div className="data-banner-title">
            <b>{config.title}</b>
            <DataStatusBadge status={status} />
          </div>
          <p>{config.message}</p>
        </div>
      </div>
      <div className="data-banner-meta">
        <span className="data-banner-sync">
          Dernière génération des prédictions : <b>{lastGeneratedAt ? formatUtcDateTime(lastGeneratedAt) : 'Non disponible'}</b>
        </span>
        <span className="data-banner-model">
          Modèle IA <DataStatusBadge status={modelStatus} />
        </span>
        <Link to="/system-health" className="data-banner-link">
          État des services <ArrowRight size={13} />
        </Link>
      </div>
    </div>
  );
}
