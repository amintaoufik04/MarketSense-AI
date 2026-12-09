# MarketSense AI

Plateforme d'analyse fondamentale de XAUUSD, organisée selon l'architecture documentée dans `docs/image` : React, NestJS, service IA Python/FastAPI et PostgreSQL.

## Démarrage

- Prérequis : Node.js 20+, npm, Python 3.11+ et Docker Desktop.
- `docker compose up -d --build` construit et démarre l'ensemble de la plateforme.
- Interface et prototype d'authentification : `http://localhost:5173`.
- API NestJS : `http://localhost:3000/api/health`.
- Authentification : `POST /api/auth/register` et `POST /api/auth/login` via le frontend ; les comptes sont stockés dans PostgreSQL avec un mot de passe haché.
- Service IA FastAPI : `http://localhost:8000/docs`.
- PostgreSQL : port hôte `5433` (port conteneur `5432`), base `marketsense`, identifiants de développement `marketsense` / `marketsense_dev`.
- `docker compose ps` vérifie l'état des services ; `docker compose logs -f` suit leurs journaux.
- `docker compose down` arrête les services sans supprimer les données PostgreSQL.

Les données affichées dans l'interface sont des exemples de démonstration. Aucun résultat de prédiction ou flux d'actualité réel n'est fourni à ce stade. Les prédictions devront être évaluées et versionnées avant tout usage opérationnel.

## Structure

`apps/web` contient l'interface React, `apps/api` l'API métier NestJS, `apps/ai` le service Python/FastAPI et `docs/image` les diagrammes de conception fournis.

## Analyse fondamentale

Les consultations sont publiques :

- `GET /api/fundamental-analysis/stats`
- `GET /api/fundamental-analysis/status`
- `GET /api/fundamental-analysis/latest`
- `GET /api/news/:id/analysis/status`

Le déclenchement manuel `POST /api/news/:id/analyze` reste protégé par JWT et rôle `ADMIN`. Les réponses publiques masquent les champs internes de lease, de retry et d'usage. Le contrat détaillé, les filtres, les exemples et les limites sont documentés dans [`docs/fundamental-analysis-api.md`](docs/fundamental-analysis-api.md).
