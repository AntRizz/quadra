// Rete di sicurezza: se una schermata va in errore, l'app non diventa bianca.
// Resta la barra in basso, i dati non si toccano; si può riprovare o tornare al cruscotto.
import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** dove si è rotto (per il messaggio da mandare con Feedback) */
  where: string;
  onHome?: () => void;
  /** a pagina intera (fuori dall'app aperta): offre di ricaricare */
  full?: boolean;
}

export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown) {
    console.warn('Quadra: errore nella schermata', this.props.where, error);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const detail = `${this.props.where}: ${error.message}`.slice(0, 300);
    return (
      <section className={`page crash ${this.props.full ? 'lock' : ''}`} role="alert">
        <div className="card">
          <h2>Questa schermata non si è aperta</h2>
          <p>I tuoi dati sono al sicuro: non è stato cambiato niente. Riprova, oppure torna al cruscotto.</p>
          <p className="small muted crash-detail">Se succede ancora, scrivici da Altro › Feedback con questo testo: <code>{detail}</code></p>
          <div className="modal-actions">
            <button className="btn" onClick={() => this.setState({ error: null })}>Riprova</button>
            {this.props.full ? (
              <button className="btn primary" onClick={() => location.reload()}>Ricarica Quadra</button>
            ) : (
              <button className="btn primary" onClick={() => { this.setState({ error: null }); this.props.onHome?.(); }}>Torna al cruscotto</button>
            )}
          </div>
        </div>
      </section>
    );
  }
}
