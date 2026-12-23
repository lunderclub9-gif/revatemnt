import React, { useState } from 'react';
import { ShieldCheck, ArrowRight, KeyRound } from 'lucide-react';
import { apiRequest, setMemoryCsrfToken, setMemoryToken } from '../api/client';
import type { UserProfile } from '../types/domain';
import { Button, Field, inputCls } from './ui/Primitives';

interface AuthScreenProps {
  setupRequired: boolean;
  initialNotice?: string | null;
  onAuthenticated: (user: UserProfile, sessionId: string) => void;
}

export function AuthScreen({ setupRequired, initialNotice, onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'setup' | 'login' | 'recover'>(setupRequired ? 'setup' : 'login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [deviceName, setDeviceName] = useState('Poste Windows ERP');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(initialNotice || null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (mode === 'setup') {
      if (password.length < 8) {
        setError('Le mot de passe doit contenir au moins 8 caractères.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Les deux mots de passe ne correspondent pas.');
        return;
      }
      setLoading(true);
      try {
        const res = await apiRequest<{
          token: string;
          csrfToken?: string | null;
          sessionId: string;
          user: UserProfile;
        }>(
          '/api/auth/setup',
          {
            method: 'POST',
            body: JSON.stringify({ fullName, email, password, deviceName, platform: 'WINDOWS_ERP' }),
          }
        );
        setMemoryToken(res.token);
        setMemoryCsrfToken(res.csrfToken ?? null);
        onAuthenticated(res.user, res.sessionId);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur d’activation.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'recover') {
      setLoading(true);
      try {
        const res = await apiRequest<{ message: string }>('/api/auth/recover', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setNotice(res.message);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur lors de la demande.');
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{
        token: string;
        csrfToken?: string | null;
        sessionId: string;
        user: UserProfile;
      }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email, password, deviceName, platform: 'WINDOWS_ERP' }),
        }
      );
      setMemoryToken(res.token);
      setMemoryCsrfToken(res.csrfToken ?? null);
      onAuthenticated(res.user, res.sessionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connexion impossible.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] grid lg:grid-cols-12 items-stretch">
      {/* Visual editorial panel */}
      <div className="relative hidden lg:flex lg:col-span-6 overflow-hidden bg-[var(--bg-nav)]">
        <img
          src="/src/assets/images/auth_coating_atelier_1797956978731.jpg"
          alt="Atelier industriel de revêtements époxy et résine"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#080E19]/95 via-[#080E19]/50 to-[#080E19]/70" />
        <div className="relative z-10 flex flex-col justify-between p-12 w-full">
          <div className="flex items-center gap-3">
            <img src="/icon.svg" alt="" className="h-9 w-9 rounded-xl shadow-lg" />
            <span className="font-display text-2xl font-bold tracking-[0.14em] text-[#38BDF8]">
              REVÊTEMENT
            </span>
          </div>
          <div className="max-w-lg space-y-4">
            <h1 className="font-display text-4xl font-semibold leading-tight tracking-tight text-[#E7EEF8]">
              Pilotage industriel des chantiers de surface.
            </h1>
            <p className="text-sm leading-relaxed text-[#CBD5E1]">
              Résine, Époxy, Sablage, Peinture industrielle et Ponçage — un espace unifié pour la gestion des projets, la facturation HT/TVA/TTC, les stocks et le suivi mobile.
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-xs text-[#94A3B8]">
              <span>ERP Bureau</span>
              <span aria-hidden="true">·</span>
              <span>Compagnon Mobile</span>
              <span aria-hidden="true">·</span>
              <span>Sécurité par rôles</span>
            </div>
          </div>
        </div>
      </div>

      {/* Form panel */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md space-y-8">
          <div className="space-y-2">
            <div className="lg:hidden mb-6 flex items-center gap-2.5">
              <img src="/icon.svg" alt="" className="h-8 w-8 rounded-lg" />
              <span className="font-display text-xl font-bold tracking-[0.14em] text-[var(--accent-text)]">
                REVÊTEMENT
              </span>
            </div>
            <h2 className="font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              {mode === 'setup'
                ? 'Activation de votre espace'
                : mode === 'recover'
                ? 'Récupération de compte'
                : 'Connexion'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {mode === 'setup'
                ? 'Définissez le mot de passe du compte Propriétaire pour démarrer votre entreprise en toute sécurité.'
                : mode === 'recover'
                ? 'Saisissez votre adresse e-mail professionnelle pour solliciter une réinitialisation.'
                : 'Accédez à votre espace REVÊTEMENT avec votre compte professionnel.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'setup' && (
              <Field label="Nom complet du Propriétaire">
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className={inputCls}
                />
              </Field>
            )}

            <Field label="Adresse e-mail professionnelle">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                className={inputCls}
                placeholder="nom@entreprise.dz"
              />
            </Field>

            {mode !== 'recover' && (
              <Field label="Mot de passe">
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                  className={inputCls}
                  placeholder={mode === 'setup' ? 'Minimum 8 caractères' : 'Votre mot de passe'}
                />
              </Field>
            )}

            {mode === 'setup' && (
              <Field label="Confirmer le mot de passe">
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  className={inputCls}
                  placeholder="Répétez le mot de passe"
                />
              </Field>
            )}

            {mode !== 'recover' && (
              <Field label="Nom de cet appareil">
                <input
                  type="text"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  className={inputCls}
                />
              </Field>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger)]"
              >
                {error}
              </div>
            )}

            {notice && (
              <div
                role="status"
                className="rounded-xl border border-[var(--success)]/40 bg-[var(--success-soft)] px-4 py-3 text-xs text-[var(--success)]"
              >
                {notice}
              </div>
            )}

            <Button type="submit" variant="primary" disabled={loading} className="w-full">
              {loading ? (
                'Vérification…'
              ) : mode === 'setup' ? (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  <span>Activer et ouvrir l’ERP</span>
                </>
              ) : mode === 'recover' ? (
                <>
                  <KeyRound className="h-4 w-4" />
                  <span>Envoyer la demande</span>
                </>
              ) : (
                <>
                  <span>Se connecter</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>
          </form>

          <div className="flex items-center justify-between pt-2 text-xs text-[var(--text-secondary)]">
            {mode === 'login' ? (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  setMode('recover');
                }}
                className="hover:text-[var(--accent-text)] transition-colors cursor-pointer"
              >
                Mot de passe oublié ?
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  setMode('login');
                }}
                className="hover:text-[var(--accent-text)] transition-colors cursor-pointer"
              >
                Retour à la connexion
              </button>
            )}
            <span>Connexion chiffrée &amp; session révocable</span>
          </div>
        </div>
      </div>
    </div>
  );
}
