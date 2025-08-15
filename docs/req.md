Задача: интегрировать `Specs` + `Steering` в форк `Roo Code`

Коротко: цель — ввести в Roo Code стиль работы с фичами через компактный трифазный workflow Requirements → Design → Implementation (tasks), при этом сделать минимальные изменения в текущей архитектуре и воспользоваться уже существующими механизмами (ClineProvider, команды, ApiHandler, secret storage и т.д.). Req.md служит здесь не как догма, а как руководство: мы берём идею (вдохновлённую системами вроде Kiro) и встраиваем её в реальную архитектуру Roo Code так, чтобы пользователи могли начать пользоваться workflow незаметно для привычных инструментов.

Ключевая идея
- Ввести в кодовую базу понятие `Spec` — человеко‑читаемый JSON документ с фазами `requirements`, `design`, `implementation`. Каждый spec — единица планирования и привязки задач.
- Минимальные изменения: не требуются крупные новые top‑level пакеты или radical webview переработки. Вместо добавления отдельного `extension/` дерева мы предлагаем переиспользовать существующие точки расширения (в `src/`) и существующие вебвью/механизмы, сохранив обратную совместимость.
- Все части Roo Code (таски, режимы, хуки, интеграции) должны уметь ссылаться на пункты спецификации — например, задачи получают поле `specRequirementId` и статус задач согласован со статусом requirements.

Синхронизация требований и артефактов
- Требование (requirement) имеет уникальный id и состояние (open/in progress/done). Design‑элементы и tasks ссылаются на requirement id.
- Вся логика отслеживания связей реализуется в легковесном индексе (в `src/specs/index.ts`) — это просто map requirementId → [designIds, taskIds] + статус агрегирования.
- UI и другие документы показывают статус requirement: если связанная задача помечена как done, requirement может автоматически перейти в частично/полностью выполнено (по правилам, конфигурируемым в steering.json).

Вдохновение
- Док-ориентир: концепция Kiro (https://kiro.dev/docs/getting-started/) служит вдохновением для UX/терминологии — особенно идея спецификаций, steering и хуков. Реализация аналогична по смыслу, но адаптирована под текущую архитектуру Roo Code.

MVP — принцип «минимально инвазивно»
- UI: сначала TreeView (VS Code `TreeDataProvider`) + команды для создания/открытия/spec‑actions. Webview‑editor (React) — опционально и вводится в следующем PR. Такой подход минимизирует изменения в сборке и быстрее доставляет ценность.
- Backend: новая папка `src/specs/` (а не обязательный `extension/src/specs/`) — чтобы переиспользовать уже существующую логику активации/команд и не ломать CI.
- Storage: спецификации хранятся в workspace в `.roocode/specs/<id>.spec.json`. Steering — в `.roocode/steering.json`.
- Генерация задач: endpoint/команда `roocode.specs.generateTasks` использует уже существующий `ApiHandler` (buildApiHandler) и по умолчанию вызывает mock provider (например `fake-ai`) в CI или когда нет ключей. Это даёт возможность сразу тестировать prompt pipeline без внешних зависимостей.
- Hooks: `onSpecCreate` интегрируется с существующей системой хуков/тасков Roo (точка расширения — ClineProvider или общий Hooks dispatcher). Action `create-github-issue` использует существующие адаптеры (через Keychain/Secret Storage) если OAuth настроен; иначе работает в mock mode.

Критерии приёмки (MVP) — уточнённые под Roo Code
- Новая view `Specs` как TreeView в боковой панели с командами `Create Spec`, `Open Spec`, `Generate tasks`.
- Спецификация хранится как `.roocode/specs/<id>.spec.json`.
- Кнопка/команда `Generate tasks` формирует prompt: `finalPrompt = steeringRules + systemPrompt + specContext (trimmed) + userInstruction`, вызывает `ApiHandler` (mock по умолчанию) и возвращает валидный JSON tasks, которые валидируются по `tasks.schema.json`. Результат отображается в карточке spec (или в sidebar).
- Фазы Spec переключаемы: `requirements` → `design` → `implementation`.
- Steering читается из `.roocode/steering.json` и применяется ко всем генерациям.
- Hook `onSpecCreate` триггерит действие `create-github-issue` (mock по умолчанию).
- Privacy: существует настройка `roocode.specs.privacy.neverSendCode` (в системных настройках Roo Code). Если true, контекст для LLM не содержит исходников — только summary/метаданные.

Объём (что входит в MVP) — адаптировано
- Backend: `src/specs/` — CRUD (read/write workspace файлы), JSON Schema validation, небольшой in‑memory index, hook emitting.
- Frontend: TreeView + базовые редакторы через QuickPick / InputBox; webview editor — out of scope for first PR (можно добавить после).
- Prompt pipeline: шаблоны в `src/prompts/specs/` и использование существующего ApiHandler/Provider plumbing.
- Hooks: `onSpecCreate` + sample action `create-github-issue` (mockable).
- Storage: `.roocode/specs/*.spec.json`, `.roocode/steering.json`.
- Tests: unit tests для schema validation + prompt composition; CI uses mock provider.

Ключевые технические решения (конкретизированные)
- Размещение кода: `src/specs/` (backend) и `src/commands/specsCommands.ts` (регистрация команд) — минимально инвазивно.
- UI: `src/specs/SpecsTreeDataProvider.ts` + регистрация команд в `src/activate/registerCommands.ts` (переиспользуем `getCommand` и TelemetryService).
- Steering: `/.roocode/steering.json`. Простая структура: { "version": 1, "rules": ["Do X", "..."] }. UI для редактирования — минимальный командный редактор (open file) + будущий webview.
- Prompt composition: `finalPrompt = steeringRules + systemPrompt + specContextSummary + instruction`. specContextSummary = ограниченная (trimmed) агрегация requirements + design highlights; при `neverSendCode=true` мы исключаем блоки исходников.
- LLM invocation: используем `buildApiHandler(configuration)`; в тесты/CI — `fake-ai`/mock handler. Это позволяет сразу интегрироваться в существующий provider stack.
- Validation: tasks JSON валидируется по `src/specs/schema/tasks.schema.json`. При несоответствии — retry (с уточняющим prompt) или показ ошибки пользователю с опцией manualFix.
- Secrets: использовать существующий Secrets/Keychain механизмы Roo Code (не добавлять новый).

Связи и traceability
- Каждое requirement имеет поле `id`. Design и Task объекты содержат `specRequirementId` и `specId`.
- Индекс позволяет быстро показать "Какие артефакты завязаны на это требование" и агрегировать статус.
- Документы/заметки/таски в Roo Code могут рендерить ссылку на requirement (clickable) и показывать статус.

Быстрый список задач (issues) для создания в форке — адаптированный backlog
1. Repo setup + ветка `feature/specs-workflow` — 0.25d
2. `src/specs/` — skeleton, JSON schema + read/write workspace files — 1.5d
3. TreeView `Specs` (list + create modal via QuickPick) — 2d
4. Small editor integration (open spec in editor + basic quick edits) — 2d
5. Command `roocode.specs.generateTasks` (mock LLM first, uses ApiHandler) — 2d
6. Steering storage + simple editor (`.roocode/steering.json`) — 1d
7. Hook `onSpecCreate` → create GitHub Issue (mockable, uses existing adapters) — 2d
8. Privacy toggle enforcement in existing AI connector (`roocode.specs.privacy.neverSendCode`) — 0.5d
9. Unit tests: schema validation + prompt composition tests — 1.5d
10. Docs: `docs/specs.md` — how to use + settings — 0.5d

(оценки грубые; суммарно ~1.5–2 недели для 1 dev на MVP при фокусе TreeView‑first)

Короткий пример структуры (файлы/пути) — под Roo Code текущую организацию
- `src/specs/` — backend логика (CRUD, index, hooks)
- `src/specs/schema/` — `spec.schema.json`, `tasks.schema.json`
- `src/specs/SpecsTreeDataProvider.ts` — VS Code Tree view provider
- `src/commands/specsCommands.ts` — регистрация команд, интеграция в `registerCommands.ts`
- `.roocode/specs/<id>.spec.json` — файл спецификации в workspace
- `.roocode/steering.json` — workspace steering правила (JSON)
- `src/prompts/specs/` — шаблоны промптов (`generate_tasks.template`)

Acceptance checklist для PR — уточнённый
- [ ] Спецификации создаются/сохраняются в `.roocode/specs` и валидируются по схеме.
- [ ] TreeView `Specs` доступен в боковой панели и позволяет создавать/открывать spec.
- [ ] Команда `Generate tasks` использует Steering и ApiHandler (mock по умолчанию) и возвращает валидный JSON tasks.
- [ ] Steering файл читается и применяется к prompt.
- [ ] Hook `onSpecCreate` реализован и поддерживает mock/реальную интеграцию с GitHub через существующие адаптеры.
- [ ] Настройка `roocode.specs.privacy.neverSendCode` эффективно блокирует отправку исходников в prompt.
- [ ] Документация и минимум unit‑тестов добавлены.

Риски и mitigations (short)
- Rиск: LLM генерирует неверные задачи → mitigation: schema validation + manual confirm before auto‑creating Issues/Commits.
- Rиск: утечка кода → mitigation: `neverSendCode` default true; контекст = summary + explicit opt‑in для full snippets.
- Rиск: UX перегружен → mitigation: TreeView‑first, webview later — итеративно.

Следующие практические шаги (предлагаю)
1. Скопировать этот документ в `docs/brief-specs-integration.md`.
2. Создать ветку `feature/specs-workflow`.
3. Сделать первые 3 задачи backlog (skeleton `src/specs`, TreeView, sample schemas).
4. Я могу сгенерировать сейчас минимальный набор файлов: `src/specs/schema/spec.schema.json`, `src/specs/schema/tasks.schema.json`, `src/specs/index.ts` (CRUD), `src/specs/SpecsTreeDataProvider.ts`, `.roocode/specs/001-example.spec.json`, `.roocode/steering.json`. Скажи, создавать ли и где — в `src/` (рекомендовано) или в отдельном `extension/` дереве?

Примечание: Req.md — исходный guide, но реализация должна следовать духу Roo Code: переиспользовать `ClineProvider`, существующие команды/телеметрию, ApiHandler и секретное хранилище. Это минимизирует риск и ускорит доставку ценности.
