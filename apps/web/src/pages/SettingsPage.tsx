import { FormEvent, useState } from 'react';
import { CheckCircle2, Mail, ShieldCheck, UserRound } from 'lucide-react';
import { updateProfile } from '../api/auth';
import { readAccessToken } from '../api/session';
import type { AuthUser } from '../authTypes';

type Props = {
  user: AuthUser;
  onUserUpdate: (user: AuthUser) => void;
};

export default function SettingsPage({ user, onUserUpdate }: Props) {
  const [email, setEmail] = useState(user.email);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const token = readAccessToken();
    if (!token) {
      setError('Votre session a expiré. Reconnectez-vous pour modifier vos informations.');
      return;
    }

    if (newPassword && newPassword !== confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    if (newPassword && !currentPassword) {
      setError('Saisissez votre mot de passe actuel pour le modifier.');
      return;
    }

    setIsSubmitting(true);
    try {
      const updated = await updateProfile(token, {
        email: email.trim() !== user.email ? email.trim() : undefined,
        currentPassword: newPassword ? currentPassword : undefined,
        newPassword: newPassword || undefined,
      });
      onUserUpdate(updated);
      setEmail(updated.email);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice('Vos informations ont été mises à jour.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Impossible de mettre à jour vos informations.');
    } finally {
      setIsSubmitting(false);
    }
  }

  const initials = user.fullName.split(' ').filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toUpperCase();

  return (
    <>
      <section className="welcome">
        <div>
          <div className="eyebrow"><span /> CONFIGURATION · COMPTE</div>
          <h1>Paramètres</h1>
          <p>Modifiez l'adresse email et le mot de passe de votre compte.</p>
        </div>
      </section>

      <div className="settings-grid">
        <section className="panel settings-profile">
          <div className="settings-avatar">{initials}</div>
          <b>{user.fullName}</b>
          <span className="settings-account-email">{user.email}</span>
          <span className="users-role">{user.role === 'ADMIN' ? 'Administrateur' : 'Trader'}</span>
          <div className="settings-security"><ShieldCheck size={14} /> Authentification sécurisée</div>
        </section>

        <section className="panel settings-panel">
          <div className="section-head compact">
            <div>
              <div className="eyebrow small-eyebrow">INFORMATIONS DU COMPTE</div>
              <h2>Email et mot de passe</h2>
              <p>Laissez le mot de passe vide pour le conserver inchangé.</p>
            </div>
          </div>

          <form className="settings-form" onSubmit={submit}>
            <label htmlFor="settings-email"><Mail size={13} /> Adresse email</label>
            <input
              id="settings-email"
              name="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="vous@exemple.com"
              autoComplete="email"
              required
            />

            <div className="settings-divider" />

            <label htmlFor="settings-current-password"><UserRound size={13} /> Mot de passe actuel</label>
            <input
              id="settings-current-password"
              name="currentPassword"
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              placeholder="Requis pour changer de mot de passe"
              autoComplete="current-password"
            />

            <label htmlFor="settings-new-password">Nouveau mot de passe</label>
            <input
              id="settings-new-password"
              name="newPassword"
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="8 caractères minimum"
              minLength={8}
              autoComplete="new-password"
            />

            <label htmlFor="settings-confirm-password">Confirmer le nouveau mot de passe</label>
            <input
              id="settings-confirm-password"
              name="confirmPassword"
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Répétez le nouveau mot de passe"
              autoComplete="new-password"
            />

            {error ? <div className="newspage-alert" role="alert">{error}</div> : null}
            {notice ? (
              <div className="newspage-alert newspage-alert--notice" role="status">
                <CheckCircle2 size={14} /> {notice}
              </div>
            ) : null}

            <button className="auth-submit settings-submit" type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Enregistrement…' : 'Enregistrer les modifications'}
            </button>
          </form>
        </section>
      </div>
    </>
  );
}
