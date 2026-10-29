import type { ExternalIdentity, OfficialProfileBinding } from '@/api/types'

export function isUsableMicrosoftIdentity(identity: ExternalIdentity) {
  return (
    identity.provider_adapter === 'microsoft' &&
    identity.authorization_status === 'active' &&
    identity.provider_enabled
  )
}

export function availableOfficialBindingIdentities(
  identities: ExternalIdentity[],
  bindings: OfficialProfileBinding[],
) {
  const bound = new Set(bindings.map((binding) => binding.identity_id))
  return identities.filter(
    (identity) => isUsableMicrosoftIdentity(identity) && !bound.has(identity.id),
  )
}
