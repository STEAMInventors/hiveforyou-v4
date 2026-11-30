import { LegalDocument } from "@/components/home/LegalDocument";
import { PRIVACY_COPY } from "@/content/legal";

export default function PrivacyPage() {
  return (
    <LegalDocument
      title={PRIVACY_COPY.title}
      otherHref="/terms"
      otherLabel="Terms"
      questionsFollow={PRIVACY_COPY.questionsFollow}
      intro={
        <div className="mt-8 rounded-[22px] bg-mist px-5 py-5">
          <h2 className="m-0 font-brand text-[20px] font-semibold text-ink">{PRIVACY_COPY.summaryTitle}</h2>
          <ul className="m-0 mt-3 list-disc space-y-2 pl-5 text-[16px] leading-[1.55] text-ink">
            {PRIVACY_COPY.summary.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      }
      sections={PRIVACY_COPY.sections}
    />
  );
}
