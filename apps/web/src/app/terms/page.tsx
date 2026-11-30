import { LegalDocument } from "@/components/home/LegalDocument";
import { TERMS_COPY } from "@/content/legal";

export default function TermsPage() {
  return (
    <LegalDocument
      title={TERMS_COPY.title}
      otherHref="/privacy"
      otherLabel="Privacy"
      questionsFollow={TERMS_COPY.questionsFollow}
      intro={
        <div className="mt-8 rounded-[22px] bg-coral-wash px-5 py-5">
          <h2 className="m-0 font-brand text-[20px] font-semibold text-ink">{TERMS_COPY.importantTitle}</h2>
          <p className="m-0 mt-2 text-[16px] leading-[1.6] text-ink">{TERMS_COPY.important}</p>
        </div>
      }
      sections={TERMS_COPY.sections}
    />
  );
}
