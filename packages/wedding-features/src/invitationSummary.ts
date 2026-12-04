export type InvitationSummaryCopy = {
  heading: string;
  caption: string;
};

/**
 * Single-guest invitations usually repeat the guest's name as the invitation
 * name, so the card uses a neutral heading instead of showing the name twice.
 */
export function invitationSummaryCopy(
  invitationName: string,
  guestCount: number,
): InvitationSummaryCopy {
  if (guestCount === 1) {
    return { heading: "Seu convite", caption: "Convite individual" };
  }
  return { heading: invitationName, caption: "Convidados neste convite" };
}
