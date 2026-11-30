import React, { FormEvent, useState } from "react";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  ShieldCheck,
} from "lucide-react";
import type { AuthSession } from "./authTypes";

type AuthMode = "login" | "register" | "reset";

export default function AuthScreen({
  onLogin,
}: {
  onLogin: (session: AuthSession) => void;
}) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isRegister = mode === "register";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");
    if (mode === "reset") {
      setNotice(
        "La réinitialisation par email n’est pas encore disponible. Contactez l’administrateur.",
      );
      return;
    }
    const formData = new FormData(event.currentTarget);
    const payload = {
      fullName: String(formData.get("fullName") ?? ""),
      email: String(formData.get("email") ?? ""),
      password: String(formData.get("password") ?? ""),
    };
    setIsSubmitting(true);
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) {
        const reason = Array.isArray(result.message)
          ? result.message.join(" ")
          : result.message;
        throw new Error(
          reason || "La connexion au service a échoué. Réessayez.",
        );
      }
      onLogin({ accessToken: result.accessToken, user: result.user });
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "Impossible de joindre le serveur. Vérifiez que les services Docker sont démarrés.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function changeMode(next: AuthMode) {
    setNotice("");
    setMode(next);
  }

  return (
    <main className="auth-page">
      <div className="auth-backdrop" aria-hidden="true">
        <div className="glow glow-one" />
        <div className="glow glow-two" />
        <div className="grid-glow" />
      </div>
      <header className="auth-header">
        <a className="auth-brand" href="#home" aria-label="MarketSense AI">
          <span className="auth-brand-mark">
            <Activity size={19} />
          </span>
          <span>
            <b>MarketSense</b>
            <small>INTELLIGENCE PLATFORM</small>
          </span>
        </a>
        <div className="auth-header-right">
          <span>Vous découvrez la plateforme ?</span>
          <button
            className="auth-outline-button"
            onClick={() => changeMode(isRegister ? "login" : "register")}
          >
            {isRegister ? "Se connecter" : "Créer un compte"}
          </button>
        </div>
      </header>

      <section className="auth-layout auth-layout--single">
        <div className="auth-card-wrap">
          <div className="auth-card">
            {mode === "reset" ? (
              <>
                <button
                  className="back-link"
                  onClick={() => changeMode("login")}
                >
                  <ArrowLeft size={14} /> Retour à la connexion
                </button>
                <div className="auth-card-icon">
                  <Mail size={19} />
                </div>
                <div className="auth-card-kicker">RÉINITIALISATION</div>
                <h2>Mot de passe oublié ?</h2>
                <p className="auth-card-description">
                  Indiquez l’adresse email de votre compte. Nous vous guiderons
                  pour le réinitialiser.
                </p>
                <form onSubmit={submit}>
                  <label htmlFor="reset-email">Adresse email</label>
                  <div className="input-wrap">
                    <Mail size={16} />
                    <input
                      id="reset-email"
                      type="email"
                      placeholder="vous@exemple.com"
                      required
                      autoComplete="email"
                    />
                  </div>
                  {notice && (
                    <div className="auth-notice" role="status">
                      {notice}
                    </div>
                  )}
                  <button className="auth-submit" type="submit">
                    Continuer <ArrowRight size={16} />
                  </button>
                </form>
              </>
            ) : (
              <>
                <div className="auth-card-icon">
                  <LockKeyhole size={19} />
                </div>
                <div className="auth-card-kicker">
                  {isRegister ? "REJOIGNEZ MARKETSENSE" : "BON RETOUR"}
                </div>
                <h2>{isRegister ? "Créer votre compte" : "Connectez-vous"}</h2>
                <p className="auth-card-description">
                  {isRegister
                    ? "Créez votre espace trader pour accéder aux analyses."
                    : "Accédez à votre espace d’analyse XAUUSD."}
                </p>
                <form onSubmit={submit}>
                  {isRegister && (
                    <>
                      <label htmlFor="full-name">Nom complet</label>
                      <div className="input-wrap">
                        <input
                          id="full-name"
                          name="fullName"
                          type="text"
                          placeholder="Ex. Amine Mansouri"
                          required
                          minLength={2}
                          autoComplete="name"
                        />
                      </div>
                    </>
                  )}
                  <label htmlFor="auth-email">Adresse email</label>
                  <div className="input-wrap">
                    <Mail size={16} />
                    <input
                      id="auth-email"
                      name="email"
                      type="email"
                      placeholder="vous@exemple.com"
                      required
                      autoComplete="email"
                    />
                  </div>
                  <div className="password-label">
                    <label htmlFor="auth-password">Mot de passe</label>
                    {!isRegister && (
                      <button type="button" onClick={() => changeMode("reset")}>
                        Mot de passe oublié ?
                      </button>
                    )}
                  </div>
                  <div className="input-wrap">
                    <LockKeyhole size={16} />
                    <input
                      id="auth-password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      placeholder={
                        isRegister
                          ? "8 caractères minimum"
                          : "Saisissez votre mot de passe"
                      }
                      required
                      minLength={isRegister ? 8 : undefined}
                      autoComplete={
                        isRegister ? "new-password" : "current-password"
                      }
                    />
                    <button
                      className="visibility-toggle"
                      type="button"
                      aria-label={
                        showPassword
                          ? "Masquer le mot de passe"
                          : "Afficher le mot de passe"
                      }
                      onClick={() => setShowPassword(!showPassword)}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  {isRegister && (
                    <label className="terms-check">
                      <input type="checkbox" required />
                      <span>
                        J’accepte les conditions d’utilisation et la politique
                        de confidentialité.
                      </span>
                    </label>
                  )}
                  {notice && (
                    <div className="auth-notice auth-error" role="alert">
                      {notice}
                    </div>
                  )}
                  <button
                    className="auth-submit"
                    type="submit"
                    disabled={isSubmitting}
                  >
                    {isSubmitting
                      ? "Traitement en cours…"
                      : isRegister
                        ? "Créer mon compte"
                        : "Se connecter"}{" "}
                    {!isSubmitting && <ArrowRight size={16} />}
                  </button>
                </form>
                {!isRegister && (
                  <div className="auth-switch">
                    Vous n’avez pas encore de compte ?{" "}
                    <button onClick={() => changeMode("register")}>
                      Créer un compte
                    </button>
                  </div>
                )}
                {isRegister && (
                  <div className="auth-switch">
                    Vous avez déjà un compte ?{" "}
                    <button onClick={() => changeMode("login")}>
                      Se connecter
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
          <div className="auth-security">
            <ShieldCheck size={14} /> Vos données seront protégées par une
            authentification sécurisée.
          </div>
        </div>
      </section>
      <footer className="auth-footer">
        <span>© 2026 MarketSense AI</span>
        <span>
          Les analyses sont indicatives et ne constituent pas un conseil
          financier.
        </span>
        <a href="#help">Besoin d’aide ?</a>
      </footer>
    </main>
  );
}
