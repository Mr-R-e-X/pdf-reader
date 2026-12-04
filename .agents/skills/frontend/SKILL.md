---
name: frontend
description: Frontend conventions for the Vite client app in apps/client — component colocation, page structure, shared components, prop typing, query modules in src/queries/, server data fetching via route loaders + TanStack Query, refetchQueries after mutations, and named useEffect / useLayoutEffect callbacks. Use when creating or refactoring components or pages, organizing frontend files, or fetching data from the server.
---

# Frontend

Apply these conventions for all work in `apps/client/src/`.

## Quick rules

1. **Colocate by default** — keep files close to where they are used.
2. **Page-only components** → `-components/` next to the route file.
3. **Used on 2+ pages** → `src/components/<component-name>/`.
4. **Private to a shared component** → subfolder inside that component's directory.
5. **Promote when reused** — if a private component is needed elsewhere, move it to `src/components/`.
6. **Data fetching** — route loaders + TanStack Query + `api`; never `useEffect` for fetch. After mutations, `refetchQueries` every query the affected loaders fetched with `ensureQueryData` — not `invalidateQueries`.
7. **Query UI states** — branch on TanStack Query `status`; derive values from `data` inside the `success` branch, not `query.data?.` at the top level.
8. **Composition over variants** — shared behavior + different chrome → file-local base + render props + separate exports; not `variant` switches. See [composition-over-variants.md](references/composition-over-variants.md).
9. **Prop types** — `Component` → `ComponentProps`. If the component accepts `children`, use `React.PropsWithChildren<{ ... }>` — never `children?: React.ReactNode`.
10. **No external layout** — components must not own margin, position, or offset relative to their parent; the parent sets spacing and placement.
11. **Icons** — use `lucide-react` for every icon. **Never** use `@solar-icons/react` or any other icon package.
12. **Named effects** — `useEffect` / `useLayoutEffect` callbacks must be named functions that describe the effect's purpose, not `() => {}`.
13. **Stories are opt-in** — never create a `*.stories.tsx` unless the user asks. If a story seems important, confirm with the user first.
14. **Theme tokens** — style with theme utilities (`bg-surface`, `text-fg-secondary`, `rounded-control`, …); never hardcode hex colors. Buttons via `Button` from `@/components/ui/button`. See [theme.md](references/theme.md).
15. **Font sizes come from Tailwind's type scale only** — never an arbitrary size such as `text-[10px]`, `text-[13px]` or `text-[15px]`. Use `text-sm` for body text, labels, controls and small buttons, `text-xs` (the minimum, 12px) for muted metadata such as timestamps, counts, badges, captions and IDs, and `text-base` and up for titles. This holds for badges, avatars and mono text too.
16. **Page layout** — authenticated pages render `<PageHeader title tabs? />` and `<PageContent>` from `@/components/app-shell`; never their own `h1`, page description or `max-w`/padding container. The title (and optional underline `TabsList`) portal into the sticky app-shell bar, which shares `PAGE_CONTAINER` with the content so edges line up.
17. **Tables are open and dense** — `@/components/ui/table` with no card wrapper, 40px rows, flush edge cells and `TableSortButton` for sorting. See [theme.md#tables](references/theme.md#tables).
18. **Scrolling** — never a bare `overflow-auto` for a user-visible scroll region; use `ScrollArea` from `@/components/ui/scroll-area`. The page scrolls inside the app shell's `#app-scroll` viewport, not `window`: read scroll state from it (or its `data-overflow-*` attributes, e.g. `group-data-overflow-y-start/scroll:`), never `window.scrollY`.
19. **Minimal by default** — lists, rows, row actions and inputs follow [minimalism.md](references/minimalism.md) (Linear / ChatGPT style: no container chrome, single-line rows, actions hidden until hover). Update that file whenever a new minimal pattern is agreed.

## Decision tree

```
New UI piece
├─ Used on one page only?
│  └─ Put in routes/.../-components/
├─ Used on 2+ pages?
│  └─ Put in src/components/<kebab-name>/
└─ Only used inside one shared component?
   ├─ Still needed only there → colocate in that component's directory
   └─ Needed by other shared components → promote to src/components/
```

## Shared component directory

Every shared component lives at `src/components/<component-name>/` (kebab-case):

```
src/components/notification-card/
├── index.ts                    # export { default } from './notification-card'
└── notification-card.tsx       # default export, component definition
```

**index.ts** always re-exports the default:

```ts
export { default } from './notification-card'
```

**Import** via the directory (not the inner file):

```tsx
import NotificationCard from '@/components/notification-card'
```

Private sub-components for a shared component stay in the same directory, or in a `components/` subfolder when there are many:

```
src/components/app-shell/
├── index.ts
├── app-shell.tsx
└── components/                 # only used by app-shell
    ├── nav-link.tsx
    └── menu-group.tsx
```

If any file in `app-shell/components/` is needed by another shared component or page, move it to `src/components/<name>/`.

## Page components (`-components/`)

TanStack Router ignores directories prefixed with `-`. Use `-components/` for UI that belongs to a single page.

Convert a flat route to a folder when the page grows:

```
src/routes/_app/notifications/
├── index.tsx                   # route definition + page component
└── -components/
    ├── notification-list.tsx
    └── mark-all-read-button.tsx
```

`-components/` files import each other with relative paths. The route file imports from `./-components/...`.

Do **not** put page-only components in `src/components/`.

## Component prop types

Colocate the props type in the same file as the component. Name it after the component: if the component is `NotificationCard`, the type is `NotificationCardProps`.

```tsx
type NotificationCardProps = {
  notification: Notification
  title: React.ReactNode
}

export default function NotificationCard({ notification, title }: NotificationCardProps) {
  // ...
}
```

### `React.PropsWithChildren` (required when accepting `children`)

When the component accepts `children`, wrap the props object with `React.PropsWithChildren`. **Never** add `children?: React.ReactNode` to the props type directly.

```tsx
// ✅ Correct
type AppShellProps = React.PropsWithChildren<{
  user: User
}>

export default function AppShell({ user, children }: AppShellProps) {
  // ...
}
```

```tsx
// ❌ Wrong — do not declare children on the props object
type AppShellProps = {
  user: User
  children?: React.ReactNode
}
```

### Rules

- Define props with `type`, not `interface`.
- Do not inline large prop objects on the function signature — extract `ComponentProps` above the component.
- Leaf feature components that do not accept `children` need only `ComponentProps`.

### Anti-patterns

| Do not                                                             | Do instead                                        |
| ------------------------------------------------------------------ | ------------------------------------------------- |
| `children?: React.ReactNode` on the props type                     | `React.PropsWithChildren<{ ... }>`                |
| Inline props on the function: `function Foo({ x }: { x: string })` | Extract `type FooProps = ...` above the component |

## Revealing pattern (file order)

Order symbols in a file so the **main export appears first** and supporting pieces follow below. A reader opening the file should see the primary component immediately — not scroll past skeletons, sub-components, or helpers to find it.

### Order

1. **Imports**
2. **Module-level constants** — schemas, query keys, static config
3. **Types** — props and value types used by the main component
4. **Main export** — the default export or primary named export the file exists for
5. **Supporting symbols** — in the order they are first referenced by the main component (skeletons, sub-components, hooks, helpers)

### Example

```tsx
// schemas, keys, types at top
const updatePasswordSchema = z.object({ /* … */ })
type UpdatePasswordValues = z.infer<typeof updatePasswordSchema>

export default function UpdatePasswordForm() {
  if (isPending) {
    return <UpdatePasswordFormSkeleton />
  }

  return (/* … */)
}

function UpdatePasswordFormSkeleton() {
  return (/* … */)
}
```

### Rules

- Put the **default export first** among function components in the file.
- Colocated skeletons, sub-components, and private helpers go **after** the main component — not before it.
- Do not hoist supporting components above the main export for “definition before use”; function declarations are hoisted in JS, and the revealing order prioritizes readability over dependency order.
- When a file has multiple private helpers, stack them below the main component in the order the main component references them.

## Icons

Use `lucide-react` for every icon. **Never** use `@solar-icons/react` or any other icon package.

```tsx
import { Bell, Plus, Settings } from 'lucide-react'

<Button icon={<Plus />}>New</Button>
```

- Import named icons in PascalCase from the package root.
- Size icons inside controls at `size-4` / `size-5`; reserve larger sizes for empty states and page headers.
- Do not add `@solar-icons/react` (or another icon library) as a dependency.

## Storybook stories

Stories are **opt-in**. Do **not** create a `<name>.stories.tsx` (component or page story) on your own initiative.

- Only write a story when the user asks for one.
- If a story feels genuinely important — e.g. a new `src/components/ui/*` primitive with several variants — **confirm with the user first**, then add one story per variant, colocated next to the component.
- See [theme.md](references/theme.md) for the Storybook setup and theme toolbar.

## No external layout in components

Components must not bake in **external** layout — spacing or positioning relative to their parent or siblings. That belongs on the parent so the component stays reusable in any context.

### External layout (parent's job)

Avoid on the component root (or as hardcoded defaults):

- Margin: `m-*`, `mt-*`, `mb-*`, `mx-*`, `my-*`, `space-y-*` between siblings
- Positioning in the page: `fixed`, `sticky`, `absolute` on the root (unless the component _is_ an overlay primitive)
- Offsets: `top-*`, `bottom-*`, `left-*`, `right-*`, `inset-*`
- Flow: `float-*`, `clear-*`

### Internal layout (OK inside the component)

Structure _within_ the component boundary is fine:

- `flex`, `grid`, `gap`, internal `padding` (e.g. `p-4` on a card)
- Positioning children relative to the component root (e.g. a pending spinner in the card corner)

### Example

```tsx
// BAD — card owns page spacing and placement
export default function NotificationCard({ notification, title }: NotificationCardProps) {
  return (
    <div className="mt-6 mb-4 relative top-2 w-full border rounded-xl p-4">
      <div>{title}</div>
    </div>
  )
}

// GOOD — card owns only its own chrome; parent controls layout
export default function NotificationCard({
  notification,
  title,
  className,
}: NotificationCardProps) {
  return (
    <div className={`w-full border rounded-xl p-4 flex gap-3 ${className ?? ''}`}>
      <div>{title}</div>
    </div>
  )
}
```

**Parent** (notifications page):

```tsx
;<div className="space-y-3">
  {notifications.map((notification) => (
    <NotificationCard
      key={notification.id}
      notification={notification}
      title={notification.type}
    />
  ))}
</div>

{
  /* or one-off placement via className from parent */
}
;<NotificationCard className="mt-4" notification={notification} title="…" />
```

Expose `className` on the props so parents can adjust placement when a wrapper is not enough — but never hardcode external layout inside the component.

## Named `useEffect` / `useLayoutEffect` callbacks

Never pass an anonymous arrow (`() => {}`) to `useEffect` or `useLayoutEffect`. Use a named function whose name states **why** the effect exists. The name shows up in React DevTools and stack traces, and it documents intent at the call site.

```tsx
// ❌ Wrong — anonymous callback
useEffect(() => {
  editor.setEditable(editable)
}, [editor, editable])

// ✅ Correct — name describes the purpose
useEffect(
  function syncEditable() {
    editor.setEditable(editable)
  },
  [editor, editable],
)
```

```tsx
// Cleanup-only effects still get a name for the whole effect
useEffect(function clearSkipObserverTimerOnUnmount() {
  return () => window.clearTimeout(skipObserverTimerRef.current)
}, [])
```

### Naming

- Verb phrase: `syncEditable`, `subscribeToSessionStream`, `observeVisibleFiles`, `tickElapsedTimeWhileRunning`.
- Describe the side effect, not the hook (`runEffect` / `handleEffect` are not useful).
- Prefer `function name() { … }` inline at the hook call — do not hoist a separate `const name = () => { … }` just to pass it in.

### Rules

- Applies to `useEffect`, `useLayoutEffect`, and `React.useEffect` / `React.useLayoutEffect`.
- Still never use effects for data fetching (see Data fetching below).
- Event handlers and other callbacks inside the effect body may stay anonymous when they are short and local.

## Data fetching

### Stack

| Layer                | Location                    | Role                                              |
| -------------------- | --------------------------- | ------------------------------------------------- |
| HTTP client          | `src/lib/api.ts`            | `api` (`hc<AppType>`), `getDataOrThrow`           |
| Query client         | `src/lib/query.ts`          | shared `queryClient` (30s `staleTime`)            |
| Query keys + helpers | `src/queries/<resource>.ts` | keys, `ensureQueryData` helpers — not React hooks |
| Shared React hooks   | `src/hooks/`                | UI/behavior hooks that call `use*`                |
| Route loader         | route file                  | prefetch via `loader`                             |
| Component            | page or component           | `Route.useLoaderData()`, `useMutation`            |

Query modules export keys, types, `queryFn`s, and `ensureQueryData` helpers. They do **not** use `useQuery` / `useMutation`. Put those in the component (or a real hook in `src/hooks/` if shared).

### Pattern: read data

**1. Query module** (`src/queries/notifications.ts`):

```ts
import { apiClient, getDataOrThrow } from '@/lib/api'
import { queryClient } from '@/lib/query'

export const NOTIFICATIONS_KEY = ['notifications']

export function getNotificationsFromQueryClient() {
  return queryClient.ensureQueryData({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: () => getDataOrThrow(apiClient.api.notification.$get({ query: {} })),
  })
}
```

**2. Route loader**:

```tsx
export const Route = createFileRoute('/_app/notifications')({
  loader: () => getNotificationsFromQueryClient(),
  pendingComponent: NotificationsPageSkeleton,
  component: NotificationsPage,
})

function NotificationsPage() {
  const { notifications } = Route.useLoaderData()

  return <NotificationList notifications={notifications} />
}
```

### Pattern: query status

When a component uses `useQuery` and renders different UI per query state, branch explicitly on `status` — not scattered `if (query.isPending)` checks or ternaries above the JSX.

Always handle `status: 'success'` explicitly. Match on the **query result object**, not individual flags.

| `status`  | Render                                                                                                    |
| --------- | --------------------------------------------------------------------------------------------------------- |
| `pending` | `Skeleton` (or `Spinner` for inline/badge UI)                                                             |
| `success` | Loaded content — derive values from `data` here                                                           |
| `error`   | `ErrorMessage` with `error` and `onResetError={() => void refetch()}`                                     |

**Derive values inside the `success` branch** — use the narrowed `data`. Do **not** compute them at the top of the component with optional chaining (`query.data?.…`). That bypasses the status guard and forces nullable handling everywhere.

#### Simple read

```tsx
import { useQuery } from '@tanstack/react-query'

import { Spinner } from '@/components/ui/spinner'

export default function UnreadNotificationsCount() {
  const unreadQuery = useQuery({
    queryKey: UNREAD_NOTIFICATIONS_KEY,
    queryFn: () => getDataOrThrow(apiClient.api.notification.count.$get()),
  })

  switch (unreadQuery.status) {
    case 'pending':
      return <Spinner className="size-3" />
    case 'success':
      return (
        <div className="px-2 py-0.5 bg-primary/10 text-primary rounded-full text-xs">
          {unreadQuery.data.count}
        </div>
      )
    case 'error':
      return null // inline UI — omit error state
  }
}
```

Inline or badge-sized UI may omit the error branch and return `null`.

#### Section UI with skeleton + error recovery

```tsx
import { useQuery } from '@tanstack/react-query'

import { ErrorMessage } from '@/components/ui/error-message'

export default function UpdatePasswordForm() {
  const accountsQuery = useQuery({
    queryKey: ACCOUNTS_QUERY_KEY,
    queryFn: async () => {
      const { data, error } = await authClient.listAccounts()
      if (error) throw error
      return data
    },
  })

  switch (accountsQuery.status) {
    case 'pending':
      return <UpdatePasswordFormSkeleton />
    case 'success': {
      const hasCredentialAccount = accountsQuery.data.some(
        (account) => account.providerId === 'credential',
      )

      return (
        <div className="flex flex-col gap-6">
          {!hasCredentialAccount ? <OAuthOnlyMessage /> : null}
          <PasswordForm disabled={!hasCredentialAccount} />
        </div>
      )
    }
    case 'error':
      return (
        <ErrorMessage
          title="Unable to load password settings"
          error={accountsQuery.error}
          onResetError={() => void accountsQuery.refetch()}
        />
      )
  }
}

function UpdatePasswordFormSkeleton() {
  return (/* … */)
}
```

Use a block (`case 'success': { … }`) when the success branch needs local constants before JSX.

#### Anti-patterns

```tsx
// BAD — optional chaining at top level; data may be undefined while pending/error
const hasCredentialAccount = accountsQuery.data?.some(
  (account) => account.providerId === 'credential',
)
const formDisabled = accountsQuery.isError || !hasCredentialAccount

if (accountsQuery.isPending) return <UpdatePasswordFormSkeleton />
return <PasswordForm disabled={formDisabled} />

// BAD — ternary instead of explicit status branches
return accountsQuery.isPending ? <Skeleton /> : <Form />

// GOOD — status branches; derived values only in success
switch (accountsQuery.status) {
  case 'pending':
    return <UpdatePasswordFormSkeleton />
  case 'success': {
    const hasCredentialAccount = accountsQuery.data.some(
      (account) => account.providerId === 'credential',
    )
    return <PasswordForm disabled={!hasCredentialAccount} />
  }
  case 'error':
    return (
      <ErrorMessage
        title="Unable to load password settings"
        error={accountsQuery.error}
        onResetError={() => void accountsQuery.refetch()}
      />
    )
}
```

Rules:

- Match on the **query result object** (`accountsQuery.status`), not individual flags like `isPending`.
- Always handle `success` explicitly — do not fold loaded UI into a fallback.
- For section- or form-level queries, handle `error` with `ErrorMessage` — pass `error` and wire `onResetError` to `refetch`.
- Colocate skeleton components below the main export (revealing pattern).
- Hooks (`useForm`, `useMutation`, etc.) still run unconditionally **before** the status branch — only **derived data values** move into the success branch.

> UI primitives shown here (`Skeleton`, `Spinner`, `ErrorMessage`) are project conventions; add them under `src/components/ui/` before first use.

### Pattern: write data

Use `useMutation` in the component that triggers the action. After a write, **`refetchQueries` every query the affected route loaders fetched with `ensureQueryData`** — not only the primary resource.

Loaders call `ensureQueryData`, which returns cached data if present (`staleTime` is 30s) and does **not** refetch just because the loader re-ran. `invalidateQueries` and `router.invalidate()` are not enough: invalidated cache is still returned by `ensureQueryData`.

**1. Collect loader query keys.** Open the current route `loader` (and parent loaders whose data this write changes). Every `getXFromQueryClient` / `ensureQueryData` call is a key to refetch.

**2. Refetch all of them in `onSuccess`:**

```tsx
// loader — two ensureQueryData helpers
loader: async ({ params }) => {
  const [project, assets] = await Promise.all([
    getProjectFromQueryClient(params.projectId),
    getProjectAssetsFromQueryClient(params.projectId),
  ])
  return { project, assets }
}

// mutation — refetch every loader query this write can change
const uploadMutation = useMutation({
  mutationFn: (file: File) => uploadProjectAsset(projectId, file),
  onSuccess: () => {
    void queryClient.refetchQueries({ queryKey: projectQueryKey(projectId) })
    void queryClient.refetchQueries({ queryKey: projectAssetsQueryKey(projectId) })
  },
})
```

If the write also changes parent-layout data, refetch those keys too. `_authenticated` loads `PROJECTS_QUERY_KEY`; home loads `PROJECT_OVERVIEW_QUERY_KEY`:

```tsx
onSuccess: () => {
  void queryClient.refetchQueries({ queryKey: projectSessionsQueryKey(projectId) })
  void queryClient.refetchQueries({ queryKey: PROJECTS_QUERY_KEY })
  void queryClient.refetchQueries({ queryKey: PROJECT_OVERVIEW_QUERY_KEY })
},
```

Single-query pages still refetch that one loader key:

```tsx
const markAsReadMutation = useMutation({
  mutationFn: (id: string) =>
    getDataOrThrow(
      apiClient.api.notification['mark-read'].$post({ json: { notificationId: id } }),
    ),
  onSuccess: () => {
    void queryClient.refetchQueries({ queryKey: NOTIFICATIONS_KEY })
  },
})
```

Do **not**:

- Use `invalidateQueries` instead of `refetchQueries`
- Rely on `router.invalidate()` alone
- Refetch only the "main" query when the loader fetched several
- Skip refetch because you already patched cache with `setQueryData` — optional instant `setQueryData` is fine, but still refetch the loader keys

Keep mutation logic in the component (or a colocated hook) that owns the UI — not in `src/queries/`. Promote a shared mutation to `src/hooks/` only when the same `useMutation` is reused across pages.

### Pattern: user feedback

Surface loading/success/error for user-initiated writes through the app's toast utility (add one if none is configured — this app does not ship a toast library yet). Keep `onSuccess` for `refetchQueries` and other non-message side effects.

- Never surface raw error objects — use the message returned by `getDataOrThrow` / `readApiError`.
- Reset the form after a successful submit; set field errors when the form should reflect the failure.

### Rules

- Always use `getDataOrThrow` — never call `res.json()` on error responses manually.
- Export query keys from `src/queries/` so mutations can refetch consistently.
- Prefer route `loader` + `ensureQueryData` for page-level reads.
- After writes, `refetchQueries` **every** query the affected loaders fetched with `ensureQueryData`. Do not use `invalidateQueries` or `router.invalidate()` as a substitute.
- Colocate one-off fetch helpers with the page in `-components/` or the route file; promote to `src/queries/` when reused.
- Use `Skeleton` in route `pendingComponent` to mirror page layout — see [pending-skeleton-loaders.md](references/pending-skeleton-loaders.md).

## Refactoring checklist

When moving or splitting components:

- [ ] Page-only? → `-components/` next to route
- [ ] Used on 2+ pages? → `src/components/<kebab-name>/` with `index.ts` + `<name>.tsx`
- [ ] Sub-component now shared? → promote to `src/components/`
- [ ] Imports updated to use `@/components/<name>` (directory import)
- [ ] Query keys centralized in `src/queries/` if fetch is shared
- [ ] Mutation `onSuccess`? → `refetchQueries` for every `ensureQueryData` query in the affected route loaders (and parent loaders whose data the write changes) — not `invalidateQueries` / `router.invalidate()` alone
- [ ] Props type named `ComponentProps`
- [ ] Accepts `children`? → `React.PropsWithChildren<{ ... }>` (never `children?: React.ReactNode`)
- [ ] No external layout (`margin`, `position`, offsets) on component — parent owns spacing/placement
- [ ] Main export at top of file? → supporting skeletons, sub-components, and helpers below it (revealing pattern)
- [ ] `useQuery` UI states? → explicit `pending` / `success` / `error` branches; derive values from `data` inside `success`, not `query.data?.` at top level; section UI errors use `ErrorMessage` + `refetch`
- [ ] Icons? → `lucide-react` only (never `@solar-icons/react`)
- [ ] `useEffect` / `useLayoutEffect`? → named function callback (`function syncFoo() { … }`), not `() => {}`

## Additional resources

- Full structure reference with examples: [project-structure.md](references/project-structure.md)
- Pending skeleton loaders for route `pendingComponent`: [pending-skeleton-loaders.md](references/pending-skeleton-loaders.md)
- Composition over variant switches: [composition-over-variants.md](references/composition-over-variants.md)
- Theme tokens and button usage: [theme.md](references/theme.md)
- Minimal Linear/ChatGPT-style lists, row actions and inputs: [minimalism.md](references/minimalism.md)
