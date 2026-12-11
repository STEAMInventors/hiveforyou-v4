import type { InvitationEmailRole } from "./types";

const LOGO_URL = "https://hiveforyou.com/brand/hiveforyou-mark.svg";

export type ClientInviteTemplateInput = {
  professionalName: string;
  inviteUrl: string;
  requestedItemCount: number;
};

export type ProfessionalInviteTemplateInput = {
  ownerName: string;
  hiveName: string;
  inviteUrl: string;
  note?: string;
  invitedName?: string;
};

export type MemberInviteTemplateInput = {
  inviterName: string;
  hiveName: string;
  inviteUrl: string;
  note?: string;
  invitedName?: string;
};

export function clientInviteSubject(professionalName: string, requestedItemCount: number): string {
  if (requestedItemCount > 0) {
    return `${professionalName} needs ${requestedItemCount} items from you`;
  }
  return `${professionalName} opened a hive for you`;
}

export function clientInviteFromDisplay(professionalName: string): string {
  return `HiveForYou, for ${professionalName}`;
}

export function renderClientInviteEmail(input: ClientInviteTemplateInput): { text: string; html: string } {
  const headline =
    input.requestedItemCount > 0
      ? `${input.professionalName} needs ${input.requestedItemCount} items from you`
      : `${input.professionalName} opened a hive for you`;
  const text = [
    headline,
    "",
    `${input.professionalName} invited you to a hive on HiveForYou.`,
    "You can send documents from your phone.",
    input.inviteUrl,
    "",
    "No password. You'll get a sign-in code at this address.",
  ].join("\n");
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;color:#1a1a1a">
<img src="${LOGO_URL}" alt="HiveForYou" width="40" height="40" />
<p style="font-size:16px;line-height:1.5">${headline}</p>
<p style="font-size:15px;line-height:1.55">${input.professionalName} invited you to a hive on HiveForYou. You can send documents from your phone.</p>
<p><a href="${input.inviteUrl}" style="color:#1A56C4">Open your hive</a></p>
<p style="font-size:14px;color:#4A525C">No password. You'll get a sign-in code at this address.</p>
</body></html>`;
  return { text, html };
}

export function professionalInviteSubject(ownerName: string): string {
  return `${ownerName} shared a hive with you`;
}

function quoteBlock(note: string | undefined): { text: string; html: string } {
  const trimmed = note?.trim() ?? "";
  if (!trimmed) return { text: "", html: "" };
  return {
    text: `\n\n"${trimmed}"`,
    html: `<blockquote style="margin:12px 0;padding-left:12px;border-left:3px solid #C9CED4;color:#1a1a1a">${escapeHtml(trimmed)}</blockquote>`,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inviteeFirstName(name: string | undefined): string {
  return name?.trim().split(/\s+/)[0] ?? "";
}

function greeting(name: string | undefined): { text: string[]; html: string } {
  const first = inviteeFirstName(name);
  if (!first) return { text: [], html: "" };
  return {
    text: [`Hi ${first},`, ""],
    html: `<p style="font-size:16px;line-height:1.5">Hi ${escapeHtml(first)},</p>`,
  };
}

export function renderProfessionalInviteEmail(input: ProfessionalInviteTemplateInput): {
  text: string;
  html: string;
} {
  const quote = quoteBlock(input.note);
  const hello = greeting(input.invitedName);
  const text = [
    ...hello.text,
    `${input.ownerName} shared a hive with you`,
    "",
    `Hive name: ${input.hiveName}${quote.text}`,
    "You'll see a read-only summary until you choose to take it on.",
    input.inviteUrl,
  ].join("\n");
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;color:#1a1a1a">
<img src="${LOGO_URL}" alt="HiveForYou" width="40" height="40" />
${hello.html}
<p style="font-size:16px;line-height:1.5">${escapeHtml(input.ownerName)} shared a hive with you</p>
<p style="font-size:15px;line-height:1.55"><strong>${escapeHtml(input.hiveName)}</strong></p>
${quote.html}
<p style="font-size:15px;line-height:1.55">You'll see a read-only summary until you choose to take it on.</p>
<p><a href="${input.inviteUrl}" style="color:#1A56C4">Open the summary</a></p>
</body></html>`;
  return { text, html };
}

export function memberInviteSubject(inviterName: string, hiveName: string): string {
  return `${inviterName} shared ${hiveName} with you`;
}

export function renderMemberInviteEmail(input: MemberInviteTemplateInput): { text: string; html: string } {
  const line = `${input.inviterName} shared ${input.hiveName} with you on HiveForYou. You can see and add everything.`;
  const quote = quoteBlock(input.note);
  const hello = greeting(input.invitedName);
  const text = [
    ...hello.text,
    `${line}${quote.text}`,
    "",
    input.inviteUrl,
    "",
    "No password. You'll get a sign-in code at this address.",
  ].join("\n");
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;color:#1a1a1a">
<img src="${LOGO_URL}" alt="HiveForYou" width="40" height="40" />
${hello.html}
<p style="font-size:16px;line-height:1.5">${escapeHtml(line)}</p>
${quote.html}
<p><a href="${input.inviteUrl}" style="color:#1A56C4">Open the hive</a></p>
<p style="font-size:14px;color:#4A525C">No password. You'll get a sign-in code at this address.</p>
</body></html>`;
  return { text, html };
}

export function invitationRoleLabel(role: InvitationEmailRole): InvitationEmailRole {
  return role;
}

export type FirmInviteTemplateInput = {
  ownerName: string;
  firmName: string;
  inviteUrl: string;
};

export function firmInviteSubject(ownerName: string, firmName: string): string {
  return `${ownerName} added you to ${firmName} on HiveForYou`;
}

export function renderFirmInviteEmail(input: FirmInviteTemplateInput): { text: string; html: string } {
  const line = firmInviteSubject(input.ownerName, input.firmName);
  const text = [line, "", "You can sign in with this email. No password.", input.inviteUrl].join("\n");
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;color:#1a1a1a">
<img src="${LOGO_URL}" alt="HiveForYou" width="40" height="40" />
<p style="font-size:16px;line-height:1.5">${line}</p>
<p style="font-size:15px;line-height:1.55">You can sign in with this email. No password.</p>
<p><a href="${input.inviteUrl}" style="color:#1A56C4">Open HiveForYou</a></p>
</body></html>`;
  return { text, html };
}