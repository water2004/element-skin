export const inviteDraft = {
  inviteMode: 'manual',
  customInviteCode: 'REVIEW-INVITE',
  previewInviteCode: 'PREVIOUS-PREVIEW',
  inviteUsesMode: 'unlimited',
  inviteUses: 8,
  inviteNote: 'Draft invite note',
}

export const emptyInviteDraft = {
  inviteMode: 'auto',
  customInviteCode: '',
  previewInviteCode: '',
  inviteUsesMode: 'limited',
  inviteUses: 1,
  inviteNote: '',
}

export const emptyInvites = {
  data: { items: [], has_next: false, next_cursor: null, page_size: 20 },
}

export const createResult = {
  data: { code: inviteDraft.customInviteCode, total_uses: null, note: inviteDraft.inviteNote },
}
