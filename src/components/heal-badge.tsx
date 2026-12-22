import { CircleDashed, CircleSlash, ShieldCheck, Wrench, type LucideIcon } from "lucide-react";
import type { HealStatus } from "@shared/types";
import { HEAL_LABEL } from "@/lib/format";
import { cx } from "./ui";

const LOOK: Record<HealStatus, { icon: LucideIcon; tone: string }> = {
  pending: { icon: CircleDashed, tone: "text-ink-2" },
  reproduced: { icon: Wrench, tone: "text-medium" },
  not_reproduced: { icon: CircleSlash, tone: "text-ink-2" },
  patched: { icon: Wrench, tone: "text-medium" },
  verified: { icon: ShieldCheck, tone: "text-steel" },
  failed: { icon: CircleSlash, tone: "text-high" },
};
export function HealBadge({ status }: { status: HealStatus }) {
  const { icon: Icon, tone } = LOOK[status];
  return (
    <span className={cx("inline-flex items-center gap-1.5 text-sm font-medium", tone)}>
      <Icon aria-hidden className="size-4" />
      {HEAL_LABEL[status]}
    </span>
  );
}
