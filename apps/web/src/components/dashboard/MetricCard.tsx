import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

type MetricCardProps = {
  label: string;
  icon: LucideIcon;
  tone: 'green' | 'blue' | 'amber' | 'purple';
  children: ReactNode;
  footer?: ReactNode;
};

export default function MetricCard({ label, icon: Icon, tone, children, footer }: MetricCardProps) {
  return (
    <article className="metric-card dash-metric">
      <div className="metric-head">
        {label}
        <span className={`metric-icon ${tone}-bg`}>
          <Icon size={16} />
        </span>
      </div>
      <div className="dash-metric-body">{children}</div>
      {footer ? <div className="metric-foot muted-foot dash-metric-foot">{footer}</div> : null}
    </article>
  );
}
