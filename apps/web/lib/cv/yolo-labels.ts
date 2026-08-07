import type { AnomalyLabel } from "@/lib/cv/detector";

/**
 * Class index → EVS anomaly label for the hospital-trained YOLOv11-nano export.
 * Adjust when the real model file is dropped into public/models/.
 */
export const YOLO_CLASS_LABELS: AnomalyLabel[] = [
  "liquid_spill",
  "debris",
  "blood_spill",
  "biohazard",
  "overflowing_trash",
  "other",
];

export function labelForClassId(classId: number): AnomalyLabel {
  return YOLO_CLASS_LABELS[classId] ?? "other";
}
