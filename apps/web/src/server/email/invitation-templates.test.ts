import { readingGrade } from "@hiveforyou/contracts";
import { describe, expect, it } from "vitest";

import {
  firmInviteSubject,
  memberInviteSubject,
  renderClientInviteEmail,
  renderFirmInviteEmail,
  renderMemberInviteEmail,
  renderProfessionalInviteEmail,
} from "./invitation-templates";

describe("invitation email templates", () => {
  it("does not include document filenames or body content", () => {
    const client = renderClientInviteEmail({
      professionalName: "Alex Morgan",
      inviteUrl: "https://example.com/invite/abc",
      requestedItemCount: 2,
    });
    expect(client.text).not.toMatch(/\.pdf|statement-\d|figure-\d/i);
    expect(client.html).not.toMatch(/\.pdf|statement-\d|figure-\d/i);

    const pro = renderProfessionalInviteEmail({
      ownerName: "Jordan Lee",
      hiveName: "Maya Chen",
      inviteUrl: "https://example.com/invite/def",
    });
    expect(pro.text).not.toMatch(/\.pdf|sheet-\d|total-/i);
    expect(pro.html).not.toMatch(/\.pdf|sheet-\d|total-/i);

    const firm = renderFirmInviteEmail({
      ownerName: "Maria",
      firmName: "Rivera Law",
      inviteUrl: "https://example.com/firm-invite/abc",
    });
    expect(firmInviteSubject("Maria", "Rivera Law")).toBe("Maria added you to Rivera Law on HiveForYou");
    expect(firm.text).toContain("Maria added you to Rivera Law on HiveForYou");
    expect(firm.text).not.toMatch(/\.pdf|pay stub/i);
  });

  it("shares a hive with someone you trust in one plain line", () => {
    const note = "Can you look at this before Thursday?";
    const email = renderMemberInviteEmail({
      inviterName: "Priya Raman",
      hiveName: "Arjun's hive",
      inviteUrl: "https://example.com/invite/member",
      note,
    });
    expect(memberInviteSubject("Priya Raman", "Arjun's hive")).toBe("Priya Raman shared Arjun's hive with you");
    expect(email.text).toContain("Priya Raman shared Arjun's hive with you on HiveForYou. You can see and add everything.");
    expect(email.text).toContain(`"${note}"`);
    expect(email.html).toContain("Open the hive");
    expect(email.text.startsWith("Hi ")).toBe(false);
    expect(readingGrade(email.text)).toBeLessThanOrEqual(8);

    const named = renderMemberInviteEmail({
      inviterName: "Priya Raman",
      hiveName: "Arjun's hive",
      inviteUrl: "https://example.com/invite/member",
      note,
      invitedName: "Arjun Mehta",
    });
    expect(named.text.startsWith("Hi Arjun,")).toBe(true);
    expect(named.html).toContain("Hi Arjun,");
    expect(readingGrade(named.text)).toBeLessThanOrEqual(8);

    const namedPro = renderProfessionalInviteEmail({
      ownerName: "Priya Raman",
      hiveName: "Arjun's hive",
      inviteUrl: "https://example.com/invite/pro",
      note,
      invitedName: "Arjun Mehta",
    });
    expect(namedPro.text.startsWith("Hi Arjun,")).toBe(true);
    expect(namedPro.html).toContain("Hi Arjun,");

    const pro = renderProfessionalInviteEmail({
      ownerName: "Priya Raman",
      hiveName: "Arjun's hive",
      inviteUrl: "https://example.com/invite/pro",
      note,
    });
    expect(pro.text).toContain(`"${note}"`);
  });
});