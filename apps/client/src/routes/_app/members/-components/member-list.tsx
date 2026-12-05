import { Ellipsis, SlidersHorizontal, UserMinus } from "lucide-react";
import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Member, MembersResponse } from "@/lib/api";
import { relativeTime } from "@/lib/format";
import Avatar from "./avatar";
import LimitsDialog from "./limits-dialog";
import RemoveMemberDialog from "./remove-member-dialog";

/** Everyone on the allowlist; the admin is pinned first and can't be removed. */
export default function MemberList({ members, defaults, ceiling }: MembersResponse) {
  return (
    <section aria-labelledby="members-heading">
      <h2 id="members-heading" className="mb-4 label">
        {members.length} {members.length === 1 ? "member" : "members"}
      </h2>
      <ul className="flex flex-col divide-y divide-border">
        {members.map((member) => (
          <MemberRow key={member.email} member={member} defaults={defaults} ceiling={ceiling} />
        ))}
      </ul>
    </section>
  );
}

type MemberRowProps = Pick<MembersResponse, "defaults" | "ceiling"> & { member: Member };

function MemberRow({ member, defaults, ceiling }: MemberRowProps) {
  const [removing, setRemoving] = useState(false);
  const [editingLimits, setEditingLimits] = useState(false);

  return (
    <li className="flex items-center gap-4 py-4">
      <Avatar label={member.name || member.email} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-fg">{member.name ?? member.email}</p>
        <p className="truncate text-sm text-fg-muted">
          {member.name ? `${member.email} · ` : null}
          {describe(member)}
          {customLimits(member)}
        </p>
      </div>

      {member.owner ? (
        <span className="label">Admin</span>
      ) : (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`Options for ${member.email}`}
              className="grid size-8 shrink-0 place-items-center rounded-full text-fg-muted transition-colors hover:bg-soft hover:text-fg data-popup-open:bg-soft data-popup-open:text-fg [&_svg]:size-[18px]"
            >
              <Ellipsis />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-48 rounded-card border border-border p-1.5 ring-0"
            >
              <DropdownMenuItem
                onClick={() => setEditingLimits(true)}
                className="gap-2.5 rounded-control px-2.5 py-2 text-fg-secondary focus:bg-soft focus:text-fg [&_svg]:text-fg-muted focus:[&_svg]:text-fg"
              >
                <SlidersHorizontal />
                Upload limits
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setRemoving(true)}
                className="gap-2.5 rounded-control px-2.5 py-2 text-danger focus:bg-soft focus:text-danger [&_svg]:text-danger"
              >
                <UserMinus />
                {member.name ? "Remove" : "Withdraw invite"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <LimitsDialog
            member={member}
            defaults={defaults}
            ceiling={ceiling}
            open={editingLimits}
            onOpenChange={setEditingLimits}
          />
          <RemoveMemberDialog member={member} open={removing} onOpenChange={setRemoving} />
        </>
      )}
    </li>
  );
}

function describe(member: Member) {
  if (!member.name) return "Invited · hasn’t signed in yet";
  if (member.owner)
    return member.lastSeenAt ? `Owner · active ${relativeTime(member.lastSeenAt)}` : "Owner";
  if (member.role === "admin") return "Admin";
  return member.lastSeenAt ? `Active ${relativeTime(member.lastSeenAt)}` : "Member";
}

/** " · 100 MB · 3,000 pages" when the member has their own limits; nothing on defaults. */
function customLimits(member: Member) {
  if (member.owner || (member.maxPdfSizeMb === null && member.maxPdfPages === null)) return null;
  const { maxPdfSizeMb, maxPdfPages } = member.limits;
  return ` · ${maxPdfSizeMb} MB · ${maxPdfPages.toLocaleString("en-US")} pages`;
}
