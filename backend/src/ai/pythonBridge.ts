import { env } from '../config/env';
import { CircuitBreaker } from '../utils/circuitBreaker';

const analyzeBreaker = new CircuitBreaker(3, 30_000);
const ttsBreaker = new CircuitBreaker(3, 30_000);

export interface PythonAnalyzeResponse {
  intent?: string;
  confidence?: number;
  friendlyReply?: string;
  extracted?: Record<string, unknown>;
}

export async function queryPythonAiEngine(payload: {
  text: string;
  timezone: string;
  assistantName: string;
  locale: string;
  contacts?: Array<{ name: string; phone?: string | null }>;
}): Promise<PythonAnalyzeResponse | null> {
  if (!env.PYTHON_AI_ENGINE_URL || env.NODE_ENV === 'test' || !analyzeBreaker.canExecute()) {
    return null;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    const resp = await fetch(`${env.PYTHON_AI_ENGINE_URL.replace(/\/$/, '')}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) {
      analyzeBreaker.recordFailure();
      return null;
    }
    const json = (await resp.json()) as PythonAnalyzeResponse;
    analyzeBreaker.recordSuccess();
    return json;
  } catch {
    analyzeBreaker.recordFailure();
    return null;
  }
}

export async function synthesizeNeuralTtsViaPython(params: {
  text: string;
  lang?: string;
  gender?: 'female' | 'male';
  rate?: number;
}): Promise<{ buffer: Buffer; voice: string } | null> {
  if (!env.PYTHON_AI_ENGINE_URL || env.NODE_ENV === 'test' || !ttsBreaker.canExecute()) {
    return null;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    const resp = await fetch(`${env.PYTHON_AI_ENGINE_URL.replace(/\/$/, '')}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) {
      ttsBreaker.recordFailure();
      return null;
    }
    const arr = await resp.arrayBuffer();
    if (arr.byteLength < 128) {
      ttsBreaker.recordFailure();
      return null;
    }
    ttsBreaker.recordSuccess();
    return {
      buffer: Buffer.from(arr),
      voice: resp.headers.get('X-Neural-Voice') || 'neural',
    };
  } catch {
    ttsBreaker.recordFailure();
    return null;
  }
}

export async function checkPythonAiHealth(): Promise<{ online: boolean; url: string }> {
  const url = env.PYTHON_AI_ENGINE_URL;
  if (!url) return { online: false, url: '' };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1000);
    const resp = await fetch(`${url.replace(/\/$/, '')}/health`, { signal: controller.signal });
    clearTimeout(timer);
    return { online: resp.ok, url };
  } catch {
    return { online: false, url };
  }
}
