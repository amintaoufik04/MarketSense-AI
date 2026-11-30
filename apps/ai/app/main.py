from datetime import datetime, timezone

from fastapi import FastAPI

app = FastAPI(
    title="MarketSense AI",
    description="Service IA pour l'analyse fondamentale XAUUSD.",
    version="0.1.0",
)


@app.get("/health")
def health():
    return {
        "service": "marketsense-ai",
        "status": "ok",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/v1/predictions/sessions")
def prediction_sessions():
    """Contrat initial: aucune prédiction n'est exposée sans modèle validé."""
    return {
        "status": "not_configured",
        "message": "Aucun modèle validé n'est encore configuré.",
        "sessions": ["ASIAN", "LONDON", "NEW_YORK"],
        "predictions": [],
    }
