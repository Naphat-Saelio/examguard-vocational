import {
  buildDifficultyList,
  buildPrompt,
  callGemini,
  callOpenAI,
  generateDemoQuestions,
  normalizeAIQuestions,
  type GenerateExamInput,
  type GenerateExamResult,
} from '../shared/aiPrompt.js';
import type { AIProvider, AISettingsPublic } from '../shared/types.js';
import type { WorkerEnv } from './http.js';

export type { GenerateExamInput, GenerateExamResult };
export { generateDemoQuestions };

interface StoredAIConfig {
  provider: AIProvider;
  apiKey: string;
  model: string;
  baseUrl: string;
  envConfigured: boolean;
}

async function getSettingsMap(env: WorkerEnv): Promise<Map<string, string>> {
  const { results } = await env.DB.prepare(
    "SELECT key, value FROM settings WHERE key IN ('ai_provider', 'ai_api_key', 'ai_model', 'ai_base_url')"
  ).all<{ key: string; value: string }>();
  return new Map(results.map((r) => [r.key, r.value]));
}

export async function getAIConfig(env: WorkerEnv): Promise<StoredAIConfig> {
  const map = await getSettingsMap(env);
  const dbProvider = (map.get('ai_provider') ?? '') as AIProvider | '';
  const dbKey = map.get('ai_api_key') ?? '';
  const dbModel = map.get('ai_model') ?? '';
  const dbBaseUrl = map.get('ai_base_url') ?? '';

  const envProvider = (env.AI_PROVIDER?.trim() ?? '') as AIProvider | '';
  const envKey = env.AI_API_KEY?.trim() ?? '';
  const envModel = env.AI_MODEL?.trim() ?? '';
  const envBaseUrl = env.AI_BASE_URL?.trim() ?? '';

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

export async function getPublicAISettings(env: WorkerEnv): Promise<AISettingsPublic> {
  const cfg = await getAIConfig(env);
  return {
    provider: cfg.provider,
    model: cfg.model,
    base_url: cfg.baseUrl,
    has_api_key: Boolean(cfg.apiKey),
    env_configured: cfg.envConfigured,
  };
}

export async function saveAISettings(
  env: WorkerEnv,
  input: { provider: AIProvider; model?: string; base_url?: string; api_key?: string; clear_api_key?: boolean }
): Promise<AISettingsPublic> {
  const statements: D1PreparedStatement[] = [
    env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind('ai_provider', input.provider),
  ];
  if (typeof input.model === 'string') {
    statements.push(
      env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind('ai_model', input.model.trim())
    );
  }
  if (typeof input.base_url === 'string') {
    statements.push(
      env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(
        'ai_base_url',
        input.base_url.trim()
      )
    );
  }
  if (input.clear_api_key) {
    statements.push(env.DB.prepare('DELETE FROM settings WHERE key = ?').bind('ai_api_key'));
  } else if (typeof input.api_key === 'string' && input.api_key.trim().length > 0) {
    statements.push(
      env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(
        'ai_api_key',
        input.api_key.trim()
      )
    );
  }

  await env.DB.batch(statements);
  return getPublicAISettings(env);
}

export async function generateQuestionsWithAI(
  env: WorkerEnv,
  input: GenerateExamInput
): Promise<GenerateExamResult> {
  const targetDiffs = buildDifficultyList(input);
  const safeCount = targetDiffs.length;
  const normalizedInput: GenerateExamInput = {
    ...input,
    count: safeCount,
  };

  const cfg = await getAIConfig(env);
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
