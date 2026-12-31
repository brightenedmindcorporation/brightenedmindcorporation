import { Armchair, Boxes, Sparkles, Speaker, Tent, Truck, type LucideProps } from "lucide-react";
import type { EventService } from "@/content/events";

const ICONS = { speaker: Speaker, sparkles: Sparkles, armchair: Armchair, tent: Tent, truck: Truck, boxes: Boxes };

export default function EventIcon({ name, ...props }: { name: EventService["icon"] } & LucideProps) {
  const Icon = ICONS[name];
  return <Icon {...props} />;
}
