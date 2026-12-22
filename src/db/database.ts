import type { Database as SqlJsDatabase, SqlJsStatic, SqlValue } from 'sql.js';
import { MIGRATIONS, seedCategoriesSql } from './schema';

/** L'archivio viene da una versione più recente dell'app: aprirlo qui rischierebbe di rovinarlo. */
export class NewerSchemaError extends Error {
  constructor() {
    super('Questi dati vengono da una versione più recente di Quadra. Aggiorna l’app (chiudila e riaprila con la rete attiva) e riprova.');
  }
}

export type Param = string | number | null | Uint8Array;

/** Involucro sottile su sql.js: query tipizzate, transazioni, avviso a ogni modifica. */
export class Db {
  private listeners = new Set<() => void>();

  constructor(private readonly raw: SqlJsDatabase) {
    raw.run('PRAGMA foreign_keys = ON');
  }

  static create(SQL: SqlJsStatic, data?: Uint8Array): Db {
    const db = new Db(data ? new SQL.Database(data) : new SQL.Database());
    db.migrate();
    return db;
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Dentro una prova (dryRun) nessuno va avvisato: le scritture verranno annullate. */
  private dry = 0;

  private changed() {
    if (this.dry > 0) return;
    for (const fn of this.listeners) fn();
  }

  all<T = Record<string, SqlValue>>(sql: string, params: Param[] = []): T[] {
    const stmt = this.raw.prepare(sql);
    try {
      stmt.bind(params);
      const out: T[] = [];
      while (stmt.step()) out.push(stmt.getAsObject() as T);
      return out;
    } finally {
      stmt.free();
    }
  }

  get<T = Record<string, SqlValue>>(sql: string, params: Param[] = []): T | undefined {
    return this.all<T>(sql, params)[0];
  }

  /** Esegue una scrittura e restituisce l'id dell'ultima riga inserita. */
  run(sql: string, params: Param[] = [], notify = true): number {
    this.raw.run(sql, params);
    const id = Number(this.raw.exec('SELECT last_insert_rowid()')[0]?.values[0][0] ?? 0);
    if (notify) this.changed();
    return id;
  }

  changes(): number {
    return this.raw.getRowsModified();
  }

  private txDepth = 0;

  /** Più scritture tutte insieme: o vanno tutte a buon fine o nessuna. Si può annidare (savepoint). */
  transaction<T>(fn: () => T): T {
    if (this.txDepth > 0) {
      const sp = `sp${this.txDepth}`;
      this.raw.run(`SAVEPOINT ${sp}`);
      this.txDepth++;
      try {
        const r = fn();
        this.raw.run(`RELEASE ${sp}`);
        return r;
      } catch (e) {
        this.raw.run(`ROLLBACK TO ${sp}`);
        this.raw.run(`RELEASE ${sp}`);
        throw e;
      } finally {
        this.txDepth--;
      }
    }
    this.raw.run('BEGIN');
    this.txDepth = 1;
    try {
      const r = fn();
      this.raw.run('COMMIT');
      this.txDepth = 0;
      this.changed();
      return r;
    } catch (e) {
      this.txDepth = 0;
      this.raw.run('ROLLBACK');
      throw e;
    }
  }

  /**
   * Prova delle scritture e poi le annulla tutte (anteprima di un import): restituisce il risultato di fn
   * senza toccare i dati e senza avvisare nessuno.
   */
  dryRun<T>(fn: () => T): T {
    const sp = `dry${this.txDepth}`;
    const outer = this.txDepth === 0;
    this.raw.run(outer ? 'BEGIN' : `SAVEPOINT ${sp}`);
    const depth = this.txDepth;
    this.txDepth++;
    this.dry++;
    try {
      return fn();
    } finally {
      this.dry--;
      this.txDepth = depth;
      if (outer) this.raw.run('ROLLBACK');
      else {
        this.raw.run(`ROLLBACK TO ${sp}`);
        this.raw.run(`RELEASE ${sp}`);
      }
    }
  }

  export(): Uint8Array {
    return this.raw.export();
  }

  close() {
    this.raw.close();
  }

  getMeta(key: string): string | null {
    return this.get<{ value: string }>('SELECT value FROM meta WHERE key = ?', [key])?.value ?? null;
  }

  setMeta(key: string, value: string) {
    this.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value]);
  }

  private schemaVersion(): number {
    const hasMeta = this.get("SELECT name FROM sqlite_master WHERE type='table' AND name='meta'");
    if (!hasMeta) return 0;
    return Number(this.getMeta('schema_version') ?? 0);
  }

  private migrate() {
    const from = this.schemaVersion();
    if (from > MIGRATIONS.length) throw new NewerSchemaError();
    if (from >= MIGRATIONS.length) return;
    this.raw.run('BEGIN');
    try {
      for (let v = from; v < MIGRATIONS.length; v++) this.raw.exec(MIGRATIONS[v]);
      if (from === 0) for (const s of seedCategoriesSql()) this.raw.run(s.sql, s.params);
      this.raw.run(
        "INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [String(MIGRATIONS.length)],
      );
      this.raw.run('COMMIT');
    } catch (e) {
      this.raw.run('ROLLBACK');
      throw e;
    }
  }
}
