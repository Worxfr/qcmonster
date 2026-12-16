import { Component, type ReactNode } from 'react';
import { APP } from '../errors';
import { ReportProblem } from './ReportProblem';

/** Filet racine: une exception de rendu ne laisse jamais un ecran blanc (QCM-APP-01, avec Recharger et Retour a l'accueil). Aucun texte d'exception n'est affiche. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="page">
        <p role="alert" className="error">{APP.message as string}</p>
        <p className="err-code"><span>{APP.code}</span></p>
        <div className="err-actions">
          <button className="btn" onClick={() => window.location.reload()}>Recharger la page</button>
          <a className="btn btn-ghost" href="#/" onClick={() => window.setTimeout(() => window.location.reload(), 0)}>Retour à l'accueil</a>
          <ReportProblem described={{ code: APP.code, message: APP.message as string, actions: APP.actions }} />
        </div>
      </main>
    );
  }
}
