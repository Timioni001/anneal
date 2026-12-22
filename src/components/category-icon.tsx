import {
  Bomb,
  FileX,
  Gauge,
  LockOpen,
  PointerOff,
  ServerCrash,
  ShieldAlert,
  Unlink,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import type { Category } from "@shared/types";
import { cx } from "./ui";

const ICONS: Record<Category, LucideIcon> = {
  crash: Bomb,
  network: WifiOff,
  broken_link: Unlink,
  broken_asset: FileX,
  slow: Gauge,
  mixed_content: LockOpen,
  api_error: ServerCrash,
  dead_button: PointerOff,
  security: ShieldAlert,
};

/** Solid black tile with the glyph cut out of it. */
export function IconTile({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return (
    <span
      aria-hidden
      className={cx("grid size-10 shrink-0 place-items-center rounded-sm bg-ink text-on-ink", className)}
    >
      <Icon className="size-5" strokeWidth={2.25} />
    </span>
  );
}
export const CategoryIcon = ({ category }: { category: Category }) => <IconTile icon={ICONS[category]} />;
