import type { DatabaseSync } from 'node:sqlite';
import {
  buildDifficultyList,
  buildPrompt,
  callGemini,
  callOpenAI,
  generateDemoQuestions,
  normalizeAIQuestions,
  type GenerateExamInput,
  type GenerateExamResult,
} from '../../shared/aiPrompt.js';
import type { AIProvider, AISettingsPublic } from '../../shared/types.js';

export type { GenerateExamInput, GenerateExamResult };
export { generateDemoQuestions };

interface StoredAIConfig {
  provider: AIProvider;
  apiKey: string;
  model: string;
  baseUrl: string;
  envConfigured: boolean;
}

function getSetting(db: DatabaseSync, key: string): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? '';
}

export function getAIConfig(db: DatabaseSync): StoredAIConfig {
  const dbProvider = getSetting(db, 'ai_provider') as AIProvider | '';
  const dbKey = getSetting(db, 'ai_api_key');
  const dbModel = getSetting(db, 'ai_model');
  const dbBaseUrl = getSetting(db, 'ai_base_url');

  const envProvider = (process.env.AI_PROVIDER?.trim() ?? '') as AIProvider | '';
  const envKey = process.env.AI_API_KEY?.trim() ?? '';
  const envModel = process.env.AI_MODEL?.trim() ?? '';
  const envBaseUrl = process.env.AI_BASE_URL?.trim() ?? '';

  const provider: AIProvider = dbProvider || envProvider || (envKey ? 'gemini' : 'demo');
  const apiKey = dbKey || envKey;
  const defaultModel = provider === 'openai' ? 'gpt-4o-mini' : 'gemini-3.5-flash-lite';
  const model = dbModel || envModel || defaultModel;
  const baseUrl = dbBaseUrl || envBaseUrl || (provider === 'openai' ? 'https://api.openai.com/v1' : '');

  return {
    provider,
    apiKey,
    model,
    baseUrl,
    envConfigured: Boolean(envKey),
  };
}

export function getPublicAISettings(db: DatabaseSync): AISettingsPublic {
  const cfg = getAIConfig(db);
  return {
    provider: cfg.provider,
    model: cfg.model,
    base_url: cfg.baseUrl,
    has_api_key: Boolean(cfg.apiKey),
    env_configured: cfg.envConfigured,
  };
}

export function saveAISettings(
  db: DatabaseSync,
  input: { provider: AIProvider; model?: string; base_url?: string; api_key?: string; clear_api_key?: boolean }
): AISettingsPublic {
  const upsert = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  upsert.run('ai_provider', input.provider);
  if (typeof input.model === 'string') {
    upsert.run('ai_model', input.model.trim());
  }
  if (typeof input.base_url === 'string') {
    upsert.run('ai_base_url', input.base_url.trim());
  }
  if (input.clear_api_key) {
    db.prepare('DELETE FROM settings WHERE key = ?').run('ai_api_key');
  } else if (typeof input.api_key === 'string' && input.api_key.trim().length > 0) {
    upsert.run('ai_api_key', input.api_key.trim());
  }
  return getPublicAISettings(db);
}

export async function generateQuestionsWithAI(
  db: DatabaseSync,
  input: GenerateExamInput
): Promise<GenerateExamResult> {
  const targetDiffs = buildDifficultyList(input);
  const safeCount = targetDiffs.length;
  const normalizedInput: GenerateExamInput = {
    ...input,
    count: safeCount,
  };

  const cfg = getAIConfig(db);
  if (cfg.provider === 'demo' || !cfg.apiKey) {
    return {
      mode: 'demo',
      warning:
        'กำลังใช้โหมดคลังข้อสอบออฟไลน์ (ดึงโจทย์ตามคำสำคัญจากคำอธิบายรายวิชา) — หากต้องการให้ AI เจนโจทย์สดไม่ซ้ำไม่จำกัด กรุณาใส่ Gemini หรือ OpenAI API Key ด้านบน',
      questions: generateDemoQuestions(normalizedInput),
    };
  }

  const prompt = buildPrompt(normalizedInput, targetDiffs);
  try {
    const raw =
      cfg.provider === 'openai'
        ? await callOpenAI(cfg.apiKey, cfg.baseUrl, cfg.model, prompt)
        : await callGemini(cfg.apiKey, cfg.model, prompt);
    const questions = normalizeAIQuestions(raw, normalizedInput.difficulty).slice(0, safeCount);
    return {
      mode: cfg.provider,
      questions,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'AI generation failed';
    throw new Error(`เรียกใช้ AI (${cfg.provider}) ไม่สำเร็จ: ${msg}`);
  }
}
