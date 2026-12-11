import type { HiveInvitationRole } from "@hiveforyou/contracts";

import {
  clientInviteFromDisplay,
  clientInviteSubject,
  memberInviteSubject,
  professionalInviteSubject,
  renderClientInviteEmail,
  renderMemberInviteEmail,
  renderProfessionalInviteEmail,
} from "@/server/email/invitation-templates";
import { resolveEmailSender } from "@/server/email";

export type SendInvitationEmailInput = {
  role: HiveInvitationRole;
  toEmail: string;
  inviteUrl: string;
  ownerOrProfessionalName: string;
  hiveName: string;
  requestedItemCount?: number;
  note?: string;
  invitedName?: string;
};

export async function sendInvitationEmail(input: SendInvitationEmailInput): Promise<void> {
  const sender = resolveEmailSender();
  if (input.role === "client") {
    const subject = clientInviteSubject(input.ownerOrProfessionalName, input.requestedItemCount ?? 0);
    const { text, html } = renderClientInviteEmail({
      professionalName: input.ownerOrProfessionalName,
      inviteUrl: input.inviteUrl,
      requestedItemCount: input.requestedItemCount ?? 0,
    });
    await sender.send({
      to: input.toEmail,
      subject,
      text,
      html,
      fromDisplay: clientInviteFromDisplay(input.ownerOrProfessionalName),
    });
    return;
  }
  if (input.role === "member") {
    const subject = memberInviteSubject(input.ownerOrProfessionalName, input.hiveName);
    const { text, html } = renderMemberInviteEmail({
      inviterName: input.ownerOrProfessionalName,
      hiveName: input.hiveName,
      inviteUrl: input.inviteUrl,
      note: input.note,
      invitedName: input.invitedName,
    });
    await sender.send({
      to: input.toEmail,
      subject,
      text,
      html,
      fromDisplay: "HiveForYou",
    });
    return;
  }
  const subject = professionalInviteSubject(input.ownerOrProfessionalName);
  const { text, html } = renderProfessionalInviteEmail({
    ownerName: input.ownerOrProfessionalName,
    hiveName: input.hiveName,
    inviteUrl: input.inviteUrl,
    note: input.note,
    invitedName: input.invitedName,
  });
  await sender.send({
    to: input.toEmail,
    subject,
    text,
    html,
    fromDisplay: "HiveForYou",
  });
}