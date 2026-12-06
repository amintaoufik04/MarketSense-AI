import type { EconomicEvent } from '../../data/dashboard';
import { formatShortDate } from '../../lib/format';
import { DataStatusBadge, ImpactBadge } from './Badges';

export default function EconomicEventItem({ event }: { event: EconomicEvent }) {
  return (
    <article className="dash-event">
      <div className="dash-event-time">
        <b>{event.timeUtc}</b>
        <span>UTC</span>
      </div>
      <div className="dash-event-main">
        <div className="dash-event-title">
          <b>{event.name}</b>
          <ImpactBadge impact={event.impact} />
        </div>
        <div className="dash-event-meta">
          <span>{event.country}</span>
          <span>{event.currency}</span>
          <span>{formatShortDate(event.date)}</span>
          <DataStatusBadge status={event.sourceType} />
        </div>
      </div>
      <dl className="dash-event-values">
        <div>
          <dt>Précédent</dt>
          <dd>{event.previous ?? '—'}</dd>
        </div>
        <div>
          <dt>Prévision</dt>
          <dd>{event.forecast ?? '—'}</dd>
        </div>
        <div>
          <dt>Actuel</dt>
          <dd>{event.actual ?? '—'}</dd>
        </div>
      </dl>
    </article>
  );
}
