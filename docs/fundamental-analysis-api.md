# API d'analyse fondamentale

Préfixe global : `/api`.

Les routes de lecture sont publiques, sans `JwtAuthGuard`. Seul le déclenchement manuel d'une analyse reste protégé par JWT + rôle `ADMIN`. Ces routes ne contactent jamais le service IA ni Gemini.

## Routes

| Méthode | Route | Description |
| --- | --- | --- |
| `GET` | `/api/fundamental-analysis/stats` | Statistiques de couverture, statuts, taux et activité. |
| `GET` | `/api/fundamental-analysis/status` | État de la file, des reprises et des échecs, avec état worker explicite. |
| `GET` | `/api/fundamental-analysis/latest` | Dernières analyses avec article joint, filtres et pagination. |
| `GET` | `/api/news/:id/analysis/status` | Statut agrégé d'un article et dernière analyse sûre. |
| `GET` | `/api/news/:id/analysis` | Dernière analyse d'un article, sans champs internes. |
| `GET` | `/api/news/:id/analyses` | Historique des analyses d'un article, sans champs internes. |
| `POST` | `/api/news/:id/analyze` | Déclenche une analyse. JWT + `ADMIN` requis. |

## Paramètres communs

`stats` et `latest` acceptent :

| Paramètre | Type | Contraintes |
| --- | --- | --- |
| `from` | date ISO 8601 | Début inclusif. Une date seule (`2026-12-01`) devient `00:00:00.000Z`. |
| `to` | date ISO 8601 | Fin inclusive. Une date seule devient `23:59:59.999Z`. |
| `model` | chaîne | 64 caractères maximum, valeur vide ignorée. |
| `promptVersion` | chaîne | 32 caractères maximum, valeur vide ignorée. |

Les filtres de date portent sur `fundamental_analyses.created_at`. Si `from` est postérieur à `to`, l'API répond `400`.

`latest` accepte en plus :

| Paramètre | Type | Contraintes |
| --- | --- | --- |
| `page` | entier | `1` à `100000`, défaut `1`. |
| `limit` | entier | `1` à `100`, défaut `20`. |
| `status` | énumération | `PENDING`, `RUNNING`, `SUCCESS`, `FAILED`, `SKIPPED`. |
| `sentiment` | énumération | `POSITIVE`, `NEGATIVE`, `NEUTRAL`. |
| `goldImpact` | énumération | `BULLISH`, `BEARISH`, `NEUTRAL`. |
| `impactLevel` | énumération | `LOW`, `MEDIUM`, `HIGH`. |

Les énumérations vides sont ignorées. Une valeur inconnue ou une borne dépassée produit une réponse `400`.

## `GET /api/fundamental-analysis/stats`

Sémantique :

- `analyses.total` et les compteurs par statut portent sur les analyses filtrées.
- `articles.analyzed` est le nombre d'articles distincts dans les analyses filtrées.
- `articles.withSuccess` est le nombre d'articles distincts avec au moins une analyse `SUCCESS` filtrée.
- `articles.eligible` est le nombre total d'articles de `news_articles`, indépendamment des filtres.
- `articles.notAnalyzed = max(0, eligible - analyzed)`.
- `successRate = success / total analyses * 100`.
- `failureRate = failed / total analyses * 100`.
- `coverageRate = analyzed / eligible * 100`.
- Les taux sont arrondis à 2 décimales et valent `0` si le dénominateur est nul.
- `activity.today`, `last7Days` et `last30Days` utilisent `created_at`.

Exemple :

```json
{
  "generatedAt": "2026-12-09T12:00:00.000Z",
  "filters": {
    "from": null,
    "to": null,
    "model": "gemini-3.5-flash-lite",
    "promptVersion": "fundamental-v1"
  },
  "articles": {
    "eligible": 120,
    "analyzed": 90,
    "withSuccess": 72,
    "notAnalyzed": 30
  },
  "analyses": {
    "total": 110,
    "pending": 5,
    "running": 1,
    "success": 72,
    "failed": 28,
    "skipped": 4,
    "byStatus": {
      "PENDING": 5,
      "RUNNING": 1,
      "SUCCESS": 72,
      "FAILED": 28,
      "SKIPPED": 4
    }
  },
  "rates": {
    "successRate": 65.45,
    "failureRate": 25.45,
    "coverageRate": 75,
    "denominator": "TOTAL_ANALYSES"
  },
  "activity": {
    "today": 3,
    "last7Days": 40,
    "last30Days": 95
  }
}
```

## `GET /api/fundamental-analysis/status`

Sémantique :

- Les compteurs sont globaux, sans filtre de date, de modèle ou de prompt.
- `pendingQueueSize` compte les `PENDING` dont `attempt_count < maxAttempts` et dont `next_attempt_at` est nul ou dû.
- `retryEligibleFailures` compte les `FAILED` avec tentatives restantes, `next_attempt_at` dû et code d'erreur reconnu comme réessayable.
- `exhaustedFailures` compte les `FAILED` avec `attempt_count >= maxAttempts`.
- `oldestPendingAt` est le plus ancien `created_at` des `PENDING`.
- `latestSuccessAt` est le plus récent `analyzed_at` des `SUCCESS`.
- `latestFailedAt` est le plus récent `updated_at` des `FAILED`.
- `worker.state` vaut toujours `UNAVAILABLE` avec `enabled: null` : l'API ne prétend pas connaître l'état du processus worker.

Exemple :

```json
{
  "generatedAt": "2026-12-09T12:00:00.000Z",
  "worker": {
    "state": "UNAVAILABLE",
    "enabled": null,
    "reason": "L'état d'exécution du worker n'est pas exposé de manière fiable par cette instance API."
  },
  "database": {
    "counts": {
      "total": 110,
      "pending": 5,
      "running": 1,
      "success": 72,
      "failed": 28,
      "skipped": 4,
      "byStatus": {
        "PENDING": 5,
        "RUNNING": 1,
        "SUCCESS": 72,
        "FAILED": 28,
        "SKIPPED": 4
      }
    },
    "pendingQueueSize": 3,
    "retryEligibleFailures": 2,
    "exhaustedFailures": 6,
    "oldestPendingAt": "2026-12-09T11:40:00.000Z",
    "latestSuccessAt": "2026-12-09T11:58:00.000Z",
    "latestFailedAt": "2026-12-09T11:57:00.000Z"
  }
}
```

## `GET /api/fundamental-analysis/latest`

Tri : `updated_at DESC`, puis `created_at DESC`, puis `id DESC`.

Chaque ligne contient l'analyse sûre, un `summary` et l'article joint. `summary` reprend `economic_explanation`, sinon `confidence_explanation`, tronqué à 500 caractères.

```json
{
  "data": [
    {
      "id": "2a75d014-8b40-4f6f-9a39-2f8e7f43ca01",
      "newsArticleId": "dbf6c6f1-13a4-44d1-8b64-4f64b07c5f7a",
      "status": "SUCCESS",
      "sentiment": "POSITIVE",
      "goldImpact": "BULLISH",
      "impactLevel": "HIGH",
      "confidence": 78,
      "confidenceExplanation": "Signal clair.",
      "economicExplanation": "Baisse des taux attendue.",
      "uncertainty": "Révision possible des données.",
      "keyFactors": ["Fed dovish", "Dollar faible"],
      "model": "gemini-3.5-flash-lite",
      "provider": "gemini",
      "promptVersion": "fundamental-v1",
      "latencyMs": 1240,
      "analyzedAt": "2026-12-09T11:58:00.000Z",
      "createdAt": "2026-12-09T11:57:50.000Z",
      "updatedAt": "2026-12-09T11:58:00.000Z",
      "summary": "Baisse des taux attendue.",
      "article": {
        "id": "dbf6c6f1-13a4-44d1-8b64-4f64b07c5f7a",
        "title": "Gold rises as yields fall",
        "sourceName": "Example News",
        "sourceUrl": "https://example.com/gold-rises",
        "publishedAt": "2026-12-09T10:00:00.000Z",
        "category": "GOLD"
      }
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1,
    "hasNext": false,
    "hasPrev": false
  }
}
```

## `GET /api/news/:id/analysis/status`

Si l'article n'existe pas : `404`.

Précédence du statut agrégé :

`RUNNING` > `PENDING` > `SUCCESS` > `FAILED` > `SKIPPED` > `NOT_ANALYZED`.

`counts` porte sur toutes les versions. `latestAnalysis` est choisie par `created_at DESC`, `id DESC`.

```json
{
  "newsArticleId": "dbf6c6f1-13a4-44d1-8b64-4f64b07c5f7a",
  "status": "SUCCESS",
  "hasAnalysis": true,
  "hasSuccessfulAnalysis": true,
  "counts": {
    "total": 2,
    "pending": 0,
    "running": 0,
    "success": 1,
    "failed": 1,
    "skipped": 0,
    "byStatus": {
      "PENDING": 0,
      "RUNNING": 0,
      "SUCCESS": 1,
      "FAILED": 1,
      "SKIPPED": 0
    }
  },
  "latestAnalysis": {
    "id": "2a75d014-8b40-4f6f-9a39-2f8e7f43ca01",
    "newsArticleId": "dbf6c6f1-13a4-44d1-8b64-4f64b07c5f7a",
    "status": "SUCCESS",
    "sentiment": "POSITIVE",
    "goldImpact": "BULLISH",
    "impactLevel": "HIGH",
    "confidence": 78,
    "confidenceExplanation": "Signal clair.",
    "economicExplanation": "Baisse des taux attendue.",
    "uncertainty": "Révision possible des données.",
    "keyFactors": ["Fed dovish", "Dollar faible"],
    "model": "gemini-3.5-flash-lite",
    "provider": "gemini",
    "promptVersion": "fundamental-v1",
    "latencyMs": 1240,
    "analyzedAt": "2026-12-09T11:58:00.000Z",
    "createdAt": "2026-12-09T11:57:50.000Z",
    "updatedAt": "2026-12-09T11:58:00.000Z"
  }
}
```

Sans analyse :

```json
{
  "newsArticleId": "dbf6c6f1-13a4-44d1-8b64-4f64b07c5f7a",
  "status": "NOT_ANALYZED",
  "hasAnalysis": false,
  "hasSuccessfulAnalysis": false,
  "counts": {
    "total": 0,
    "pending": 0,
    "running": 0,
    "success": 0,
    "failed": 0,
    "skipped": 0,
    "byStatus": {
      "PENDING": 0,
      "RUNNING": 0,
      "SUCCESS": 0,
      "FAILED": 0,
      "SKIPPED": 0
    }
  },
  "latestAnalysis": null
}
```

## Données exposées

Les réponses publiques ne contiennent jamais :

- `leaseToken`
- `usage`
- `attemptCount`
- `errorCode`
- `errorMessage`
- `nextAttemptAt`

Ces champs restent disponibles uniquement dans les objets internes du repository, du service et du worker.

## Codes d'erreur HTTP

| Code | Cas |
| --- | --- |
| `400` | Paramètre invalide, énumération inconnue, borne dépassée, `from > to`. |
| `404` | Article ou analyse introuvable. |
| `409` | Analyse déjà en cours lors d'un déclenchement manuel. |
| `500` | Erreur interne de traitement. |
| `503` | Service IA non configuré lors d'un déclenchement manuel. |

## Tests

Les tests DB exigent une base isolée dont le nom contient `test` :

```powershell
$env:TEST_DATABASE_URL = "postgres://marketsense:<mot-de-passe>@localhost:5433/marketsense_test"
npm run build --workspace @marketsense/api
node --test --test-concurrency=1 apps/api/test/*.test.cjs
```

Les tests DB refusent `marketsense`, `postgres`, `template0` et `template1`. Aucun repli vers `DATABASE_URL` n'est autorisé.

## Limites

- Aucune migration `001` à `004` n'est modifiée ni ajoutée.
- `coverageRate` peut être faible sur une base historique car tous les articles sont éligibles.
- Les statistiques globales `status` peuvent être coûteuses sur de très gros volumes. Les index existants couvrent les statuts, `next_attempt_at`, `analyzed_at` et les clés de version, mais pas `created_at`, `updated_at`, `model` ni `prompt_version`.
