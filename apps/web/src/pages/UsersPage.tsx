import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck, Trash2, UserRound, Users } from 'lucide-react';
import type { AuthUser } from '../authTypes';
import { deleteTrader, fetchTraders } from '../api/auth';
import { readAccessToken } from '../api/session';
import PanelState from '../components/dashboard/PanelState';
import { formatUtcDateTime } from '../lib/format';

export default function UsersPage() {
  const token = readAccessToken();
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) {
      setError('Votre session a expiré. Reconnectez-vous pour gérer les utilisateurs.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setUsers(await fetchTraders(token));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Impossible de charger les utilisateurs.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleDelete(user: AuthUser) {
    if (!token) {
      setError('Votre session a expiré. Reconnectez-vous pour gérer les utilisateurs.');
      return;
    }
    const confirmed = window.confirm(
      `Supprimer définitivement le compte de ${user.fullName} (${user.email}) ?`,
    );
    if (!confirmed) return;

    setDeletingId(user.id);
    setNotice(null);
    setError(null);
    try {
      await deleteTrader(token, user.id);
      setUsers((current) => current.filter((item) => item.id !== user.id));
      setNotice(`Le compte de ${user.fullName} a été supprimé.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Suppression impossible.');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <>
      <section className="welcome">
        <div>
          <div className="eyebrow"><span /> ADMINISTRATION · ACCÈS</div>
          <h1>Utilisateurs</h1>
          <p>Gérez les comptes traders enregistrés sur la plateforme.</p>
        </div>
        <div className="newspage-actions">
          <button className="newspage-sync-button" type="button" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : undefined} />
            {loading ? 'Chargement…' : 'Actualiser'}
          </button>
        </div>
      </section>

      <section className="panel users-panel">
        <div className="section-head compact">
          <div>
            <div className="eyebrow small-eyebrow">COMPTES TRADERS</div>
            <h2>{loading ? 'Chargement des utilisateurs…' : `${users.length} compte${users.length > 1 ? 's' : ''}`}</h2>
            <p>Chaque trader dispose d'un accès en lecture aux analyses de la plateforme.</p>
          </div>
          <span className="users-admin-badge"><ShieldCheck size={13} /> Accès administrateur</span>
        </div>

        {notice ? <div className="newspage-alert newspage-alert--notice" role="status">{notice}</div> : null}
        {error ? <div className="newspage-alert" role="alert">{error}</div> : null}

        <div aria-busy={loading}>
          {loading ? (
            <PanelState variant="loading" title="Chargement des utilisateurs…" message="Récupération des comptes traders." />
          ) : users.length === 0 ? (
            <PanelState
              variant="empty"
              icon={Users}
              title="Aucun trader inscrit"
              message="Les comptes créés depuis la page de connexion apparaîtront ici."
            />
          ) : (
            <div className="users-table-wrap">
              <table className="users-table">
                <thead>
                  <tr>
                    <th>Nom complet</th>
                    <th>Adresse email</th>
                    <th>Rôle</th>
                    <th>Statut</th>
                    <th>Membre depuis</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => (
                    <tr key={user.id}>
                      <td>
                        <div className="users-identity">
                          <span className="users-avatar"><UserRound size={15} /></span>
                          <b>{user.fullName}</b>
                        </div>
                      </td>
                      <td className="users-email">{user.email}</td>
                      <td><span className="users-role">Trader</span></td>
                      <td>
                        <span className={`users-status${user.isActive === false ? ' users-status--inactive' : ''}`}>
                          <i /> {user.isActive === false ? 'Inactif' : 'Actif'}
                        </span>
                      </td>
                      <td className="users-date">{formatUtcDateTime(user.createdAt)}</td>
                      <td className="users-action">
                        <button
                          className="users-delete"
                          type="button"
                          onClick={() => void handleDelete(user)}
                          disabled={deletingId === user.id}
                          aria-label={`Supprimer le compte de ${user.fullName}`}
                        >
                          <Trash2 size={14} />
                          {deletingId === user.id ? 'Suppression…' : 'Supprimer'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
