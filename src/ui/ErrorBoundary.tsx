// Rete di sicurezza: se una schermata va in errore, l'app non diventa bianca.
// Resta la barra in basso, i dati non si toccano; si può riprovare o tornare al cruscotto.
import { Component, type ReactNode } from 'react';
import { crashReport, errorSummary, openWhatsApp, rememberError } from '../platform/support';

interface Props {
  children: ReactNode;
  /** dove si è rotto (per il messaggio da mandare con Feedback) */
  where: string;
  onHome?: () => void;
  /** a pagina intera (fuori dall'app aperta): offre di ricaricare */
  full?: boolean;
}

export class ErrorBoundary extends Component<Props, { error: Error | null; summary: string; copied: boolean }> {
  state = { error: null as Error | null, summary: '', copied: false };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown) {
    console.warn('Quadra: errore nella schermata', this.props.where, error);
    rememberError(this.props.where, error);
    this.setState({ summary: errorSummary(this.props.where, error) });
  }

  private report() {
    return crashReport(this.state.summary || `${this.props.where}: ${this.state.error?.message ?? ''}`);
  }

  private async copy() {
    try {
      await navigator.clipboard.writeText(this.report());
      this.setState({ copied: true });
    } catch {
      this.setState({ copied: false });
    }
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
          <p className="small muted crash-detail">Se succede ancora, mandaci il rapporto dell&rsquo;errore: contiene solo dove si è fermata l&rsquo;app, la versione e il modello del telefono, mai i tuoi dati. <code>{detail}</code></p>
          <div className="actions left">
            <button className="btn small" onClick={() => void this.copy()}>{this.state.copied ? '✓ Rapporto copiato' : 'Copia il rapporto dell’errore'}</button>
            <button className="btn small" onClick={() => openWhatsApp(this.report())}>Manda con WhatsApp</button>
          </div>
          <div className="modal-actions">
            <button className="btn" onClick={() => this.setState({ error: null, copied: false })}>Riprova</button>
            {this.props.full ? (
              <button className="btn primary" onClick={() => location.reload()}>Ricarica Quadra</button>
            ) : (
              <button className="btn primary" onClick={() => { this.setState({ error: null, copied: false }); this.props.onHome?.(); }}>Torna al cruscotto</button>
            )}
          </div>
        </div>
      </section>
    );
  }
}
