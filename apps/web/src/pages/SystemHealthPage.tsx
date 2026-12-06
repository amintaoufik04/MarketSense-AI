import PagePlaceholder from '../components/common/PagePlaceholder';

export default function SystemHealthPage() {
  return <PagePlaceholder eyebrow="SUPERVISION" title="État des services" description="Disponibilité des services MarketSense AI." items={["API NestJS et authentification", "Service IA FastAPI", "Base PostgreSQL et sources de données"]} />;
}
