# ДЗ3 — План: перенесення Intent Layer (лаба L03) + Smart Diff (HW03 §4–6)

> Затверджено 2026-12-06 (дефолти відкритих питань прийнято). Склав агент `planner`.

## Контекст
ДЗ3 оцінює і результат лаби L03 (Intent Layer, `upstream/lesson-3-lab/intent-layer-finish`), і власну фічу ДЗ — Smart Diff:
детерміноване (без LLM) групування файлів PR за ролями `core → tests → wiring → docs → boilerplate`
+ знахідки рев'ю прямо у вкладці Files changed. Гілка `feat/hw03-smart-diff`, один PR, коміт A (лаба) + коміти B.
Звірені факти: `pr_intent` у `0000_init.sql:234`, `getIntent/upsertIntent` у `reviews/repository.ts:130-135`,
`latestReviewIdsPerAgent` у `pulls/findings.ts:6`, `SmartDiffRole` = 3 ролі в `brief.ts:81`.

## Фаза A — Intent Layer (коміт `feat: port L03 Intent Layer`)
Нова міграція НЕ потрібна (таблиця + методи репозиторію вже є). `F`=intent-layer-finish, `S`=intent-layer-start.

- **A1 server (копія + адитивний wiring)** — копіюємо як є: `modules/intent/{classifier,references,routes,service}.ts`,
  `adapters/http/web-fetch.ts`, `platform/public-fetch.ts` + `test/public-fetch.test.ts`. Хунки: `vendor/shared/adapters.ts`
  (+`WebFetchClient`, лише server-копія), `adapters/mocks.ts`, `platform/config.ts` (`EXTERNAL_FETCH_ENABLED`),
  `platform/container.ts` (`webFetch`), `modules/index.ts` (+intent). `contracts/platform.ts` — лише 2 рядки
  `review_intent` → `openrouter` / `deepseek/deepseek-v4-flash`. Пропускаємо: `skills/routes.ts`, `*/insights/*`, `docs/plans/*`.
  ✔ server typecheck, `public-fetch.test.ts` зелений, нічого в `modules/skills/`.
- **A2 reviewer-core** — хунки `prompt.ts`/`review/run.ts`: опційна секція `## Intent` у `wrapUntrusted`, опускається коли порожня
  (+1 тест `prompt-intent.test.ts`). Не чіпати `PromptAssembly` і `INJECTION_GUARD`. ✔ tc + 23+1 тести.
- **A3 run-executor.ts (вручну, головний конфлікт)** — 3 вставки: import `IntentService`; best-effort блок intent після
  логу `Diff ready —` (~:105) перед циклом агентів; параметр `intentBlock?` у `runOneAgent` + `intent` поруч із `prDescription` (~:211).
  cost_usd/skills/sessionId не чіпаємо. ✔ diff = лише додавання; server tc + unit + **it** зелені.
- **A4 client** — копія `lib/hooks/intent.ts`, `OverviewTab/IntentCard.tsx`; хунки `OverviewTab.tsx`, `page.tsx` (`prId`),
  `hooks/index.ts`, `prReview.json` (intent.*). Модель у `lib/feature-models.ts` + client `contracts/platform.ts`.
  Лише `import type` з shared. ✔ client tc + тести; `diff` двох platform.ts порожній; Intent card живцем.
- **A5 INSIGHTS** — append-only, ≤6 недублюючих пунктів з лаби в `<pkg>/INSIGHTS.md`.

## Фаза B — Smart Diff
- **B1 класифікатор (test-first)** — `picomatch` + `@types/picomatch` у server. Спершу `test/smart-diff-classify.test.ts`
  (`it.each`: 3 спірні кейси — `__snapshots__/x.snap`→boilerplate, `.claude/skills/.../SKILL.md`→wiring, `e2e/README.md`→tests —
  + базові рядки HW §4.2 + глибина). Потім `reviews/smart-diff/constants.ts` (впорядковані правила boilerplate→tests→wiring→docs,
  `SMART_DIFF_ROLE_ORDER`) і `classify.ts` (`picomatch(..., {dot, basename})`, перше співпадіння, default `core`, явні `**/` префікси).
  Без імпортів fastify/db/container (повторно використаємо в L08).
- **B2 контракт** — обидва `brief.ts` однаково: `SmartDiffRole` 5 значень; `SmartDiffFile.finding_ids: z.array(z.string()).default([])`
  (розширення понад інструкцію — див. рішення 1). Тест синхронізації копій + розширити `contracts.test.ts`.
- **B3 сервер** — `latestReviewIdsPerAgent` → `modules/_shared/latest-reviews.ts` (re-export з `pulls/findings.ts`, тести без змін).
  Чистий `smart-diff/build.ts`: лише `kind==='review'`, останнє рев'ю кожного агента, без dismissed; `finding_lines` = унікальні
  `startLine`; порожні групи приховати; порядок у групі = порядок GitHub; мінімальний `split_suggestion`.
  `ReviewService.smartDiff()` + `GET /pulls/:id/smart-diff` з `response: SmartDiffResponse` (Zod). Тести: unit `smart-diff-build`
  + it `smart-diff.it.test.ts` (200 без рев'ю/з рев'ю, 404, `llm.calls` не змінюється).
- **B4 client hook** — `useSmartDiff(prId)` (`["smart-diff", prId]`), інвалідація поруч з кожним `["reviews", prId]`
  (`useRunReview`, `useFindingAction`, `useDeleteReview`, `useDeleteRun`) + у `page.tsx onRunDone`.
- **B5a diff-viewer** — `partitionFindings` у `comments.ts` (за зразком `partitionThreads`) + тест; `FileCard`: червона крапка
  (окремо від лічильника коментарів), блок `FindingsOutsidePatch` у кінці файла (і для `patch: null`); `CodeLine`: смужка зліва
  + `SeverityBadge` (найгірша severity, лише `SEV`), картки через `renderFinding` під рядком лише при `showComments`.
  `components/` не імпортує з `app/`.
- **B5b групування + DiffTab + i18n** — новий `DiffGroup` (шеврон, колір ролі, назва + підзаголовок, `● N` файлів зі знахідками,
  `M files`, sticky; docs/boilerplate згорнуті). `DiffViewer` з опційними `groups/findingsByPath/renderFinding`, `key=path`.
  `DiffTab`: шапка «REVIEWER-ORDERED DIFF», `N files · +A −D`, перемикач Smart | Original (за замовчуванням Smart; поки
  smart-diff вантажиться або видав помилку — плаский список), `FindingCard` через render-prop з Accept/Dismiss (передає `prId`).
  Нові ключі в `prReview.json › smartDiff`. Тест `DiffTab.test.tsx`.

## Фаза C — Перевірка й здача (головна сесія)
- C1: усі перевірки + Playwright-обхід + `architecture-reviewer` ∥ `plan-verifier` → показати результат.
- C2: гілка `demo/smart-diff-sample` (lock + core з вадою + тест + wiring + docs) — push/PR лише після «так».
- C3: опис PR за HW §10 (без атрибуції Claude).

**DAG:** A1 ∥ A2 ∥ A4 → A3 → A5 → коміт A → B1 ∥ B2 ∥ B5a → B3 (B1, B2), B4 (B2) → B5b → C1 → C2 → C3.
Виконання: implementer-и на Sonnet, власні шляхи не перетинаються; `page.tsx`/`prReview.json` — послідовно (A4 → B4/B5b).

## Верифікація
- `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm exec vitest run .it.test`
- `cd reviewer-core && npm run typecheck && npm test` · `cd client && pnpm typecheck && pnpm test`
- `diff` двох `brief.ts` і двох `platform.ts` — порожній.
- Живий застосунок (`./scripts/dev.sh`) + Playwright: Overview → Intent card; Diff → шапка, групи по порядку, docs/boilerplate
  згорнуті, lock усередині boilerplate; Original = порядок GitHub; запуск рев'ю → `● N` і крапка без перезавантаження;
  Show comments → картка під рядком, смужка й бейдж, блок «поза патчем»; Accept/Dismiss оновлюють лічильники;
  Hide → картки сховані; немає Next 500 / помилок у консолі; у логах API на smart-diff немає викликів LLM.

## Ризики
run-executor втратить наші поля → перевірка «лише додавання» + it-тести · рядок у Settings → Feature Models перекриває
новий default `review_intent` → перевірити в обході · дві копії `brief.ts` розійдуться → тест синхронізації ·
гонка з delete/insert `pr_files` → smart-diff запитувати лише після завантаження PR detail.

## Прийняті рішення (дефолти planner-а)
1. `finding_ids` у контракті — так (інакше клієнт дублює логіку «останнє рев'ю агента»).
2. Перемикач коментарів за замовчуванням `false` (смужка/бейдж/крапка видні завжди, картки — після «Show comments»).
3. Окремої кнопки «×» на картці немає — вистачає згортання заголовка FindingCard (P3 «згортання в один рядок»).
4. P3 порожній стан «рев'ю ще не запускали» — пропускаємо.
Свідомо пропущено: скрипт depcruise (межі перевіряє `architecture-reviewer`), `docs/plans/intent-layer.md` з лаби.
