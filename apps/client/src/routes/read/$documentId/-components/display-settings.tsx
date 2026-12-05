import { Popover } from "@base-ui/react/popover";
import { BookOpen, Minus, Plus, ScrollText } from "lucide-react";
import { useState } from "react";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import { FONT_SIZES, THEMES, TYPEFACES, type ReaderSettings } from "./reader-settings";

type DisplaySettingsProps = {
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
  onOpenChange?: (open: boolean) => void;
};

/** The "Aa" control: a popover on desktop, a bottom sheet on phones. */
export default function DisplaySettings({
  settings,
  onChange,
  onOpenChange,
}: DisplaySettingsProps) {
  const [open, setOpen] = useState(false);
  const phone = useMediaQuery("(max-width: 639px)");

  function change(next: boolean) {
    setOpen(next);
    onOpenChange?.(next);
  }

  const trigger = (
    <span className="font-serif text-lg leading-none">
      A<span className="text-sm">a</span>
    </span>
  );
  const triggerClass = cn(
    "grid size-10 shrink-0 place-items-center rounded-full text-fg-secondary transition-colors hover:bg-soft hover:text-fg",
    open && "bg-soft text-fg",
  );

  if (phone) {
    return (
      <>
        <button
          type="button"
          aria-label="Display settings"
          aria-expanded={open}
          onClick={() => change(true)}
          className={triggerClass}
        >
          {trigger}
        </button>
        <Sheet open={open} onOpenChange={change} side="bottom" title="Display" modal={false}>
          <SettingsPanel settings={settings} onChange={onChange} />
        </Sheet>
      </>
    );
  }

  return (
    <Popover.Root open={open} onOpenChange={change}>
      <Popover.Trigger
        aria-label="Display settings"
        title="Display settings"
        className={triggerClass}
      >
        {trigger}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={8} align="end" className="z-40">
          <Popover.Popup className="w-[340px] rounded-card border border-border bg-surface-solid text-fg shadow-popover outline-none transition-[opacity,scale] duration-150 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
            <SettingsPanel settings={settings} onChange={onChange} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

type SettingsPanelProps = {
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
};

function SettingsPanel({ settings, onChange }: SettingsPanelProps) {
  const sizeIndex = FONT_SIZES.indexOf(settings.fontSize);

  return (
    <div className="flex flex-col gap-5 p-5">
      <Row label="Theme">
        <div role="radiogroup" aria-label="Theme" className="grid grid-cols-4 gap-2">
          {THEMES.map((theme) => (
            <button
              key={theme.value}
              type="button"
              role="radio"
              aria-checked={settings.theme === theme.value}
              onClick={() => onChange({ theme: theme.value })}
              // Each swatch is drawn in its own theme's tokens.
              data-theme={theme.value}
              className={cn(
                "flex flex-col items-center gap-1 rounded-control border bg-page py-2 font-serif text-base text-fg",
                settings.theme === theme.value
                  ? "border-accent ring-1 ring-accent"
                  : "border-border",
              )}
            >
              Aa
              <span className="font-sans text-xs opacity-75">{theme.label}</span>
            </button>
          ))}
        </div>
      </Row>

      <Row label="Typeface">
        <div role="radiogroup" aria-label="Typeface" className="grid grid-cols-3 gap-2">
          {TYPEFACES.map((face) => (
            <button
              key={face.value}
              type="button"
              role="radio"
              aria-checked={settings.typeface === face.value}
              onClick={() => onChange({ typeface: face.value })}
              style={{ fontFamily: face.family }}
              className={cn(
                "truncate rounded-control border px-2 py-2 text-sm",
                settings.typeface === face.value
                  ? "border-accent bg-soft text-fg"
                  : "border-border text-fg-secondary hover:text-fg",
              )}
            >
              {face.label}
            </button>
          ))}
        </div>
      </Row>

      <Row label="Text size">
        <div className="flex items-center gap-3">
          <StepButton
            label="Smaller text"
            disabled={sizeIndex <= 0}
            onClick={() => onChange({ fontSize: FONT_SIZES[Math.max(0, sizeIndex - 1)]! })}
          >
            <Minus />
          </StepButton>
          <span className="flex-1 text-center text-sm tabular-nums" aria-live="polite">
            {settings.fontSize} px
          </span>
          <StepButton
            label="Larger text"
            disabled={sizeIndex >= FONT_SIZES.length - 1}
            onClick={() =>
              onChange({ fontSize: FONT_SIZES[Math.min(FONT_SIZES.length - 1, sizeIndex + 1)]! })
            }
          >
            <Plus />
          </StepButton>
        </div>
      </Row>

      <Row label="Line spacing">
        <Segmented
          label="Line spacing"
          value={settings.spacing}
          onChange={(spacing) => onChange({ spacing })}
          options={[
            { value: "compact", label: "Compact" },
            { value: "comfort", label: "Comfort" },
            { value: "airy", label: "Airy" },
          ]}
        />
      </Row>

      <Row label="Page width">
        <Segmented
          label="Page width"
          value={settings.width}
          onChange={(width) => onChange({ width })}
          options={[
            { value: "narrow", label: "Narrow" },
            { value: "medium", label: "Medium" },
            { value: "wide", label: "Wide" },
          ]}
        />
      </Row>

      <Row label="Layout">
        <Segmented
          label="Layout"
          value={settings.mode}
          onChange={(mode) => onChange({ mode })}
          options={[
            {
              value: "paged",
              label: (
                <>
                  <BookOpen aria-hidden="true" /> Pages
                </>
              ),
            },
            {
              value: "scroll",
              label: (
                <>
                  <ScrollText aria-hidden="true" /> Scroll
                </>
              ),
            },
          ]}
        />
      </Row>

      <label className="flex cursor-pointer items-center justify-between text-sm">
        <span>Drop cap at chapter starts</span>
        <input
          type="checkbox"
          checked={settings.dropCap}
          onChange={(e) => onChange({ dropCap: e.target.checked })}
          className="size-4 accent-accent"
        />
      </label>

      <p className="border-t border-border pt-4 text-xs text-fg-muted">
        Press{" "}
        <kbd className="rounded-md border border-border bg-page px-1.5 py-0.5 font-sans text-fg">
          ?
        </kbd>{" "}
        while reading for keyboard shortcuts.
      </p>
    </div>
  );
}

function Row({ label, children }: React.PropsWithChildren<{ label: string }>) {
  return (
    <div>
      <p className="label mb-2">{label}</p>
      {children}
    </div>
  );
}

type StepButtonProps = React.PropsWithChildren<{
  label: string;
  disabled: boolean;
  onClick: () => void;
}>;

function StepButton({ label, disabled, onClick, children }: StepButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-full bg-soft text-fg disabled:opacity-40 [&_svg]:size-4"
    >
      {children}
    </button>
  );
}
