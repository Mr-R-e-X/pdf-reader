---
name: backend
description: Backend conventions for the Hono server in apps/server — module layout, routers, middleware, and shared infrastructure. Use when creating or refactoring any backend route, server module, or file under apps/server/src/.
---

# Backend

Apply these conventions for all work in `apps/server/src/`.

## Hono API reference

When you need Hono API details (handlers, middleware, context, streaming, errors, etc.), fetch:

https://hono.dev/llms-full.txt

## Module layout

`src/` is organized by **module** (for example `auth/`, `workspace/`). A module may contain **submodules** when the domain has distinct areas that should stay colocated (for example `workspace/invitation/`).

Each module or submodule may contain:

| File             | Purpose                                        |
| ---------------- | ---------------------------------------------- |
| `router.ts`      | Public Hono API routes                         |
| `router.test.ts` | Tests for this module's router                 |
| `utils.ts`       | Helpers, schemas, and queries used by 2+ files |
| `middleware.ts`  | Middleware scoped to this module               |
| `schema.ts`      | Drizzle tables owned by this submodule         |

**Do not** create a `repository.ts` or any other data-access layer: write each database query inline where it runs. Route-only helpers belong in `router.ts`. Anything used by two or more files (a Zod schema, a parser, a query) moves to the module's (or submodule's) `utils.ts`.

A file with a purpose of its own keeps a specific name (`manager.ts`, `client.ts`, `owner-directory.ts`, `submission-router.ts`, `credentials.ts`, `pg-storage.ts`). `utils.ts` is for shared helpers, not features.

**Do not** create one file per helper or operation. Small shared functions (formatting text for the agent, building a message, saving a version, a list of constants) go into the module's `utils.ts` together, not into `agent-text.ts`, `comment-message.ts`, `save.ts` and the like. A step that exists only to serve a feature lives in that feature's file. For example, the source analysis behind compiling sits in `compile.ts`, not in a separate `tag-source.ts`. The artifact modules show the intended shape:

```
post/                 # likewise print/, presentation/
├── compile.ts        # compilePost, plus the source analysis it runs (tagSource, removeSlide)
├── render.ts         # headless rendering of slides
├── formats.ts        # format specs; exported to the client as `post-formats`
└── utils.ts          # agent text, comment / theme-change messages, updatePost
```

Tests follow their code: `utils.ts` → `utils.test.ts`, `compile.ts` → `compile.test.ts`. When a `utils.ts` also holds database code, its tests mock the client so they run without env: `vi.mock('../db/client', () => ({ db: {} }))`.

When a top-level module has submodules:

- The parent `router.ts` **composes** submodule routers. It does not hold their handlers.
- Each submodule follows the same file rules as a flat module.
- Cross-submodule imports go to the owning submodule's public files (`catalog.ts`, `store.ts`, `schema.ts`). Prefer one-way dependencies between sibling submodules.

```
apps/server/src/
├── index.ts                     # process entry; public Hono listener
├── app.ts                       # public Hono app; mounts module routers
├── lib/
│   ├── env.ts                   # parsed process environment
│   ├── auth.ts
│   └── logger.ts
├── db/
│   ├── client.ts                # postgres.js pool and Drizzle client
│   ├── schema.ts                # re-exports every table
│   └── auth-schema.ts           # Better Auth tables (user, session, organization, member, invitation)
├── auth/
│   ├── router.ts                # mounts the Better Auth handler
│   └── middleware.ts            # requireAuth, requireOrgSession, requireOrgAdmin
└── workspace/
    └── router.ts
```

`index.ts` starts the public Hono app on `PORT`.

### File-internal layout

Put the primary export first (`projectRouter`, `createX`, or the module's public API). Keep only the constants that export closes over above it. Place helpers below in first-call order: a helper appears after the function that uses it, and that helper's own callees follow immediately in the order they are called. Types and consts that exist only to support a helper sit next to that helper, not at the top of the file.

## Routers (`router.ts`)

- Export a named router: `export const projectRouter = new Hono()…`
- Use **named async functions** for route handlers (`createProject`, `listProjects`, `getProject`, `updateProject`, `deleteProject`) — not anonymous arrows.
- Validate input with `zValidator` from `@hono/zod-validator` and `z` from `zod`.
- **Inline** Zod schemas in `zValidator` unless the same schema is imported by another file. Repeat small schemas (for example `z.object({ id: z.string().min(1) })`) rather than extracting a file-local const.
- Read validated data via `c.req.valid('query' | 'json' | 'param' | 'form')`.
- Query the database **inline** in the handler with `db` from `src/db/client.ts`. Do not wrap a query in a repository function; call a function from `utils.ts` only when another file runs the same query.
- Return errors with `c.json({ error: '…' }, status)` — match existing handlers rather than introducing `HTTPException`.
- Mount a public top-level router in `app.ts`: `.route('/api/<path>', <module>Router)`.
- Keep route-only helpers in the same `router.ts` file, below the export. Move one to the module's `utils.ts` only once another file needs it.

### Param / query / body validation

```ts
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";

export const exampleRouter = new Hono()
  .get(
    "/",
    zValidator(
      "query",
      z.object({
        limit: z.coerce.number().optional().default(20),
        offset: z.coerce.number().optional().default(0),
      }),
    ),
    async function listItems(c) {
      const { limit, offset } = c.req.valid("query");
      return c.json({ items: [], limit, offset });
    },
  )
  .get("/:id", zValidator("param", z.object({ id: z.string().min(1) })), async function getItem(c) {
    const { id } = c.req.valid("param");
    return c.json({ id });
  })
  .post(
    "/",
    zValidator(
      "json",
      z.object({
        name: z.string().trim().min(1).max(255),
      }),
    ),
    async function createItem(c) {
      const body = c.req.valid("json");
      return c.json({ success: true, name: body.name }, 201);
    },
  );
```

## Middleware (`middleware.ts`)

- Use a **named async function** for module-scoped middleware.
- Return `c.json({ error: '…' }, status)` for auth or validation failures; call `next()` on success.

```ts
import type { MiddlewareHandler } from "hono";

export const exampleMiddleware: MiddlewareHandler = async function exampleMiddleware(c, next) {
  if (!c.req.header("X-Example")) {
    return c.json({ error: "Forbidden" }, 403);
  }

  return next();
};
```

## Helpers

- Route-only helpers stay in `router.ts` (see File-internal layout).
- Do **not** add `repository.ts`. Write each query where it runs.
- A helper, schema, or query used by two or more files goes in the module's (or submodule's) `utils.ts`.
- Another module that needs domain code imports it from the owning module's or submodule's public file.
- Environment parsing lives in `src/lib/env.ts`. Import `envSchema` from there.
- Database client and shared tables stay in `src/db/`. Do not move `db` under `lib/`.

## Database schema

Shared tables (auth) live under `apps/server/src/db/`. Tables owned by one submodule live in that submodule's `schema.ts` and are registered from `db/client.ts` and `drizzle.config.ts`.

Import `db` and `sql` from `src/db/client.ts`.

**Do not** edit or create files under `apps/server/drizzle/` manually — Drizzle Kit generates those from schema changes.

After adding or changing a Drizzle schema file, **do not run** `db:generate` or `db:migrate` yourself. Ask the user to run them from the repo root:

```sh
bun run db:generate
bun run db:migrate
```

## Checklist for new backend features

```
New module, submodule, or endpoint
├─ Public domain routes?
│  ├─ Add <module>/router.ts or <module>/<submodule>/router.ts (named handlers, inlined zValidator)
│  ├─ Colocate router.test.ts next to the router
│  ├─ Parent module? Compose the submodule router from the parent router.ts
│  └─ Mount the top-level module router in app.ts with .route()
├─ Module-specific middleware?
│  └─ Add middleware.ts (named handler)
├─ Database query?
│  └─ Write it inline where it runs (no repository.ts)
├─ Helper, schema, or query used by two or more files?
│  ├─ Domain code → <module>/utils.ts or <submodule>/utils.ts
│  └─ Not a new file per helper; only a feature with its own purpose gets its own name
└─ Database schema change?
   ├─ Shared tables → src/db/
   ├─ Submodule-owned tables → <submodule>/schema.ts (re-export from db/schema.ts + add to drizzle.config.ts)
   ├─ Do not write or edit apps/server/drizzle/ by hand
   └─ Ask the user to run `bun run db:generate` then `bun run db:migrate` from the repo root
```
