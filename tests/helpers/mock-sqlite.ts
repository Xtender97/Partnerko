/// <reference types="node" />
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';

function normalizeBindParams(params: unknown[]): SQLInputValue[] {
  const list = params.length === 1 && Array.isArray(params[0]) ? params[0] : params;
  return list.map((value): SQLInputValue => {
    if (value === undefined || value === null) {
      return null;
    }
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'bigint' ||
      value instanceof Uint8Array
    ) {
      return value;
    }
    return String(value);
  });
}

export class MockSQLiteDatabase {
  readonly raw = new DatabaseSync(':memory:');
  runAsyncCalls = 0;
  private txDepth = 0;

  async execAsync(source: string): Promise<void> {
    this.raw.exec(source);
  }

  async getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null> {
    const statement = this.raw.prepare(source);
    const row = statement.get(...normalizeBindParams(params));
    return (row as T | undefined) ?? null;
  }

  async getAllAsync<T>(source: string, ...params: unknown[]): Promise<T[]> {
    const statement = this.raw.prepare(source);
    return statement.all(...normalizeBindParams(params)) as T[];
  }

  async runAsync(
    source: string,
    ...params: unknown[]
  ): Promise<{ changes: number; lastInsertRowId: number }> {
    this.runAsyncCalls += 1;
    const statement = this.raw.prepare(source);
    const result = statement.run(...normalizeBindParams(params));
    return {
      changes: Number(result.changes),
      lastInsertRowId: Number(result.lastInsertRowid),
    };
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    const isOuter = this.txDepth === 0;
    this.txDepth += 1;
    if (isOuter) {
      this.raw.exec('BEGIN');
    }
    try {
      await task();
      if (isOuter) {
        this.raw.exec('COMMIT');
      }
    } catch (error) {
      if (isOuter) {
        try {
          this.raw.exec('ROLLBACK');
        } catch {
          // Ignore rollback failure if transaction already aborted.
        }
      }
      throw error;
    } finally {
      this.txDepth -= 1;
    }
  }

  resetRunCounter(): void {
    this.runAsyncCalls = 0;
  }

  asSQLiteDatabase(): SQLiteDatabase {
    return this as unknown as SQLiteDatabase;
  }

  close(): void {
    this.raw.close();
  }
}

export async function createTestDatabase(): Promise<MockSQLiteDatabase> {
  const { initializeDatabase } = await import('@/storage/database');
  const mockDb = new MockSQLiteDatabase();
  await initializeDatabase(mockDb.asSQLiteDatabase());
  return mockDb;
}
