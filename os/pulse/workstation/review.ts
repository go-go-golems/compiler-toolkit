// Documents belong to author processes. Each enrolled reader has at most one live grant.
import type { Context, Grant } from '../os/kernel'
import { policy, requireThat as check } from '../os/kernel'
import { broker, dispose, expose, service, size } from './runtime'

type Draft = { text: string; revision: number }
type Reader = { owner: Context['owner']; access?: { writer: number; grant: Grant } }
const drafts = new Map<number, Draft>()
const readers = new Map<number, Reader>()

function withdraw(writer: number) {
  for (const reader of readers.values()) {
    if (reader.access?.writer !== writer) continue
    const { grant } = reader.access
    delete reader.access
    broker.revoke(grant)
  }
}

// Only the service issues grants for this endpoint. Do not expose it to manifests.
broker.endpoint('review-private', {
  read: {
    check: x => x === null,
    run(_, c) {
      const access = readers.get(c.owner.id)?.access
      check(access && access.grant.id === c.grantId, 'Share ended')
      const draft = drafts.get(access.writer)
      check(draft, 'Draft closed')
      return { ...draft }
    },
  },
})

service('review', {
  save({ text }, { owner }: Context) {
    check(typeof text === 'string' && size(text) <= policy.wire, 'Draft exceeds wire budget')
    const prior = drafts.get(owner.id)
    if (!prior) dispose.get(owner.id)!.add(() => {
      withdraw(owner.id)
      drafts.delete(owner.id)
    })
    const revision = (prior?.revision ?? 0) + 1
    drafts.set(owner.id, { text, revision })
    return { revision }
  },
  join(_, { owner }: Context) {
    if (!readers.has(owner.id)) {
      readers.set(owner.id, { owner })
      dispose.get(owner.id)!.add(() => readers.delete(owner.id))
    }
    return { id: owner.id }
  },
  readers() {
    return [...readers.values()].filter(r => !r.access).map(r => r.owner.id)
  },
  share({ id }, c: Context) {
    const r = readers.get(id)
    check(r && !r.access, 'Choose a waiting reader')
    check(drafts.has(c.owner.id), 'Save a draft first')
    const grant = broker.grant(r.owner, 'Proof', 'review-private', ['read'])
    r.access = { writer: c.owner.id, grant }
    return { id }
  },
  refresh(_, c: Context) {
    const access = readers.get(c.owner.id)?.access
    check(access, 'No active share')
    return broker.send(access.grant, 'read', null, c)
  },
  revoke(_, c: Context) {
    withdraw(c.owner.id)
    return {}
  },
})
expose('review')
