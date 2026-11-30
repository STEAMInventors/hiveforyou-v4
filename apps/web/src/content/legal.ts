/** Privacy and Terms copy. Domain words for these pages live here. */

export const LEGAL_UPDATED = "November 29, 2026";

/** Set when a public contact address exists. Empty uses the email fallback. */
export const LEGAL_CONTACT_EMAIL = "";

export function legalContactSentence(email: string = LEGAL_CONTACT_EMAIL): string {
  const trimmed = email.trim();
  return trimmed ? `Write to us at ${trimmed}.` : "Reply to any email we send you.";
}

export const PRIVACY_COPY = {
  title: "Our privacy promise",
  updatedLabel: "Last updated",
  summaryTitle: "The short version",
  summary: [
    "Your documents are used only to make your reports.",
    "Only you and the people you invite can see your hive.",
    "We never sell your information.",
    "You can delete your hive at any time.",
  ],
  sections: [
    {
      title: "What we collect",
      text: "Your name and email when you sign in. The documents you add. What you type into the box. For professionals, your firm name and the areas you work in.",
    },
    {
      title: "How we use it",
      text: "We read your documents to write your reports, find what's missing, and list questions to ask. We use your email to sign you in. That's it.",
    },
    {
      title: "Who helps us run HiveForYou",
      text: "A few trusted companies store your files and run the AI that reads them. They may use your information only to provide this service to us.",
    },
    {
      title: "Who can see your hive",
      text: "You, and anyone you invite, such as an advocate or attorney. You can remove someone at any time. We look inside a hive only if you ask for help or the law requires it.",
    },
    {
      title: "Information about children",
      text: "Parents often add school records about their child. HiveForYou is for adults. We treat a child's records with the same care as yours and use them only for that hive.",
    },
    {
      title: "Deleting your hive",
      text: "You can delete a hive from its menu. When you do, its documents and reports are removed.",
    },
  ],
  questionsTitle: "Questions",
  questionsFollow: "If we change this promise, we will tell you before the change takes effect.",
} as const;

export const TERMS_COPY = {
  title: "Terms of use",
  updatedLabel: "Last updated",
  importantTitle: "The most important part",
  important:
    "HiveForYou helps you understand your paperwork. It is not a lawyer, doctor or financial advisor, and it does not give legal, medical or financial advice. Always check an answer against the page it came from before you act on it.",
  sections: [
    {
      title: "Your documents stay yours",
      text: "You own what you add. You let us read it only to make your reports. Only add documents you have the right to share.",
    },
    {
      title: "Your account",
      text: "You must be 18 or older. Keep your sign-in safe. You are in charge of who you invite into your hive.",
    },
    {
      title: "For professionals",
      text: "If you use HiveForYou for clients, you are still responsible for your own advice and for following the rules of your profession. Our reports help your review. They do not replace it.",
    },
    {
      title: "Fair use",
      text: "Don't use HiveForYou to break the law, upload someone else's private papers without permission, or try to get into hives that aren't yours.",
    },
    {
      title: "Paid features",
      text: "Some features may cost money in the future. We will always show the price before you pay.",
    },
  ],
  questionsTitle: "Questions",
  questionsFollow: "If these terms change, we will tell you first.",
} as const;
