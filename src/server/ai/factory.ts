import type { AppConfig } from '../config/schema.js';

export function contextBudget(ai: AppConfig['ai']): number {
  return ai.tokenLimit;
}

export interface EmbeddingSpec {
  provider: AppConfig['rag']['embeddingProvider'];
  model: string;
}

export function embeddingSpec(cfg: AppConfig): EmbeddingSpec {
  return cfg.rag.embeddingProvider === 'none' ? { provider: 'none', model: '' } : { provider: 'nimi', model: 'text.embed' };
}
