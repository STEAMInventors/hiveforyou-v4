import { personFirstName } from "@/lib/hives/firm-board";

export function hiveBoardPageDescription(input: {
  firmless: boolean;
  view: "conversation" | "ask";
  assistantName: string;
  viewerIsClient: boolean;
  clientName: string | null;
  staffFirstName: string | null;
}): string {
  if (input.firmless || input.view === "ask") {
    return `Ask about your papers. Answers cite their pages.`;
  }
  const otherSide = input.viewerIsClient
    ? input.staffFirstName?.trim()
      ? personFirstName(input.staffFirstName)
      : "the team"
    : personFirstName(input.clientName ?? "them");
  return `Your conversation with ${otherSide}. ${input.assistantName} doesn't take part here.`;
}