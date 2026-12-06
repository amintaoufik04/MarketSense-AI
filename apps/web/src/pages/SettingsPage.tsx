import PagePlaceholder from '../components/common/PagePlaceholder';

export default function SettingsPage() {
  return <PagePlaceholder eyebrow="CONFIGURATION" title="Paramètres" description="Préférences du compte et configuration de l'espace de travail." items={["Profil et préférences utilisateur", "Paramètres d'affichage du dashboard", "Configuration des sources et alertes"]} />;
}
