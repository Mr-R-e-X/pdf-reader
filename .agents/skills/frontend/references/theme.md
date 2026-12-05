# Theme: Margin "Quiet" (parchment, Literata + DM Sans)

Tokens live in `apps/client/src/styles/theme.css`, from the Margin design (direction C · Quiet).

## How it works

- Raw vars (`--page`, `--fg`, …) are defined on `:root` and mapped to Tailwind in `@theme inline`, so use utilities: `bg-page`, `text-fg-muted`, `border-border`, `rounded-card`.
- The app shell is light only. The reader re-themes itself by setting `data-theme="light" | "sepia" | "linen" | "night"` on its root; those selectors override the same raw vars, so every utility inside the reader follows the theme.
- Never hardcode hex colors in components. If a value is missing, add a token to `theme.css` (and to each reader theme if it differs).

## Tokens

| Group      | Utilities                                                                                                                                                                                          |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surfaces   | `bg-page` (parchment background), `bg-surface` (translucent cards, shelf), `bg-surface-solid` (popovers, menus), `bg-soft` (pills, hover, avatar), `bg-inverse` (active dock item, primary button) |
| Text       | `text-fg`, `text-fg-secondary`, `text-fg-muted` (labels, metadata), `text-fg-inverse`                                                                                                              |
| Borders    | `border-border` (hairlines), `border-border-strong` (dashed drop zones, inputs)                                                                                                                    |
| Accent     | `text-accent` / `stroke-accent` / `bg-accent`: brass, for progress rings, bars and calendar peaks only                                                                                             |
| Status     | `text-success` / `bg-success` (sync dot, finished ✓), `text-danger` / `bg-danger` / `hover:bg-danger-hover`                                                                                        |
| Highlights | `bg-hl-yellow`, `bg-hl-green`, `bg-hl-blue`, `bg-hl-pink`                                                                                                                                          |
| Covers     | `bg-cover-1…8` with `text-cover-fg` (generated book covers; pick by hash of the id)                                                                                                                |
| Type       | `font-serif` (Literata: titles, covers, quotes, reading), `font-sans` (DM Sans, default UI), `font-mono` (IBM Plex Mono). `tabular-nums` for counts. **Smallest size is `text-xs` (12px)**         |
| Labels     | the `label` utility: 12px uppercase, `tracking-label` (.14em), muted. Used for section labels such as "On the nightstand"                                                                          |
| Shape      | `rounded-control` (10px), `rounded-card` (18px), `rounded-full` for pills, dock, avatars                                                                                                           |
| Depth      | `shadow-dock`, `shadow-popover`, `shadow-cover`, `shadow-cover-sm`. Prefer tone and spacing over borders                                                                                           |
| Motion     | `ease-standard`                                                                                                                                                                                    |

## Layout

- Signed-in pages render inside `AppShell` (`@/components/app-shell`): one `#app-scroll` viewport and the floating bottom dock (a full-width bar below `md`). There is no sticky header.
- Use `PageContent` (1120px) or `PageContentNarrow` (820px) and `PageHeader` (in-flow serif title + actions) from `@/components/app-shell`.
- The reader (`/read/$documentId`) is outside the shell and has no dock.

## Color rules

- Brass accent for progress only (rings, bars, calendar). Not for buttons or body text.
- Keep neutrals warm; no blue-grays.
- Primary actions use `bg-inverse` (dark ink pill); most actions are quiet text or ghost buttons.

## Buttons

Use `Button` from `@/components/ui/button`. Don't hand-roll `<button>` styles for actions.

```tsx
<Button icon={<Calendar />}>All time</Button>          // secondary (default): raised bevel
<Button variant="primary" icon={<Plus />}>Add</Button>  // one per view
<Button variant="ghost">See all</Button>                // flat, for links/toolbars
<Button variant="danger">Delete</Button>
<Button size="icon" aria-label="Add"><Plus /></Button>   // sizes: sm | md | icon
```

The bevel is a light inner top edge, a darker inner bottom edge and a soft drop shadow; it presses in on `:active`.

## Other primitives (`@/components/ui/*`)

| Need                                  | Use                                                                                                                                                                                                                                                                                                  |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Label / help / error around a control | `Field`, `FieldLabel`, `FieldDescription`, `FieldError` (`field`)                                                                                                                                                                                                                                    |
| Text input / password                 | `Input`, `PasswordInput` (eye toggle) (`input`); text-like controls share `CONTROL_CLASSES`                                                                                                                                                                                                          |
| Multi-line text                       | `Textarea` (`textarea`) — grows with content                                                                                                                                                                                                                                                         |
| Pick one option                       | `Select`, `SelectTrigger placeholder=…`, `SelectContent`, `SelectItem`, `SelectGroup`/`SelectLabel`/`SelectSeparator` (`select`). Pass `items` to `Select` when values differ from labels                                                                                                            |
| Menus                                 | `DropdownMenu*` (`dropdown-menu`)                                                                                                                                                                                                                                                                    |
| Tabs                                  | `Tabs`, `TabsList variant="segmented" \| "underline"`, `TabsTab`, `TabsPanel` (`tabs`)                                                                                                                                                                                                               |
| On/off setting                        | `Switch` (`switch`)                                                                                                                                                                                                                                                                                  |
| Pressed state / segmented choice      | `Toggle`, `ToggleGroup` (`toggle`)                                                                                                                                                                                                                                                                   |
| Loading                               | `Spinner` (`spinner`), or `Button loading`                                                                                                                                                                                                                                                           |
| Keyboard hint                         | `Kbd`, `MOD_KEY` (`⌘` or `Ctrl`) (`kbd`)                                                                                                                                                                                                                                                             |
| Command palette                       | `CommandDialog`, `Command` (grouped `items`), `CommandInput`, `CommandList` → `CommandGroup` → `CommandCollection` → `CommandItem`, `CommandEmpty`, `CommandFooter` (`command`). The app's palette (⌘K / header search) lives in `app-shell/components/command-palette.tsx` — add new commands there |
| Feedback after an action              | `toast.success/error/warning/info/loading/promise` (`toast`); `<Toaster />` is mounted once in `__root`                                                                                                                                                                                              |
| Tabular data                          | `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell`, `TableSortButton` (`table`) — see [Tables](#tables)                                                                                                                                                                       |
| Scrollable region                     | `ScrollArea` (`scroll-area`) — overlay scrollbar on every OS; `orientation="vertical" \| "horizontal" \| "both"`. Bound the root's height, or put `max-h-*` on `viewportClassName`                                                                                                                   |

```ts
import { toast } from "@/components/ui/toast";

toast.success("Employee added", { description: "Jane Cooper joined Design." });
toast.promise(save(), { loading: "Saving…", success: "Saved", error: "Could not save" });
```

## Tables

Tables are open lists, not cards (Linear / Vercel style):

- **No container chrome** — no border, surface or radius; the table sits on the page.
- **Dense** — 32px header (`text-xs text-fg-muted`, one `border-border` rule), 40px rows with faint `border-border/60` dividers.
- **Flush edges** — first and last cells drop their outer padding, so text lines up with the page title and the `PAGE_CONTAINER` column.
- **Hover only when clickable** — add `hover:bg-muted/50` to a `TableRow` that navigates or opens something; static rows get no tint.
- **Sorting** via `TableSortButton` (unpadded, chevrons on hover, arrow when sorted) — never a padded `Button`, which pushes the label off the column.
- **Toolbar above** — filter left (compact `Input`, `h-8`, `sm:w-64`, leading search icon), muted count (`"1 of 3 members"`, `aria-live`) or a primary action right; `gap-5` to the table.
- Row actions: ghost icon `Button` at `size-7` in a `w-12`, right-aligned last column with `last:pr-1`, so its hover square doesn't touch the edge.

## Storybook

Run `bun run storybook` in `apps/client` (port 6006). Use the **Theme** toolbar to switch System / Light / Dark.

- `Foundations/Theme` — every color token, typography, shape and depth.
- `UI/Button` — all variants and sizes.
- `UI/Input`, `UI/Textarea`, `UI/Select`, `UI/Tabs`, `UI/Switch`, `UI/Toggle`, `UI/Toast` — one story per variant / state.

**Stories are opt-in — do not create them unless asked.** Never add a `<name>.stories.tsx` (or a page story) on your own. If a story feels genuinely important — e.g. a new `src/components/ui/*` primitive with several variants — **ask the user first**. When they say yes, add one story per variant, colocated next to the component.
