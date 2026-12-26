# Digidoost System Architecture

## 1. High-Level Flow

```text
[React + PWA Mobile/Laptop Client]
       │ HTTPS / REST / SSE (/api/v1/ai/chat/stream)
       ▼
[Nginx Reverse Proxy] ──► [Express + TypeScript Backend API]
                              ├── AI Orchestrator & OWASP Guardrails
                              │     ├── Python AI Sidecar (:8001 /analyze)
                              │     ├── Multi-Provider Adapter (OpenAI / Gemini / Anthropic / Ollama)
                              │     └── Controlled Backend Tool Registry (no raw SQL)
                              ├── Prisma ORM ──► [MySQL 8.0+ InnoDB utf8mb4 (37 tables)]
                              ├── BullMQ Queue ──► [Redis] ──► [Reminder Worker]
                              └── Notification Adapters (In-App, Web Push, Email, WhatsApp Cloud API, SMS)
```

## 2. Database Design (`backend/prisma/schema.prisma`)

All 37 tables use MySQL InnoDB (`utf8mb4`):
- **Identity & Security**: `users`, `user_profiles`, `user_preferences`, `refresh_tokens`, `email_verification_tokens`, `password_reset_tokens`, `data_export_jobs`, `account_deletion_jobs`
- **AI Companion & Memory**: `ai_personas`, `ai_provider_configs`, `conversations`, `messages`, `memories`, `ai_memory_sources`, `ai_tool_executions`, `ai_usage_logs`, `attachments`
- **Schedules & Daily PA**: `reminders`, `reminder_logs`, `recurring_schedules`, `tasks`, `calendar_events`, `routines`, `routine_logs`, `notes`
- **Finance & Auditable Debt Ledger**: `categories`, `transactions`, `budgets`, `contacts` (includes `whatsapp_number` and `upi_id`), `debts`, `debt_payments`
- **Notifications & Idempotency**: `notifications`, `notification_deliveries`, `notification_templates`, `push_subscriptions`, `job_executions`, `idempotency_keys`

All monetary fields use `DECIMAL(19, 4)`. Debt repayments append immutable ledger rows (`INITIAL`, `PAYMENT`, `ADJUSTMENT`) with `balance_before` and `balance_after` inside Prisma database transactions.

## 3. Controlled AI Safety Model

1. Every prompt passes `detectPromptInjection` and `redactSensitiveData` before any tool or LLM runs.
2. Natural Bengali/Hindi/English intents are extracted deterministically (`totalReminderParser.ts`) and assisted by the Python NLU engine (`ai-engine/app.py`).
3. Mutations execute only through `executeControlledTool` with `userId` ownership scoping.
4. Deleting debts is forbidden if `PAYMENT` history exists; adjustments require append-only ledger records.
5. External channel adapters (`WhatsApp`, `SMS`, `Email`, `Push`) check real provider credentials first and record honest delivery states (`DELIVERED`, `SKIPPED_UNCONFIGURED`, `SKIPPED_QUIET_HOURS`, `FAILED`) in `notification_deliveries`.
