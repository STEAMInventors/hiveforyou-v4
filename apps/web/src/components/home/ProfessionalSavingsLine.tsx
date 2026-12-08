import {
  professionalSavingsSentence,
  type ProfessionalSavingsMetric,
} from "@/content/front-page";

/** Renders the measured savings line, or nothing while the metric is null. */
export function ProfessionalSavingsLine({ metric }: { metric: ProfessionalSavingsMetric | null }) {
  const sentence = professionalSavingsSentence(metric);
  if (!sentence) return null;
  return <p className="m-0 mt-4 text-[15px] text-line-strong">{sentence}</p>;
}
