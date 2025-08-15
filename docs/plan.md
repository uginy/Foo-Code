# Specs‑flow Plan (Requirement → Design → Tasks)
Файл: `foo-code/docs/plan.md`  
Описание: детализированный план действий и чек‑лист для внедрения минимально‑инвазивного MVP "Specs + Steering" в архитектуру Roo Code. Размещение в `src/specs/`, TreeView‑first, mock LLM и mock GitHub action по умолчанию.

---

## 1. Цель
Ввести в Roo Code концепцию спецификаций (Specs) и правил управления поведением агентов (Steering), обеспечив workflow:
`requirements` → `design` → `implementation (tasks)`, при этом:
- минимальные изменения архитектуры (использовать `src/`, существующие команды, `ClineProvider`, `ApiHandler`),
- traceability: требования получают id и на них ссылаются задачи/документы,
- privacy: настройка `roocode.specs.privacy.neverSendCode` блокирует отправку исходников в промпт.

---

## 2. Принципы реализации
- Минимальная инвазивность: всё новое в `src/specs/` (не добавляем новый top‑level `extension/`).
- TreeView‑first MVP: UI — VS Code `TreeDataProvider` + команды; webview — позже.
- LLM: использовать `buildApiHandler`/`ApiHandler` если есть конфигурация, иначе mock provider (`fake-ai`).
- Hooks: события `onSpecCreate/onSpecUpdate/onSpecDelete` — extension points для actions (пример: `create-github-issue`).
- Secrets: использовать существующее Secret Storage; не писать токены в плоские файлы.
- Tests: unit tests для JSON schema и prompt composition; CI использует mock provider.

---

## 3. Ожидаемые артефакты (файлы)
Основные файлы, которые будут добавлены/изменены:
- `src/specs/index.ts` — публичный API (CRUD + generateTasks).
- `src/specs/store.ts` — чтение/запись `.roocode/specs/*.spec.json`, index, EventEmitter.
- `src/specs/generator.ts` — prompt composition, privacy handling, вызов `ApiHandler`/mock, validation + retry.
- `src/specs/hooks.ts` — регистрация/вызов actions.
- `src/specs/actions/createGithubIssue.ts` — sample/mock action (точка расширения для реальной интеграции).
- `src/specs/schema/spec.schema.json`
- `src/specs/schema/tasks.schema.json`
- `src/prompts/specs/generate_tasks.template`
- `src/specs/SpecsTreeDataProvider.ts` — TreeView provider.
- `src/commands/specsCommands.ts` — функции команд (create/open/generate/editSteering).
- правки: `src/activate/registerCommands.ts` — регистрация новых команд.
- Примеры workspace файлов:
  - `.roocode/specs/001-example.spec.json`
  - `.roocode/steering.json`

(Все пути — guideline; точные имена файлов могут слегка варьироваться при реализации.)

---

## 4. Подробный пошаговый план (с оценками)
1. Подготовка ветки и документации — 0.25d
   - Создать ветку: `feature/specs-flow`.
   - Убедиться, что `docs/req.md`/`docs/plan.md` присутствуют.

2. JSON Schemas и примеры — 0.5d
   - `src/specs/schema/spec.schema.json`
   - `src/specs/schema/tasks.schema.json`
   - Примеры: `.roocode/specs/001-example.spec.json`, `.roocode/steering.json`

3. Storage + CRUD + индекс + events — 1.5d
   - `src/specs/store.ts`: create/read/update/delete, ensure directory creation, generate ids.
   - In‑memory index: specId → requirements/tasks.
   - EventEmitter: `onSpecCreate/onSpecUpdate/onSpecDelete`.

4. Prompt pipeline + generator (mock first) — 1.25d
   - `src/specs/generator.ts`: build `finalPrompt = steeringRules + systemPrompt + specContextSummary + instruction`.
   - Respect `roocode.specs.privacy.neverSendCode`.
   - Call `ApiHandler` if configured; otherwise use mock handler.
   - Validate output using `tasks.schema.json`, implement retry on invalid.

5. Hooks & actions — 1d
   - `src/specs/hooks.ts` and `src/specs/actions/createGithubIssue.ts` (mockable).
   - Hook executor that runs registered actions when event emitted.

6. TreeView + commands + registerCommands integration — 1.5d
   - `src/specs/SpecsTreeDataProvider.ts`
   - `src/commands/specsCommands.ts` — commands: `roocode.specs.create`, `roocode.specs.open`, `roocode.specs.generateTasks`, `roocode.specs.editSteering`.
   - Update `src/activate/registerCommands.ts` to register new commands via `getCommand`.

7. Privacy wiring + settings — 0.5d
   - Read setting `roocode.specs.privacy.neverSendCode` via existing settings manager / ContextProxy.

8. Tests — 1d
   - Unit tests: schema validation, prompt composition, generator flow with mock.

9. Docs + PR — 0.5d
   - `docs/specs.md` — usage + examples, how to enable integrations.

Итого: ориентировочно ~6 рабочих дней (1 dev) для MVP (TreeView‑first).

---

## 5. Чек‑лист задач (конкретные items)
- [ ] Создать ветку `feature/specs-flow`.
- [ ] Добавить `src/specs/schema/spec.schema.json`.
- [ ] Добавить `src/specs/schema/tasks.schema.json`.
- [ ] Добавить пример `.roocode/specs/001-example.spec.json`.
- [ ] Добавить пример `.roocode/steering.json`.
- [ ] Реализовать `src/specs/store.ts` (CRUD, индекс, events).
- [ ] Реализовать `src/specs/index.ts` (фасадный API).
- [ ] Реализовать `src/specs/generator.ts` (prompt composition, privacy, ApiHandler/mocking, validation+retry).
- [ ] Добавить `src/prompts/specs/generate_tasks.template`.
- [ ] Реализовать `src/specs/hooks.ts` и `src/specs/actions/createGithubIssue.ts` (mock/extension point).
- [ ] Реализовать `src/specs/SpecsTreeDataProvider.ts` (TreeView).
- [ ] Реализовать `src/commands/specsCommands.ts`.
- [ ] Зарегистрировать команды в `src/activate/registerCommands.ts`.
- [ ] Подключить `roocode.specs.privacy.neverSendCode` (settings read) и использовать в generator.
- [ ] Написать unit tests (`src/specs/__tests__/...`) и настроить CI использовать mock provider.
- [ ] Добавить `docs/specs.md` с инструкцией и примерами ссылок `spec:<id>#req:<rid>`.
- [ ] Открыть PR `feature/specs-flow` (draft) и приложить описание + инструкции для тестирования.

---

## 6. Acceptance criteria (для PR)
- [ ] `src/specs/` присутствует с CRUD, generator и hooks.
- [ ] Примеры `.roocode/specs/*` и `.roocode/steering.json` добавлены.
- [ ] TreeView `Specs` видна в боковой панели; команды `Create Spec`, `Open Spec`, `Generate tasks`, `Edit Steering` работают.
- [ ] `Generate tasks` формирует `finalPrompt` с учётом `steering.json` и `roocode.specs.privacy.neverSendCode`; по mock возвращает валидный JSON по `tasks.schema.json`.
- [ ] `onSpecCreate` hook эмитится и `create-github-issue` action выполняется в mock режиме (и может использовать реальный адаптер при наличии токена).
- [ ] Unit tests для схем и генератора проходят в CI.

---

## 7. Как тестировать локально (инструкция)
1. Checkout ветку: `git checkout -b feature/specs-flow`
2. Установить зависимости: `pnpm install` (или следовать repo guidelines).
3. Запустить unit tests: `pnpm test` или `cd src && npx vitest` (см. проектные тест‑скрипты).
4. Запустить VS Code Extension development (если нужно тестировать TreeView): следовать существующим инструкциям проекта (open `src` as extension development path).
5. В workspace корне создать `.roocode/specs/` и положить `001-example.spec.json` и `steering.json`.
6. В VS Code вызвать команду `roocode.specs.create` / открыть TreeView `Specs` / выбрать `Generate tasks`.
7. Проверить Output/Panel/Log: валидный tasks JSON и применённые steering‑правила.

---

## 8. Риски и mitigations
- LLM генерирует некорректный output:
  - mitigation: validate against `tasks.schema.json`, retry with clarifying prompt, требовать ручного подтверждения перед созданием issues/commits.
- Утечка кода:
  - mitigation: default `roocode.specs.privacy.neverSendCode = true`; generator не включает исходники, только summary.
- Перегрузка UX:
  - mitigation: TreeView‑first MVP, webview editor — опционально в следующем PR.
- Интеграция с GitHub требует токена:
  - mitigation: mock action по умолчанию; real action активируется только при наличии токена в Secret Storage.

---

## 9. Следующие шаги (после PR)
- Добавить webview editor с 3 вкладками (Requirements / Design / Implementation).
- Реальная интеграция `create-github-issue` через существующий GitHub adapter и Secret Storage.
- UI улучшения: CodeLens/CodeActions привязки requirement → code.
- Telemetry events по использованию Specs/Generate tasks.

---

## 10. Контакты и заметки
- В реализации переиспользуем: `ClineProvider` (для postMessage UI), `buildApiHandler`/`ApiHandler` (для вызова LLM), `registerCommands.ts` (для регистрации команд), существующие secret storage интерфейсы.
- Формат ссылок для traceability: `spec:<specId>#req:<reqId>`.

---

Конец плана. После подтверждения начну создавать ветку `feature/specs-flow` и код‑скелет согласно чек‑листу.