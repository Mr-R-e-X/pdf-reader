import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { COMMAND_GROUPS, type ReaderCommand } from "./reader-commands";

type ControlPanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: ReaderCommand[];
  /** The command just run by keyboard, briefly highlighted to teach its key. */
  flashId: string | null;
};

/**
 * Every reader action with its key. Click a row to run it; press the key to
 * see its row light up. Non-modal, so display changes show behind it.
 */
export default function ControlPanel({ open, onOpenChange, commands, flashId }: ControlPanelProps) {
  function run(command: ReaderCommand) {
    if (!command.keepOpen) onOpenChange(false);
    command.run();
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} side="right" title="Controls" modal={false}>
      <div className="flex flex-col gap-6 px-5 pb-6">
        <p className="text-sm text-fg-secondary">
          Click a control to use it, or press its key while reading.
        </p>
        {COMMAND_GROUPS.map((group) => {
          const items = commands.filter((c) => c.group === group);
          if (items.length === 0) return null;
          return (
            <section key={group}>
              <p className="label mb-1.5">{group}</p>
              <ul className="flex flex-col">
                {items.map((command) => (
                  <li key={command.id}>
                    <button
                      type="button"
                      onClick={() => run(command)}
                      className={cn(
                        "flex w-full items-center justify-between gap-4 rounded-control px-2.5 py-2 text-left text-sm text-fg-secondary transition-colors duration-300 hover:bg-soft hover:text-fg",
                        flashId === command.id && "bg-soft text-fg",
                      )}
                    >
                      <span>{command.label}</span>
                      <span className="flex shrink-0 gap-1">
                        {command.keys.map((key) => (
                          <kbd
                            key={key}
                            className={cn(
                              "min-w-6 rounded-md border border-border bg-page px-1.5 py-0.5 text-center font-sans text-xs text-fg transition-colors duration-300",
                              flashId === command.id && "border-accent bg-accent text-fg-inverse",
                            )}
                          >
                            {key}
                          </kbd>
                        ))}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </Sheet>
  );
}
