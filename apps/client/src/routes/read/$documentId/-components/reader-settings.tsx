import { BookOpen, Minus, Plus, ScrollText } from "lucide-react";
import { useCallback, useState } from "react";

export type ReaderSettings = {
  mode: "paged" | "scroll";
  theme: "light" | "sepia" | "dark";
  font: "serif" | "sans";
  /** px */
  fontSize: number;
  lineHeight: number;
  margin: "narrow" | "normal" | "wide";
};

const STORAGE_KEY = "pdf-reader:reader-settings";
const DEFAULT_SETTINGS: ReaderSettings = {
  mode: "paged",
  theme: "sepia",
  font: "serif",
  fontSize: 19,
  lineHeight: 1.6,
  margin: "normal",
};
const FONT_SIZES = [14, 15, 16, 17, 19, 21, 23, 26, 29, 32];
const LINE_HEIGHTS = [1.4, 1.6, 1.85];

/** Horizontal page margin in px for each setting (capped on small screens). */
export const MARGIN_PX: Record<ReaderSettings["margin"], number> = {
  narrow: 20,
  normal: 44,
  wide: 88,
};

type ReaderSettingsPanelProps = {
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
};

export default function ReaderSettingsPanel({ settings, onChange }: ReaderSettingsPanelProps) {
  const sizeIndex = FONT_SIZES.indexOf(settings.fontSize);

  return (
    <div className="reader-popover reader-settings" role="dialog" aria-label="Display settings">
      <SettingRow label="Layout">
        <Segmented
          value={settings.mode}
          onChange={(mode) => onChange({ mode })}
          options={[
            {
              value: "paged",
              label: "Pages",
              icon: <BookOpen aria-hidden="true" className="icon" />,
            },
            {
              value: "scroll",
              label: "Scroll",
              icon: <ScrollText aria-hidden="true" className="icon" />,
            },
          ]}
        />
      </SettingRow>

      <SettingRow label="Text size">
        <div className="stepper">
          <button
            type="button"
            className="icon-button"
            aria-label="Smaller text"
            disabled={sizeIndex <= 0}
            onClick={() => onChange({ fontSize: FONT_SIZES[Math.max(0, sizeIndex - 1)]! })}
          >
            <Minus aria-hidden="true" className="icon" />
          </button>
          <span aria-live="polite">{settings.fontSize}px</span>
          <button
            type="button"
            className="icon-button"
            aria-label="Larger text"
            disabled={sizeIndex >= FONT_SIZES.length - 1}
            onClick={() =>
              onChange({ fontSize: FONT_SIZES[Math.min(FONT_SIZES.length - 1, sizeIndex + 1)]! })
            }
          >
            <Plus aria-hidden="true" className="icon" />
          </button>
        </div>
      </SettingRow>

      <SettingRow label="Font">
        <Segmented
          value={settings.font}
          onChange={(font) => onChange({ font })}
          options={[
            { value: "serif", label: "Serif" },
            { value: "sans", label: "Sans" },
          ]}
        />
      </SettingRow>

      <SettingRow label="Line spacing">
        <Segmented
          value={String(settings.lineHeight)}
          onChange={(v) => onChange({ lineHeight: Number(v) })}
          options={LINE_HEIGHTS.map((v, i) => ({
            value: String(v),
            label: ["Tight", "Normal", "Loose"][i]!,
          }))}
        />
      </SettingRow>

      <SettingRow label="Margins">
        <Segmented
          value={settings.margin}
          onChange={(margin) => onChange({ margin })}
          options={[
            { value: "narrow", label: "Narrow" },
            { value: "normal", label: "Normal" },
            { value: "wide", label: "Wide" },
          ]}
        />
      </SettingRow>

      <SettingRow label="Theme">
        <Segmented
          value={settings.theme}
          onChange={(theme) => onChange({ theme })}
          options={[
            { value: "light", label: "Light" },
            { value: "sepia", label: "Sepia" },
            { value: "dark", label: "Dark" },
          ]}
        />
      </SettingRow>
    </div>
  );
}

/** Reader display settings, remembered per browser. */
export function useReaderSettings() {
  const [settings, setSettings] = useState<ReaderSettings>(loadSettings);
  const update = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Storage unavailable (private mode): settings just won't persist.
      }
      return next;
    });
  }, []);
  return [settings, update] as const;
}

function loadSettings(): ReaderSettings {
  try {
    const saved = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "null",
    ) as Partial<ReaderSettings> | null;
    const merged = { ...DEFAULT_SETTINGS, ...saved };
    if (!FONT_SIZES.includes(merged.fontSize)) merged.fontSize = DEFAULT_SETTINGS.fontSize;
    if (!LINE_HEIGHTS.includes(merged.lineHeight)) merged.lineHeight = DEFAULT_SETTINGS.lineHeight;
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

type SettingRowProps = React.PropsWithChildren<{ label: string }>;

function SettingRow({ label, children }: SettingRowProps) {
  return (
    <div className="setting-row">
      <span className="setting-label">{label}</span>
      {children}
    </div>
  );
}

type SegmentedProps<T extends string> = {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string; icon?: React.ReactNode }>;
};

function Segmented<T extends string>({ value, onChange, options }: SegmentedProps<T>) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          className={option.value === value ? "is-active" : ""}
          onClick={() => onChange(option.value)}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  );
}
