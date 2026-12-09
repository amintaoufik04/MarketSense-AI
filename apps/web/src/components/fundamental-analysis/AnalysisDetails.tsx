import { BrainCircuit, Clock3, Cpu, Gauge, Server, Tags, Timer } from 'lucide-react';
import type { PublicFundamentalAnalysis } from '../../api/fundamentalAnalysis';
import { formatUtcDateTime } from '../../lib/format';

function factorLabel(factor: unknown): string {
  if (typeof factor === 'string') return factor;
  if (typeof factor === 'number' || typeof factor === 'boolean') return String(factor);
  try {
    return JSON.stringify(factor);
  } catch {
    return 'Facteur non affichable';
  }
}

export default function AnalysisDetails({
  analysis,
  compact = false,
}: {
  analysis: PublicFundamentalAnalysis;
  compact?: boolean;
}) {
  const factors = analysis.keyFactors.map(factorLabel).filter(Boolean);
  const hasNarrative = Boolean(
    analysis.confidenceExplanation || analysis.economicExplanation || analysis.uncertainty || factors.length,
  );

  return (
    <div className={`fa-details${compact ? ' fa-details--compact' : ''}`}>
      <div className="fa-details-metrics">
        <div>
          <span><Gauge size={12} /> Confiance</span>
          <b>{analysis.confidence == null ? '—' : `${analysis.confidence} %`}</b>
        </div>
        <div>
          <span><Clock3 size={12} /> Analysée le</span>
          <b>{analysis.analyzedAt ? formatUtcDateTime(analysis.analyzedAt) : '—'}</b>
        </div>
        <div>
          <span><Cpu size={12} /> Modèle</span>
          <b>{analysis.model || '—'}</b>
        </div>
        <div>
          <span><BrainCircuit size={12} /> Prompt</span>
          <b>{analysis.promptVersion || '—'}</b>
        </div>
        <div>
          <span><Server size={12} /> Fournisseur</span>
          <b>{analysis.provider || '—'}</b>
        </div>
        <div>
          <span><Timer size={12} /> Latence</span>
          <b>{analysis.latencyMs == null ? '—' : `${analysis.latencyMs} ms`}</b>
        </div>
      </div>

      {analysis.confidenceExplanation ? (
        <div className="fa-details-block">
          <span>Justification de la confiance</span>
          <p>{analysis.confidenceExplanation}</p>
        </div>
      ) : null}

      {analysis.economicExplanation ? (
        <div className="fa-details-block">
          <span>Lecture fondamentale</span>
          <p>{analysis.economicExplanation}</p>
        </div>
      ) : null}

      {analysis.uncertainty ? (
        <div className="fa-details-block fa-details-block--uncertainty">
          <span>Incertitudes</span>
          <p>{analysis.uncertainty}</p>
        </div>
      ) : null}

      {factors.length ? (
        <div className="fa-details-block">
          <span><Tags size={12} /> Facteurs clés</span>
          <ul className="fa-factors">
            {factors.map((factor, index) => <li key={`${factor}-${index}`}>{factor}</li>)}
          </ul>
        </div>
      ) : null}

      {!hasNarrative ? (
        <p className="fa-details-empty">Aucun détail textuel disponible pour cette analyse.</p>
      ) : null}
    </div>
  );
}
