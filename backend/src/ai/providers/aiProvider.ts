export interface AiToolDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_call_id?: string;
  name?: string;
}

export interface AiProviderResponse {
  content: string;
  toolCalls: Array<{
    id: string;
    name: string;
    arguments: Record<string, unknown>;
  }>;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface ProviderCredentials {
  provider: 'OPENAI' | 'ANTHROPIC' | 'GEMINI' | 'OLLAMA' | 'CUSTOM_OPENAI';
  apiKey?: string | null;
  baseUrl?: string | null;
  modelName: string;
}

export async function callAiProvider(params: {
  creds: ProviderCredentials;
  messages: AiChatMessage[];
  tools: AiToolDeclaration[];
}): Promise<AiProviderResponse> {
  const { creds, messages, tools } = params;

  if (creds.provider === 'OPENAI' || creds.provider === 'CUSTOM_OPENAI' || creds.provider === 'OLLAMA') {
    const base =
      creds.baseUrl?.replace(/\/$/, '') ||
      (creds.provider === 'OLLAMA' ? 'http://127.0.0.1:11434/v1' : 'https://api.openai.com/v1');
    const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;

    const bodyPayload: Record<string, unknown> = {
      model: creds.modelName,
      messages,
      temperature: 0.3,
    };
    if (tools.length > 0) {
      bodyPayload.tools = tools.map((t) => ({
        type: 'function',
        function: { name: t.name, description: t.description, parameters: t.parameters },
      }));
      bodyPayload.tool_choice = 'auto';
    }

    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(creds.apiKey ? { Authorization: `Bearer ${creds.apiKey}` } : {}),
      },
      body: JSON.stringify(bodyPayload),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`${creds.provider} API error ${resp.status}: ${errText.slice(0, 200)}`);
    }

    const data = (await resp.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{ id?: string; function?: { name: string; arguments: string } }>;
        };
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };

    const msg = data.choices?.[0]?.message;
    const toolCalls = (msg?.tool_calls ?? []).map((tc, idx) => {
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(tc.function?.arguments || '{}') as Record<string, unknown>;
      } catch {
        parsed = {};
      }
      return { id: tc.id || `tc_${idx}`, name: tc.function?.name || '', arguments: parsed };
    });

    return {
      content: msg?.content || '',
      toolCalls,
      usage: {
        promptTokens: data.usage?.prompt_tokens ?? 0,
        completionTokens: data.usage?.completion_tokens ?? 0,
        totalTokens: data.usage?.total_tokens ?? 0,
      },
    };
  }

  if (creds.provider === 'GEMINI') {
    const key = creds.apiKey;
    if (!key) throw new Error('Gemini API key missing');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      creds.modelName
    )}:generateContent?key=${encodeURIComponent(key)}`;

    const sysMsg = messages.find((m) => m.role === 'system')?.content || '';
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    const gemPayload: Record<string, unknown> = {
      systemInstruction: sysMsg ? { parts: [{ text: sysMsg }] } : undefined,
      contents,
    };
    if (tools.length > 0) {
      gemPayload.tools = [
        {
          functionDeclarations: tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          })),
        },
      ];
    }

    let resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(gemPayload),
    });
    if (resp.status === 503 || resp.status === 429) {
      await new Promise((r) => setTimeout(r, 900));
      resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(gemPayload),
      });
    }

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`Gemini error ${resp.status}: ${errText.slice(0, 200)}`);
    }
    const data = (await resp.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string; functionCall?: { name: string; args?: Record<string, unknown> } }>;
        };
      }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
    };

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const text = parts.filter((p) => p.text).map((p) => p.text).join('\n');
    const toolCalls = parts
      .filter((p) => p.functionCall)
      .map((p, i) => ({
        id: `gem_${i}`,
        name: p.functionCall!.name,
        arguments: p.functionCall!.args ?? {},
      }));

    return {
      content: text,
      toolCalls,
      usage: {
        promptTokens: data.usageMetadata?.promptTokenCount ?? 0,
        completionTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
        totalTokens: data.usageMetadata?.totalTokenCount ?? 0,
      },
    };
  }

  if (creds.provider === 'ANTHROPIC') {
    const key = creds.apiKey;
    if (!key) throw new Error('Anthropic API key missing');
    const sysMsg = messages.find((m) => m.role === 'system')?.content || '';
    const msgs = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));

    const antPayload: Record<string, unknown> = {
      model: creds.modelName,
      max_tokens: 1024,
      system: sysMsg,
      messages: msgs,
    };
    if (tools.length > 0) {
      antPayload.tools = tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      }));
    }

    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(antPayload),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`Anthropic error ${resp.status}: ${errText.slice(0, 200)}`);
    }
    const data = (await resp.json()) as {
      content?: Array<{ type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    const text = (data.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    const toolCalls = (data.content ?? [])
      .filter((c) => c.type === 'tool_use')
      .map((c, idx) => ({
        id: c.id || `ant_${idx}`,
        name: c.name || '',
        arguments: c.input ?? {},
      }));

    return {
      content: text,
      toolCalls,
      usage: {
        promptTokens: data.usage?.input_tokens ?? 0,
        completionTokens: data.usage?.output_tokens ?? 0,
        totalTokens: (data.usage?.input_tokens ?? 0) + (data.usage?.output_tokens ?? 0),
      },
    };
  }

  throw new Error(`Unsupported AI provider: ${creds.provider}`);
}
