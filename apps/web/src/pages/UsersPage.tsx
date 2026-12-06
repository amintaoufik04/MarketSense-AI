import PagePlaceholder from '../components/common/PagePlaceholder';

export default function UsersPage() {
  return <PagePlaceholder eyebrow="ADMINISTRATION" title="Utilisateurs" description="Gestion des comptes et des accès à la plateforme." items={["Liste des comptes utilisateurs", "Rôles et permissions existants", "Activation et suivi des accès"]} />;
}
