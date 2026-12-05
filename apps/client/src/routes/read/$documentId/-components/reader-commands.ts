/**
 * Reader commands: one list drives both the keyboard shortcuts and the
 * Controls panel, so the keys shown are always the keys that work.
 */
export type CommandGroup = "Reading" | "Tools" | "Display" | "Help";

export type ReaderCommand = {
  id: string;
  group: CommandGroup;
  label: string;
  /** Keys as shown to the user. */
  keys: string[];
  /**
   * `KeyboardEvent.key` values this command answers to. Page turns by arrow,
   * Space, PgUp/PgDn and Home/End are handled by the reader engine, so those
   * commands list their keys for display only.
   */
  match?: string[];
  /** Keys the engine already handles; only used to highlight the row. */
  engineKeys?: string[];
  /** Keys that work with Ctrl/⌘ held (e.g. "f" for ⌘F). */
  modifierMatch?: string[];
  /** Keep the Controls panel open after running it from there. */
  keepOpen?: boolean;
  run: () => void;
};

export const COMMAND_GROUPS: CommandGroup[] = ["Reading", "Tools", "Display", "Help"];

/** The command a key press asks for, if any. */
export function commandForKey(commands: ReaderCommand[], e: KeyboardEvent) {
  const mod = e.metaKey || e.ctrlKey;
  if (e.altKey) return undefined;
  // Shift + a letter is not the letter's shortcut (it may be text selection).
  if (e.shiftKey && /^[a-z]$/i.test(e.key)) return undefined;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  return commands.find((command) =>
    mod ? command.modifierMatch?.includes(key) : command.match?.includes(key),
  );
}

/** The command whose row should light up for a key press (incl. engine keys). */
export function commandToFlash(commands: ReaderCommand[], e: KeyboardEvent) {
  const key = e.key === " " ? (e.shiftKey ? "Shift+Space" : "Space") : e.key;
  return (
    commands.find((command) => command.engineKeys?.includes(key)) ?? commandForKey(commands, e)
  );
}

export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(
    el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)),
  );
}
