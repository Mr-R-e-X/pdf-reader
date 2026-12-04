# Theme: Peoplewise ("Ember & bone")

Tokens live in `apps/client/src/styles/theme.css`. Ported from `template-builder-playground` (`peoplewise-theme.ts`), with shorter names and a derived dark mode.

## How it works
- Every color is `light-dark(<light>, <dark>)`. The mode follows the OS; `data-theme="light" | "dark"` on `<html>` forces one.
- Raw vars (`--surface`, `--fg`, …) are mapped to Tailwind in `@theme inline`, so use utilities: `bg-surface`, `text-fg-secondary`, `border-border`, `bg-chart-1`, `rounded-card`.
- Never hardcode hex colors in components. If a value is missing, add a token to `theme.css` (both light and dark).

## Tokens
| Group | Utilities |
|---|---|
| Surfaces | `bg-page` (app background), `bg-surface` (cards), `bg-muted` (hover rows), `bg-inverse`, `bg-control` / `bg-control-hover` (raised controls) |
| Backdrop | `--dot` (dot-grid color), `bg-glow` (soft brand glow) — decorative only, e.g. the login page |
| Text | `text-fg`, `text-fg-secondary` (labels), `text-fg-muted` (timestamps, axis), `text-fg-inverse` |
| Borders | `border-border` (cards), `border-border-strong` (inputs) |
| Actions | `bg-primary` / `hover:bg-primary-hover` / `text-primary-fg`; `bg-accent` / `bg-accent-hover` / `text-accent-fg`; `outline-focus` |
| Status | `{success,warning,danger}-{bg,fg,icon}`, `info-{bg,fg}` |
| Sidebar | `sidebar`, `sidebar-fg`, `sidebar-muted`, `sidebar-border`, `sidebar-panel`, `sidebar-hover`, `sidebar-active`, `sidebar-active-fg`, `sidebar-logo` |
| Charts | `chart-1…6` (categorical, 1 = hero), `chart-seq-1…5` (peach → vermilion), `chart-positive/negative/neutral/grid/axis/label`, `chart-tooltip/-fg/-border` |
| Type | `font-sans` (Inter, default), `font-heading`, `font-mono` (IBM Plex Mono — IDs and codes only). `tabular-nums` for counts and percentages. **Smallest size is `text-xs` (12px)** — never go below it |
| Shape | `rounded-control` (10px), `rounded-card` (16px), `rounded-full` for pills, avatars, search |
| Depth | `shadow-xs` (cards), `shadow-sm`, `shadow-bevel`, `shadow-bevel-primary`, `shadow-bevel-pressed`, `shadow-popover` (menus, dialogs), `shadow-header` (sticky header, only while scrolled). Prefer spacing, tone and on-scroll shadows over border lines for separation |
| Motion | `duration-(--duration-fast)` (160ms), `ease-standard` |

## Color rules
- Vermilion (`primary`) for one primary button and one hero chart series per view. Never large fills, errors or body text.
- Peach (`accent` + `accent-fg`) for count badges, soft highlights, pending tints, selection. Not for primary buttons.
- Danger (`danger-*`) must stay visibly distinct from vermilion; never use the brand color for errors.
- Keep neutrals warm; don't introduce cool blue-grays or slate.
- Uppercase labels (`uppercase tracking-[0.08em]`) only for sidebar group labels.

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
| Need | Use |
|---|---|
| Label / help / error around a control | `Field`, `FieldLabel`, `FieldDescription`, `FieldError` (`field`) |
| Text input / password | `Input`, `PasswordInput` (eye toggle) (`input`); text-like controls share `CONTROL_CLASSES` |
| Multi-line text | `Textarea` (`textarea`) — grows with content |
| Pick one option | `Select`, `SelectTrigger placeholder=…`, `SelectContent`, `SelectItem`, `SelectGroup`/`SelectLabel`/`SelectSeparator` (`select`). Pass `items` to `Select` when values differ from labels |
| Menus | `DropdownMenu*` (`dropdown-menu`) |
| Tabs | `Tabs`, `TabsList variant="segmented" \| "underline"`, `TabsTab`, `TabsPanel` (`tabs`) |
| On/off setting | `Switch` (`switch`) |
| Pressed state / segmented choice | `Toggle`, `ToggleGroup` (`toggle`) |
| Loading | `Spinner` (`spinner`), or `Button loading` |
| Keyboard hint | `Kbd`, `MOD_KEY` (`⌘` or `Ctrl`) (`kbd`) |
| Command palette | `CommandDialog`, `Command` (grouped `items`), `CommandInput`, `CommandList` → `CommandGroup` → `CommandCollection` → `CommandItem`, `CommandEmpty`, `CommandFooter` (`command`). The app's palette (⌘K / header search) lives in `app-shell/components/command-palette.tsx` — add new commands there |
| Feedback after an action | `toast.success/error/warning/info/loading/promise` (`toast`); `<Toaster />` is mounted once in `__root` |
| Tabular data | `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell`, `TableSortButton` (`table`) — see [Tables](#tables) |
| Scrollable region | `ScrollArea` (`scroll-area`) — overlay scrollbar on every OS; `orientation="vertical" \| "horizontal" \| "both"`. Bound the root's height, or put `max-h-*` on `viewportClassName` |

```ts
import { toast } from '@/components/ui/toast'

toast.success('Employee added', { description: 'Jane Cooper joined Design.' })
toast.promise(save(), { loading: 'Saving…', success: 'Saved', error: 'Could not save' })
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
