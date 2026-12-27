/** Private actions reached only from the mounted sharing UI. */
/* global globalThis */
import { nextRevision } from '../../../providers/revision'
import { editableShareSource, isApprovalShareSource } from './shareContent'

export function createShareInteraction(dependencies) {
  const { INVITE_SCOPES, emptyInvitation, unresolvedInvitation, safeUrl } = dependencies
  const methods = {
    async selectShareInviteCandidate(selection) {
      if (unresolvedInvitation(this.shareInvitation) || this.shareInvitation.status === 'preparing' || !this.shareCan('canView') || !this.shareCan('canManagePermission')) return false
      const provider = this.session?.getProvider?.('authorization')
      const batch = provider?.shareInviteOptions?.batch === true
      const allowed = ['user', 'department', ...['group', 'user-group', 'agent'].filter(kind => provider?.shareSubjectKinds?.includes(kind))]
      const selected = Array.isArray(selection) && batch ? selection : this.shareDirectory.status === 'ready'
        ? this.shareDirectory.items.filter(item => item.principalId === selection) : []
      if (!selected.length || selected.length > 20 || selected.some(item => !item || item.browseOnly || !/^[A-Za-z0-9._-]{1,128}$/.test(item.principalId) ||
        ['chat', 'document'].includes(item.kind) || batch && !allowed.includes(item.kind || 'user')) ||
        new Set(selected.map(item => item.principalId)).size !== selected.length) return false
      const candidates = selected.map(({ principalId, displayName, kind, isExternal }) => ({ principalId, displayName: displayName || principalId, kind: kind || 'user', ...(isExternal ? { isExternal: true } : {}) }))
      const [candidate] = candidates
      const current = this.shareReadCurrent('invitation', false)
      this._shareInviteCurrent = current
      this.shareInvitation = { ...emptyInvitation(), options: this.shareInvitation.options, candidate, status: 'preparing' }
      await this.loadShareMembers()
      if (!current() || !this.shareCan('canView') || !this.shareCan('canManagePermission')) return false
      if (this.shareMembers.status !== 'ready' || typeof this.shareMembers.authzVersion !== 'string' || !/^(0|[1-9][0-9]*)$/.test(this.shareMembers.authzVersion)) {
        this.shareInvitation = { ...this.shareInvitation, status: 'failed', error: '无法确认当前协作者版本，请重新选择。' }; return false
      }
      for (const person of candidates) {
        const existing = this.shareMembers.items.find(member => member.principalId === person.principalId)
        if (!existing) continue
        if ((existing.kind || 'user') !== person.kind) {
          this.shareInvitation = { ...this.shareInvitation, status: 'failed', error: '协作者身份类型无法核对，请刷新后重新选择。' }; return false
        }
        const fullyRevoked = existing.scopes?.length === 0 && existing.sources?.length > 0 && existing.sources.every(source => source.revoked === true && source.sourceGap === false)
        if (!fullyRevoked) {
          this.shareInvitation = { ...this.shareInvitation, status: 'failed', error: batch ? `${person.displayName} 已是协作者，请在成员管理中核对现有权限。` : '该用户已是协作者，请在成员管理中核对现有权限。' }; return false
        }
      }
      if (typeof globalThis.crypto?.randomUUID !== 'function') {
        this.shareInvitation = { ...this.shareInvitation, status: 'failed', error: '当前环境无法安全创建邀请。' }; return false
      }
      const sourceGrantKey = `ui-share-${globalThis.crypto.randomUUID()}`
      const items = batch ? candidates.map((person, index) => ({
        ...(candidates.length > 1 && provider.shareInviteOptions.individualRoles === true ? { role: 'read' } : {}),
        subject: person.principalId, kind: person.kind, sourceGrantKey: index === 0 ? sourceGrantKey : `ui-share-${globalThis.crypto.randomUUID()}`, sourceRevision: '1',
      })) : null
      this.shareInvitation = { ...this.shareInvitation, status: 'confirm', expectedRevision: this.shareMembers.authzVersion,
        sourceGrantKey, operationId: `share-${globalThis.crypto.randomUUID()}`, ...(items ? { items, candidates } : {}) }
      return true
    },
    prepareShareMemberChange(principalId) {
      if (!this.collaboratorManageOpen || unresolvedInvitation(this.shareInvitation) || !this.shareCan('canView') ||
        !this.shareCan('canManagePermission') || typeof globalThis.crypto?.randomUUID !== 'function' || principalId === this.session?.user?.id) return false
      const member = this.shareMembers.status === 'ready' && this.shareMembers.items.find(item => item.principalId === principalId)
      const source = editableShareSource(member)
      if (!source || typeof source.sourceRevision !== 'string' || !/^(0|[1-9][0-9]*)$/.test(source.sourceRevision) ||
        typeof this.shareMembers.authzVersion !== 'string' || !/^(0|[1-9][0-9]*)$/.test(this.shareMembers.authzVersion)) return false
      this._shareInviteCurrent = this.shareReadCurrent('invitation', false)
      this.shareInvitation = { ...emptyInvitation(), status: 'confirm', changeMember: true,
        candidate: { principalId, displayName: member.displayName || principalId, kind: member.kind || 'user' },
        role: source.scopes.includes('grant.manage') ? 'manage' : source.scopes.includes('document.write') ? 'edit' : 'read',
        expectedRevision: this.shareMembers.authzVersion, sourceGrantKey: source.sourceGrantKey,
        sourceRevision: nextRevision(source.sourceRevision),
        ...(member.kind === 'department' ? { items: [{ subject: principalId, kind: 'department', sourceGrantKey: source.sourceGrantKey,
          sourceRevision: nextRevision(source.sourceRevision) }] } : {}), operationId: `share-${globalThis.crypto.randomUUID()}` }
      return true
    },
    setShareInviteRole(role, subject) {
      const invitation = this.shareInvitation
      if (invitation.items?.some(item => item.role)) {
        if (invitation.status !== 'confirm' || !Object.hasOwn(INVITE_SCOPES, role) ||
          !invitation.items.some(item => item.subject === subject && (item.kind !== 'department' || role !== 'manage'))) return
        this.shareInvitation = { ...invitation, items: invitation.items.map(item => item.subject === subject ? { ...item, role } : item) }
        return
      }
      if (this.shareInvitation.status === 'confirm' && Object.hasOwn(INVITE_SCOPES, role) &&
        (role !== 'manage' || !isApprovalShareSource(this.shareInvitation) &&
          !this.shareInvitation.items?.some(item => item.kind === 'department'))) this.shareInvitation = { ...this.shareInvitation, role }
    },
    setShareInviteOption(key, value) {
      const invitation = this.shareInvitation, capabilities = this.session?.getProvider?.('authorization')?.shareInviteOptions
      if (!this.shareCan('canManagePermission') || invitation.changeMember || !['idle', 'preparing', 'confirm'].includes(invitation.status)) return
      if (key === 'note' ? capabilities?.notify !== true || invitation.options?.notify === false :
        !['notify', 'includeSubpages'].includes(key) || capabilities?.[key] !== true) return
      this.shareInvitation = { ...invitation, options: { ...invitation.options, [key]: key === 'note' ? String(value).slice(0, 500) : value === true } }
    },
    cancelShareInvitation() {
      if (!unresolvedInvitation(this.shareInvitation)) { delete this._shareReadTokens?.invitation; this._shareInviteCurrent = null; this.shareInvitation = emptyInvitation() }
    },
    async submitShareInvitation(remove = false) {
      const invitation = this.shareInvitation, current = this._shareInviteCurrent
      if (invitation.status !== 'confirm' || remove && !invitation.changeMember || !current?.() || !this.shareCan('canView') || !this.shareCan('canManagePermission') || !Object.hasOwn(INVITE_SCOPES, invitation.role)) return false
      const capabilities = this.session.getProvider?.('authorization')?.shareInviteOptions
      if (invitation.items?.some(item => item.role) && !capabilities?.individualRoles) return false
      const notify = capabilities?.notify === true && invitation.options?.notify !== false
      const delivery = !invitation.changeMember && (capabilities?.notify === true || capabilities?.includeSubpages === true) ? {
        notify, includeSubpages: capabilities.includeSubpages === true && invitation.options?.includeSubpages === true,
        note: notify ? invitation.options?.note || '' : '',
      } : null
      this.shareInvitation = { ...invitation, delivery, remove, status: 'sending', error: '' }
      try {
        const result = await this.session.requestShare({ operationId: invitation.operationId, subject: invitation.candidate.principalId,
          ...(invitation.items ? { items: invitation.items } : invitation.candidate.kind && invitation.candidate.kind !== 'user' ? { subjectKind: invitation.candidate.kind } : {}),
          originType: 'share', sourceGrantKey: invitation.sourceGrantKey,
          expectedRevision: invitation.expectedRevision, sourceRevision: invitation.sourceRevision || '1',
          scopes: remove ? [] : INVITE_SCOPES[invitation.role].slice(), ...(remove ? { revoked: true } : {}), ...(delivery ? { invitation: delivery } : {}) })
        if (!current()) return false
        return this.finishShareInvitation(result)
      } catch (error) {
        if (!current()) return false
        this.shareInvitation = { ...invitation, delivery, remove, status: error.status !== 'rejected' ? 'unknown' : 'failed', error: error.status !== 'rejected' ? '邀请结果尚未确认，请查询原操作。' : '邀请未提交成功，请刷新协作者后重新选择。' }
        return false
      }
    },
    async queryShareInvitation() {
      const invitation = this.shareInvitation, current = this._shareInviteCurrent
      if (!['unknown', 'blocked', 'committed'].includes(invitation.status) || !invitation.operationId || !current?.() || !this.shareCan('canView') || !this.shareCan('canManagePermission')) return false
      this.shareInvitation = { ...invitation, status: 'querying', error: '' }
      try {
        const result = await this.session.queryShareOperation(invitation.operationId)
        if (!current()) return false
        return this.finishShareInvitation(result)
      } catch (_) {
        if (current()) this.shareInvitation = { ...invitation, status: 'unknown', error: '原邀请操作尚未确认，请稍后再查询。' }
        return false
      }
    },
    async finishShareInvitation(result) {
      const invitation = this.shareInvitation
      this.shareInvitation = { ...invitation, status: result.status === 'committed' ? 'committed' : 'blocked', verified: false, error: result.status === 'committed' ? '' : '邀请来源尚未就绪，请查询原操作。' }
      if (result.status === 'committed') {
        await this.loadShareMembers()
        if (!this._shareInviteCurrent?.() || this.shareInvitation.operationId !== invitation.operationId) return false
        const entries = invitation.items || [{ subject: invitation.candidate.principalId, kind: invitation.candidate.kind,
          sourceGrantKey: invitation.sourceGrantKey, sourceRevision: invitation.sourceRevision || '1' }]
        const sourcesConfirmed = entries.every(entry => {
          const member = this.shareMembers.items.find(item => item.principalId === entry.subject && (item.kind || 'user') === entry.kind)
          const source = member?.sources?.find(item => item.originType === 'share' && item.sourceGrantKey === entry.sourceGrantKey &&
            !item.sourceGap && item.sourceRevision === entry.sourceRevision)
          const expected = INVITE_SCOPES[entry.role || invitation.role]
          return !!source && (invitation.remove ? source.revoked === true : !source.revoked && expected.every(scope => source.scopes.includes(scope)) &&
            (!entry.role || source.scopes.length === expected.length))
        })
        const delivery = invitation.delivery, receipt = result.invitation
        const deliveryConfirmed = !delivery || receipt?.includeSubpages === delivery.includeSubpages && receipt?.notification === (delivery.notify ? 'queued' : 'skipped')
        const verified = deliveryConfirmed && sourcesConfirmed
        this.shareInvitation = { ...this.shareInvitation, verified, error: verified ? '' : '邀请已提交，成员权限回读尚未确认，请查询原操作。' }
      }
      return result.status === 'committed'
    },
    toggleImageShareRecipient(id, kind) {
      const state = this.imageShare
      if (!state || state.sending) return
      const selected = state.recipients.some(item => item.id === id && item.kind === kind)
      const item = state.results.find(item => item.id === id && item.kind === kind)
      const recipients = selected ? state.recipients.filter(item => item.id !== id || item.kind !== kind) : item ? [...state.recipients, item] : state.recipients
      this.imageShare = { ...state, recipients }
    },
    setImageShareMessage(message) { if (this.imageShare && !this.imageShare.sending) this.imageShare = { ...this.imageShare, message } },
    async submitSelectionShare() {
      const state = this.imageShare, target = this._selectionShareTarget
      if (state?.target !== 'selection' || state.sending || !state.recipients.length) return false
      if (!this.selectionShareTargetValid(target)) { this.closeImageShareDialog(); return false }
      const callback = target.callback
      if (typeof callback !== 'function') { this.imageShare = { ...state, error: '当前宿主尚未配置选区分享服务' }; return false }
      const controller = this._imageShareAbort = new AbortController()
      this._imageShareSearchToken = (this._imageShareSearchToken || 0) + 1
      this.imageShare = { ...state, loading: false, sending: true, error: '' }
      const pending = this.imageShare
      try {
        const url = new URL(target.documentLink)
        if (!/^https?:$/.test(url.protocol) || !safeUrl(url.href)) throw new Error('文档分享地址无效')
        url.hash = `share-${target.blockId}`
        const result = await callback({ selection: JSON.parse(JSON.stringify(state.selection)), url: url.href, recipients: state.recipients.map(item => ({ ...item })), message: state.message, signal: controller.signal })
        if (controller.signal.aborted || this.imageShare !== pending || this._selectionShareTarget !== target) return false
        if (!this.selectionShareTargetValid(target)) { this.closeImageShareDialog(); return false }
        if (result === false) throw new Error('选区分享失败，请重试')
        this._imageShareAbort = null
        this.closeImageShareDialog()
        this.showShareToast('success', '发送成功')
        return true
      } catch (error) {
        if (this.imageShare === pending && !controller.signal.aborted && this._selectionShareTarget === target) {
          if (!this.selectionShareTargetValid(target)) this.closeImageShareDialog()
          else { this._imageShareAbort = null; this.imageShare = { ...state, loading: false, sending: false, error: error?.message || '选区分享失败，请重试' } }
        }
        return false
      }
    },
    async submitImageShare() {
      const state = this.imageShare, callback = this.onImageShare, editor = this.editor, session = this.session
      if (state?.target === 'selection') return this.submitSelectionShare()
      if (!state || state.sending || !state.recipients.length) return false
      if (typeof callback !== 'function') { this.imageShare = { ...state, error: '当前宿主尚未配置图片分享服务' }; return false }
      const node = editor?.state.doc.nodeAt(state.image.pos)
      if (node?.type.name !== 'image' || node.attrs.blockId !== state.image.blockId || node.attrs.src !== state.image.src) { this.imageShare = { ...state, error: '原图片已变化，请重新打开分享' }; return false }
      const controller = this._imageShareAbort = new AbortController()
      this._imageShareSearchToken = (this._imageShareSearchToken || 0) + 1
      this.imageShare = { ...state, loading: false, sending: true, error: '' }
      const pending = this.imageShare
      try {
        const url = new URL(this.shareDocumentLink())
        url.hash = `share-${state.image.blockId}`
        const result = await callback({ image: { ...node.attrs }, url: url.href, recipients: state.recipients.map(item => ({ ...item })), message: state.message, signal: controller.signal })
        if (controller.signal.aborted || this.imageShare !== pending || this.editor !== editor || editor?.isDestroyed || this.session !== session || this.onImageShare !== callback) {
          if (this.imageShare === pending) this.closeImageShareDialog()
          return false
        }
        if (result === false) throw new Error('图片分享失败，请重试')
        this._imageShareAbort = null
        this.closeImageShareDialog()
        this.showShareToast('success', '发送成功')
        return true
      } catch (error) {
        if (this.imageShare === pending && !controller.signal.aborted) {
          if (this.editor !== editor || editor?.isDestroyed || this.session !== session || this.onImageShare !== callback) this.closeImageShareDialog()
          else this.imageShare = { ...state, loading: false, sending: false, error: error?.message || '图片分享失败，请重试' }
        }
        return false
      }
    },
  }
  return { methods }
}
