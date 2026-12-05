import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { updateMemberLimits, type Member, type UploadLimits } from "@/lib/api";
import { useRefreshMembers } from "./use-refresh-members";

type LimitsDialogProps = {
  member: Member;
  defaults: UploadLimits;
  ceiling: UploadLimits;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * Per-member upload limits. A blank field follows the default (so changing the
 * default later carries over); a number overrides it, up to the server ceiling.
 */
export default function LimitsDialog(props: LimitsDialogProps) {
  const { open, onOpenChange } = props;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* Remounted on each open, so the fields start from the saved values. */}
        {open ? <LimitsForm {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function LimitsForm({ member, defaults, ceiling, onOpenChange }: LimitsDialogProps) {
  const refresh = useRefreshMembers();
  const [size, setSize] = useState(member.maxPdfSizeMb?.toString() ?? "");
  const [pages, setPages] = useState(member.maxPdfPages?.toString() ?? "");
  const save = useMutation({
    mutationFn: (limits: { maxPdfSizeMb: number | null; maxPdfPages: number | null }) =>
      updateMemberLimits(member.email, limits),
    onSuccess: refresh,
  });
  const who = member.name ?? member.email;

  const sizeValue = parse(size, ceiling.maxPdfSizeMb);
  const pagesValue = parse(pages, ceiling.maxPdfPages);
  const valid = sizeValue !== undefined && pagesValue !== undefined;

  function submit(limits: { maxPdfSizeMb: number | null; maxPdfPages: number | null }) {
    onOpenChange(false);
    const effective = {
      maxPdfSizeMb: limits.maxPdfSizeMb ?? defaults.maxPdfSizeMb,
      maxPdfPages: limits.maxPdfPages ?? defaults.maxPdfPages,
    };
    toast.promise(save.mutateAsync(limits), {
      loading: `Saving limits for ${who}…`,
      success: {
        message: `Updated limits for ${who}`,
        description: `${effective.maxPdfSizeMb} MB · ${effective.maxPdfPages.toLocaleString("en-US")} pages per PDF.`,
      },
      error: (error: Error) => ({
        message: `Couldn’t update limits for ${who}`,
        description: error.message,
      }),
    });
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    submit({ maxPdfSizeMb: sizeValue, maxPdfPages: pagesValue });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="contents">
      <DialogHeader>
        <DialogTitle>Upload limits</DialogTitle>
        <DialogDescription>
          The largest PDF {who} can add. Leave a field blank to use the default.
        </DialogDescription>
      </DialogHeader>

      <div className="grid grid-cols-2 gap-3">
        <LimitField
          label="File size"
          unit="MB"
          value={size}
          onChange={setSize}
          placeholder={defaults.maxPdfSizeMb}
          max={ceiling.maxPdfSizeMb}
          invalid={sizeValue === undefined}
        />
        <LimitField
          label="Pages"
          unit="pages"
          value={pages}
          onChange={setPages}
          placeholder={defaults.maxPdfPages}
          max={ceiling.maxPdfPages}
          invalid={pagesValue === undefined}
        />
      </div>

      <DialogFooter className="sm:justify-between">
        <Button
          variant="ghost"
          className="sm:-ml-2"
          disabled={member.maxPdfSizeMb === null && member.maxPdfPages === null}
          onClick={() => submit({ maxPdfSizeMb: null, maxPdfPages: null })}
        >
          Reset to defaults
        </Button>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
          <Button type="submit" variant="primary" disabled={!valid}>
            Save
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}

type LimitFieldProps = {
  label: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: number;
  max: number;
  invalid: boolean;
};

function LimitField({ label, unit, value, onChange, placeholder, max, invalid }: LimitFieldProps) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="label">{label}</span>
      <span
        className={
          invalid
            ? "flex items-center gap-2 rounded-control border border-danger px-3 py-2"
            : "flex items-center gap-2 rounded-control border border-border px-3 py-2 focus-within:border-fg-muted"
        }
      >
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={max}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder.toLocaleString("en-US")}
          aria-invalid={invalid}
          className="w-full min-w-0 bg-transparent text-base text-fg tabular-nums outline-none placeholder:text-fg-muted [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        <span className="shrink-0 text-xs text-fg-muted">{unit}</span>
      </span>
      <span className={invalid ? "text-xs text-danger" : "text-xs text-fg-muted"}>
        {invalid ? `1 – ${max.toLocaleString("en-US")}` : `Up to ${max.toLocaleString("en-US")}`}
      </span>
    </label>
  );
}

/** Blank → null (the default); a whole number in range → it; anything else → undefined (invalid). */
function parse(text: string, max: number): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const n = Number(trimmed);
  return Number.isInteger(n) && n >= 1 && n <= max ? n : undefined;
}
