window.__ModuleLoader__.load({
  id: '@local/dsh-data-backup',
  factory(require) {
    const React = require('react')
    const { createPortal } = require('react-dom')
    const h = React.createElement
    const { useEffect, useRef, useState } = React

    /** Locale namespace owned by this plugin. */
    const NS = 'dshDataBackup'
    /** Route prefix, resolved against the document base like every other plugin route. */
    const API = 'api/dsh-data-backup/'

    const ZH = {
      'nav': '备份与还原',
      'button.backup': '备份',
      'button.aria': '备份 DeepSeek Harness 数据',
      'dialog.title': '备份数据',
      'dialog.close': '关闭',
      'dialog.location': '保存位置',
      'dialog.locationPlaceholder': '默认：{dir}',
      'dialog.pick': '选择位置',
      'dialog.fileName': '文件名',
      'dialog.hint': '备份包含会话记录、设置、凭据和插件配置，不包含工作区文件。',
      'dialog.cancel': '取消',
      'dialog.start': '开始备份',
      'dialog.running': '正在备份…',
      'dialog.done': '备份完成：{path}',
      'dialog.again': '再备份一次',
      'restore.title': '还原',
      'restore.description': '从 zip 备份文件还原 DSH 数据。开始前会自动将当前数据另存为一份备份。',
      'restore.choose': '选择备份文件…',
      'restore.start': '开始还原',
      'restore.running': '正在还原…',
      'restore.confirmHint': '还原会覆盖当前数据，请确认已选择正确的备份文件。',
      'restore.done': '已还原 {count} 个文件。',
      'restore.failedCount': '有 {count} 个文件未能写入。',
      'restore.preRestore': '还原前备份：{path}',
      'restore.restart': '建议重启 DSH 后再继续使用，以便所有数据重新加载。',
      'restore.reload': '重新加载页面',
      'auto.title': '自动备份',
      'auto.enable': '启用自动备份',
      'auto.enableHint': '按间隔自动备份，并在保留上限内清理最旧的自动备份。',
      'auto.interval': '备份间隔（分钟）',
      'auto.keep': '保留文件上限',
      'auto.dir': '备份文件保存路径',
      'auto.dirHint': '留空则保存在默认目录：{dir}',
      'auto.pick': '选择目录',
      'auto.save': '保存',
      'auto.saving': '正在保存…',
      'auto.saved': '已保存',
      'auto.last': '最近一次自动备份',
      'auto.never': '尚无自动备份',
      'auto.removed': '已清理 {count} 个旧备份',
      'number.invalid': '请输入 1 到 {max} 之间的整数',
      'error.generic': '操作失败：{message}',
      'picker.unavailable': '此环境不支持选择目录，请手动输入路径。',
      'toast.autoBackup': '自动备份成功',
      'toast.autoBackupFailed': '自动备份失败：{message}',
      'toast.backupDone': '备份完成',
      'toast.restoreDone': '还原完成',
    }
    const EN = {
      'nav': 'Backup and restore',
      'button.backup': 'Back up',
      'button.aria': 'Back up DeepSeek Harness data',
      'dialog.title': 'Back up data',
      'dialog.close': 'Close',
      'dialog.location': 'Save location',
      'dialog.locationPlaceholder': 'Default: {dir}',
      'dialog.pick': 'Choose location',
      'dialog.fileName': 'File name',
      'dialog.hint': 'The backup holds sessions, settings, credentials, and plugin configuration, never workspace files.',
      'dialog.cancel': 'Cancel',
      'dialog.start': 'Start backup',
      'dialog.running': 'Backing up…',
      'dialog.done': 'Backup complete: {path}',
      'dialog.again': 'Back up again',
      'restore.title': 'Restore',
      'restore.description': 'Restore DSH data from a zip backup. The current data is archived first.',
      'restore.choose': 'Choose backup file…',
      'restore.start': 'Start restore',
      'restore.running': 'Restoring…',
      'restore.confirmHint': 'Restoring overwrites the current data. Make sure this is the backup you want.',
      'restore.done': 'Restored {count} files.',
      'restore.failedCount': '{count} files could not be written.',
      'restore.preRestore': 'Pre-restore backup: {path}',
      'restore.restart': 'Restart DSH before continuing so every part of it reloads the restored data.',
      'restore.reload': 'Reload page',
      'auto.title': 'Automatic backup',
      'auto.enable': 'Enable automatic backup',
      'auto.enableHint': 'Backs up on the interval and removes the oldest automatic backups beyond the limit.',
      'auto.interval': 'Backup interval (minutes)',
      'auto.keep': 'Backups to keep',
      'auto.dir': 'Backup save location',
      'auto.dirHint': 'Empty uses the default directory: {dir}',
      'auto.pick': 'Choose directory',
      'auto.save': 'Save',
      'auto.saving': 'Saving…',
      'auto.saved': 'Saved',
      'auto.last': 'Latest automatic backup',
      'auto.never': 'No automatic backup yet',
      'auto.removed': 'Removed {count} old backups',
      'number.invalid': 'Enter a whole number from 1 to {max}',
      'error.generic': 'The action failed: {message}',
      'picker.unavailable': 'This environment cannot choose a directory; enter the path instead.',
      'toast.autoBackup': 'Automatic backup succeeded',
      'toast.autoBackupFailed': 'Automatic backup failed: {message}',
      'toast.backupDone': 'Backup complete',
      'toast.restoreDone': 'Restore complete',
    }
    const DICTS = { en: EN, zh: ZH, ja: EN, es: EN, fr: EN, de: EN, ru: EN, pt: EN }

    /** Full-opacity hold of a banner and its fade, matching the stylesheet below. */
    const TOAST_HOLD_MS = 3000
    const TOAST_FADE_MS = 1000

    const CSS = `
.dcb-foot {
  box-sizing: border-box;
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--dsh-sidebar-label-gap, 8px);
  width: auto;
  height: 40px;
  margin: 0;
  padding: 0 calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 0px));
  border: none;
  border-inline: var(--dsh-sidebar-paint-inset, 0px) solid transparent;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  background-clip: padding-box;
  cursor: pointer;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 14px;
  line-height: 22px;
  text-align: left;
}
.dcb-foot:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dcb-foot:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.dcb-foot-icon {
  flex: none;
  display: inline-flex;
  width: 16px;
  height: 16px;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-secondary);
}
.dcb-foot-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dcb-foot.is-rail {
  width: 36px;
  height: 36px;
  margin: 0 auto;
  padding: 0;
  justify-content: center;
  border-inline: 0;
  background-clip: border-box;
}

.dcb-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}
.dcb-mask { position: absolute; inset: 0; background: var(--dsw-alias-bg-mask-1); }
.dcb-dialog {
  box-sizing: border-box;
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: min(460px, 100%);
  max-height: calc(100vh - 48px);
  padding: 0 0 20px;
  overflow: auto;
  border: 0;
  border-radius: var(--dsw-radius-panel, var(--dsw-radius-xl));
  background: var(--dsw-alias-bg-layer-2);
  box-shadow: var(--dsw-elevation-prominent);
  color: var(--dsw-alias-label-primary);
}
.dcb-dialog:focus { outline: none; }
.dcb-dialog-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 20px 14px 4px 24px;
}
.dcb-dialog-title { margin: 0; font-size: 16px; line-height: 24px; font-weight: 500; }
.dcb-close {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.dcb-close:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dcb-dialog-body { display: flex; flex-direction: column; gap: 16px; padding: 0 24px; }
.dcb-dialog-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 4px 24px 0; }

.dcb-field { display: flex; flex-direction: column; gap: 6px; }
.dcb-label { font-size: 13px; font-weight: 500; line-height: 1.5; }
.dcb-input {
  box-sizing: border-box;
  width: 100%;
  height: 34px;
  padding: 0 12px;
  border: 0.5px solid var(--dsw-alias-border-l4);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-3);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  line-height: 1.5;
}
.dcb-input:focus-visible { outline: none; border-color: var(--dsw-alias-state-business-primary); }
.dcb-input:disabled { color: var(--dsw-alias-label-tertiary); }
.dcb-input-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dcb-input-row > .dcb-input { flex: 1; min-width: 0; }
.dcb-hint { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
.dcb-error { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-state-error-primary); }
.dcb-notice { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.dcb-result {
  margin: 0;
  padding: 10px 12px;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-module-platform);
  font-size: 12px;
  line-height: 1.6;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
}

.dcb-button {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 32px;
  padding: 0 14px;
  border: none;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  line-height: 22px;
  cursor: pointer;
  white-space: nowrap;
}
.dcb-button:disabled { cursor: not-allowed; opacity: 0.4; }
.dcb-button.is-primary { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
.dcb-button.is-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
.dcb-button.is-outline { box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l3); }
.dcb-button.is-outline:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dcb-button.is-ghost:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dcb-button:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}

.dcb-page { display: flex; flex-direction: column; gap: 28px; padding: 8px 0 16px; font-size: 13px; line-height: 22px; }
.dcb-section { display: flex; flex-direction: column; gap: 12px; }
.dcb-section-title { margin: 0; font-size: 14px; font-weight: 500; line-height: 20px; color: var(--dsw-alias-label-primary); }
.dcb-section-desc { margin: 0; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-tertiary); }
.dcb-rows { display: flex; flex-direction: column; }
.dcb-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 0;
  border-top: 0.5px solid var(--dsw-alias-border-l2);
}
.dcb-row:first-child { border-top: none; }
.dcb-row-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dcb-row-title { font-size: 13px; line-height: 20px; }
.dcb-row-hint { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
.dcb-row-control { display: flex; align-items: center; gap: 8px; flex: none; }
.dcb-number { width: 88px; height: 30px; padding: 0 8px; text-align: right; }
.dcb-file-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
}
.dcb-progress {
  position: relative;
  height: 4px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--dsw-alias-bg-skeleton);
}
.dcb-progress > span {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--dsw-alias-brand-primary);
  transition: width 0.2s ease;
}
.dcb-saved { font-size: 12px; color: var(--dsw-alias-state-success-primary); }

.dcb-switch {
  box-sizing: border-box;
  position: relative;
  flex: 0 0 auto;
  width: 36px;
  height: 20px;
  padding: 2px;
  border: 0;
  border-radius: 999px;
  background: var(--dsw-alias-border-l3);
  cursor: pointer;
}
.dcb-switch[aria-checked='true'] { background: var(--dsw-alias-brand-primary); }
.dcb-switch:disabled { cursor: default; opacity: 0.5; }
.dcb-switch:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
.dcb-thumb {
  display: block;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--dsw-alias-label-primary-foreground);
  transition: transform 0.12s ease;
}
.dcb-switch[aria-checked='false'] .dcb-thumb { background: var(--dsw-alias-switch-thumb); }
.dcb-switch[aria-checked='true'] .dcb-thumb { transform: translate(16px); }

.dcb-toast {
  position: fixed;
  top: 40px;
  left: 50%;
  z-index: 1100;
  display: flex;
  align-items: center;
  gap: 10px;
  width: max-content;
  max-width: min(640px, calc(100vw - 48px));
  padding: 12px 16px;
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-toast-bg);
  color: var(--dsw-alias-toast-label);
  font-size: 14px;
  line-height: 22px;
  box-shadow: var(--dsw-shadow-lv3);
  pointer-events: none;
  transform: translate(-50%);
  animation: dcb-toast-in 0.16s ease-out, dcb-toast-fade 1s ease var(--dcb-toast-hold, 3s) forwards;
}
.dcb-toast-icon { display: grid; place-items: center; flex: none; color: var(--dsw-alias-state-success-primary); }
.dcb-toast.is-warning .dcb-toast-icon { color: var(--dsw-alias-state-warn-label); }
.dcb-toast-text { min-width: 0; }
@keyframes dcb-toast-in { 0% { opacity: 0; transform: translate(-50%, -6px); } to { opacity: 1; transform: translate(-50%); } }
@keyframes dcb-toast-fade { to { opacity: 0; visibility: hidden; } }
@media (prefers-reduced-motion: reduce) {
  .dcb-toast { animation: dcb-toast-fade 1s ease var(--dcb-toast-hold, 3s) forwards; }
}
`

    const CHECK_ICON = h('svg', {
      viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', 'aria-hidden': true,
    },
    h('path', {
      d: 'M12.5303 6.53027L8.80273 10.2578C8.54967 10.5109 8.31796 10.7439 8.10645 10.9141C7.88375 11.0932 7.616 11.2602 7.27344 11.3145C7.09229 11.3431 6.90771 11.3431 6.72656 11.3145C6.384 11.2602 6.11625 11.0932 5.89355 10.9141C5.68204 10.7439 5.45033 10.5109 5.19727 10.2578L3.46973 8.53027L4.53027 7.46973L6.25781 9.19727C6.53457 9.47402 6.70036 9.63859 6.83398 9.74609C6.95637 9.84453 6.98241 9.83644 6.96094 9.83301C6.98679 9.83709 7.01321 9.83709 7.03906 9.83301C7.01759 9.83644 7.04363 9.84453 7.16602 9.74609C7.29964 9.63859 7.46543 9.47402 7.74219 9.19727L11.4697 5.46973L12.5303 6.53027Z',
      fill: 'currentColor',
    }),
    h('path', {
      d: 'M14.5996 8C14.5996 4.35492 11.6451 1.40039 8 1.40039C4.35492 1.40039 1.40039 4.35492 1.40039 8C1.40039 11.6451 4.35492 14.5996 8 14.5996C11.6451 14.5996 14.5996 11.6451 14.5996 8ZM15.9004 8C15.9004 12.363 12.363 15.9004 8 15.9004C3.63695 15.9004 0.0996094 12.363 0.0996094 8C0.0996094 3.63695 3.63695 0.0996094 8 0.0996094C12.363 0.0996094 15.9004 3.63695 15.9004 8Z',
      fill: 'currentColor',
    }))

    const WARNING_ICON = h('svg', {
      viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', 'aria-hidden': true,
    }, h('path', {
      d: 'M8 1.6 15.2 14H0.8L8 1.6Zm0 3.6a.75.75 0 0 0-.75.8l.2 3.6a.55.55 0 0 0 1.1 0l.2-3.6A.75.75 0 0 0 8 5.2Zm0 6a.85.85 0 1 0 0 1.7.85.85 0 0 0 0-1.7Z',
      fill: 'currentColor',
    }))

    const BACKUP_ICON = h('svg', {
      viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', 'aria-hidden': true,
    },
    h('path', { d: 'M2.4 2.6h11.2v2.9H2.4z', fill: 'currentColor', opacity: 0.55 }),
    h('path', {
      d: 'M3.1 6.2h9.8v5.9c0 .7-.6 1.3-1.3 1.3H4.4c-.7 0-1.3-.6-1.3-1.3V6.2Z',
      stroke: 'currentColor', 'stroke-width': 1.1, 'stroke-linejoin': 'round',
    }),
    h('path', {
      d: 'M8 7.1v3.3M6.4 8.9 8 10.5l1.6-1.6',
      stroke: 'currentColor', 'stroke-width': 1.1, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    }))

    const CLOSE_ICON = h('svg', {
      viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true,
    }, h('path', { d: 'm4 4 8 8M12 4l-8 8', stroke: 'currentColor', 'stroke-width': 1.3, 'stroke-linecap': 'round' }))

    /** A snapshot store the slot renderer turns into a `use…` hook. */
    function createStore(initial) {
      let state = initial
      const listeners = new Set()
      return {
        getSnapshot: () => state,
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set(next) {
          const value = typeof next === 'function' ? next(state) : { ...state, ...next }
          if (value === state) return
          state = value
          for (const listener of [...listeners]) listener()
        },
      }
    }

    /** The failure text of one API answer. */
    function answerError(answer, fallback) {
      if (answer !== null && typeof answer === 'object' && typeof answer.error === 'string') return answer.error
      return fallback
    }

    /** POST one JSON request to this plugin's Host routes. */
    async function request(path, body) {
      const response = await fetch(new URL(API + path, document.baseURI), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify(body ?? {}),
      })
      try {
        return await response.json()
      } catch {
        throw new Error(`HTTP ${response.status}`)
      }
    }

    /** Upload one archive to the restore route with progress feedback. */
    function uploadArchive(file, onProgress) {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open('POST', new URL(`${API}restore`, document.baseURI).href)
        xhr.setRequestHeader('content-type', 'application/octet-stream')
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total)
        }
        xhr.onload = () => {
          if (xhr.status !== 200) {
            reject(new Error(`HTTP ${xhr.status}`))
            return
          }
          try {
            resolve(JSON.parse(xhr.responseText))
          } catch {
            reject(new Error('the server answered with invalid JSON'))
          }
        }
        xhr.onerror = () => { reject(new Error('the upload connection failed')) }
        xhr.onabort = () => { reject(new Error('the upload was cancelled')) }
        xhr.send(file)
      })
    }

    /** One button; `variant` picks the host button treatment. */
    function Button({ variant, children, className, ...rest }) {
      const variantClass = variant === 'primary' ? ' is-primary' : variant === 'outline' ? ' is-outline' : ' is-ghost'
      return h('button', {
        type: 'button',
        ...rest,
        className: `dcb-button${variantClass}${className === undefined ? '' : ` ${className}`}`,
      }, children)
    }

    /** One labelled field. */
    function Field({ label, hint, htmlFor, children }) {
      return h('div', { className: 'dcb-field' },
        label === undefined ? null : h('label', { className: 'dcb-label', htmlFor }, label),
        children,
        hint === undefined || hint === null ? null : h('p', { className: 'dcb-hint' }, hint))
    }

    /** The switch matching the host control. */
    function Switch({ checked, label, disabled, onChange }) {
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': checked,
        'aria-label': label,
        title: label,
        disabled,
        className: 'dcb-switch',
        onClick: () => { onChange(!checked) },
      }, h('span', { className: 'dcb-thumb' }))
    }

    /** One transient banner at the top of the page. */
    function Toast({ text, tone, onDone }) {
      const latest = useRef(onDone)
      useEffect(() => { latest.current = onDone }, [onDone])
      useEffect(() => {
        const timer = setTimeout(() => { latest.current() }, TOAST_HOLD_MS + TOAST_FADE_MS)
        return () => { clearTimeout(timer) }
      }, [])
      return createPortal(h('div', {
        className: `dcb-toast${tone === 'warning' ? ' is-warning' : ''}`,
        role: 'alert',
        style: { '--dcb-toast-hold': `${TOAST_HOLD_MS}ms` },
      },
      h('span', { className: 'dcb-toast-icon', 'aria-hidden': true }, tone === 'warning' ? WARNING_ICON : CHECK_ICON),
      h('span', { className: 'dcb-toast-text' }, text)), document.body)
    }

    /** Sidebar-foot entry point: the Back up button beside Settings. */
    function BackupFooterButton({ wide, t, actions }) {
      return h('button', {
        type: 'button',
        className: `dcb-foot${wide ? '' : ' is-rail'}`,
        'aria-label': t('button.aria'),
        title: wide ? undefined : t('button.backup'),
        'aria-haspopup': 'dialog',
        onClick: () => { actions.openDialog() },
      },
      h('span', { className: 'dcb-foot-icon', 'aria-hidden': true }, BACKUP_ICON),
      wide ? h('span', { className: 'dcb-foot-label' }, t('button.backup')) : null)
    }

    /** The backup dialog: where to save, which name, then the run. */
    function BackupDialog({ t, state, actions }) {
      const dialog = state.dialog
      const panel = useRef(null)
      const nameInput = useRef(null)
      const busy = dialog.busy
      useEffect(() => {
        if (!dialog.open) return undefined
        const onKeyDown = (event) => {
          if (event.key !== 'Escape' || busy) return
          event.preventDefault()
          actions.closeDialog()
        }
        document.addEventListener('keydown', onKeyDown, true)
        nameInput.current?.focus?.()
        return () => { document.removeEventListener('keydown', onKeyDown, true) }
      }, [dialog.open])
      if (!dialog.open) return null
      const defaultDir = state.status === null ? '' : state.status.effectiveDir

      const head = h('div', { className: 'dcb-dialog-head' },
        h('h2', { className: 'dcb-dialog-title', id: 'dcb-dialog-title' }, t('dialog.title')),
        h('button', {
          type: 'button',
          className: 'dcb-close',
          'aria-label': t('dialog.close'),
          title: t('dialog.close'),
          disabled: busy,
          onClick: () => { actions.closeDialog() },
        }, CLOSE_ICON))

      const location = h(Field, {
        label: t('dialog.location'),
        htmlFor: 'dcb-dialog-dir',
        hint: dialog.picked ? null : t('dialog.locationPlaceholder', { dir: defaultDir }),
      },
      h('div', { className: 'dcb-input-row' },
        h('input', {
          id: 'dcb-dialog-dir',
          className: 'dcb-input',
          type: 'text',
          spellCheck: false,
          placeholder: defaultDir,
          value: dialog.dir,
          disabled: busy,
          onChange: (event) => { actions.setDialogDir(event.target.value) },
        }),
        h(Button, {
          variant: 'outline',
          disabled: busy,
          onClick: () => { void actions.pickDialogDir() },
        }, t('dialog.pick'))))

      const name = h(Field, { label: t('dialog.fileName'), htmlFor: 'dcb-dialog-name' },
        h('input', {
          ref: nameInput,
          id: 'dcb-dialog-name',
          className: 'dcb-input',
          type: 'text',
          spellCheck: false,
          value: dialog.name,
          disabled: busy,
          onChange: (event) => { actions.setDialogName(event.target.value) },
        }))

      const body = h('div', { className: 'dcb-dialog-body' },
        location,
        name,
        h('p', { className: 'dcb-hint' }, t('dialog.hint')),
        dialog.error === null ? null : h('p', { className: 'dcb-error', role: 'alert' }, t('error.generic', { message: dialog.error })),
        dialog.result === null ? null : h('p', { className: 'dcb-result', role: 'status' }, t('dialog.done', { path: dialog.result.path })),
        busy ? h('p', { className: 'dcb-notice', role: 'status' }, t('dialog.running')) : null)

      const foot = h('div', { className: 'dcb-dialog-foot' },
        h(Button, {
          variant: 'ghost',
          disabled: busy,
          onClick: () => { actions.closeDialog() },
        }, t('dialog.cancel')),
        h(Button, {
          variant: 'primary',
          disabled: busy || dialog.name.trim() === '',
          onClick: () => { void actions.runBackup() },
        }, dialog.result === null ? t('dialog.start') : t('dialog.again')))

      return createPortal(h('div', { className: 'dcb-overlay' },
        h('div', { className: 'dcb-mask', 'aria-hidden': true, onClick: () => { if (!busy) actions.closeDialog() } }),
        h('div', {
          ref: panel,
          className: 'dcb-dialog',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': 'dcb-dialog-title',
          tabIndex: -1,
        }, head, body, foot)), document.body)
    }

    /** Toasts and the backup dialog, mounted once at the shell overlay. */
    function BackupOverlay({ t, useBackup, actions }) {
      const state = useBackup((snapshot) => snapshot)
      const toast = state.toasts[0]
      return h(React.Fragment, null,
        h(BackupDialog, { t, state, actions }),
        toast === undefined
          ? null
          : h(Toast, {
            key: toast.id,
            text: toast.text,
            tone: toast.tone,
            onDone: () => { actions.dismissToast(toast.id) },
          }))
    }

    /** Settings page: restore, then the automatic backup preference. */
    function BackupSettings({ t, useBackup, actions }) {
      const state = useBackup((snapshot) => snapshot)
      const status = state.status
      const settings = status === null ? state.settings : status.settings
      const [draft, setDraft] = useState(() => ({
        autoEnabled: settings.autoEnabled,
        intervalMinutes: String(settings.intervalMinutes),
        keep: String(settings.keep),
        dir: settings.dir,
      }))
      const [touched, setTouched] = useState(false)
      const [error, setError] = useState(null)
      const [saved, setSaved] = useState(false)
      const fileInput = useRef(null)

      // Adopt the Host's copy whenever the user has not started editing it.
      useEffect(() => {
        if (touched) return
        setDraft({
          autoEnabled: settings.autoEnabled,
          intervalMinutes: String(settings.intervalMinutes),
          keep: String(settings.keep),
          dir: settings.dir,
        })
      }, [settings.autoEnabled, settings.intervalMinutes, settings.keep, settings.dir, touched])

      const edit = (patch) => {
        setTouched(true)
        setSaved(false)
        setError(null)
        setDraft((current) => ({ ...current, ...patch }))
      }

      const save = () => {
        const interval = Number(draft.intervalMinutes)
        if (!Number.isInteger(interval) || interval < 1 || interval > 43200) {
          setError(t('number.invalid', { max: '43200' }))
          return
        }
        const keep = Number(draft.keep)
        if (!Number.isInteger(keep) || keep < 1 || keep > 1000) {
          setError(t('number.invalid', { max: '1000' }))
          return
        }
        setError(null)
        void actions.saveSettings({
          autoEnabled: draft.autoEnabled,
          intervalMinutes: interval,
          keep,
          dir: draft.dir.trim(),
        }).then((result) => {
          if (result.ok) {
            setTouched(false)
            setSaved(true)
          } else {
            setError(result.error)
          }
        })
      }

      const last = status === null ? null : status.status.lastAuto
      const lastText = last === null || last === undefined
        ? t('auto.never')
        : `${new Date(last.at).toLocaleString()} · ${last.path.split(/[\\/]/).pop()}${last.removed > 0 ? ` · ${t('auto.removed', { count: last.removed })}` : ''}`
      const restore = state.restore
      const defaultDir = status === null ? '' : status.defaultDir

      const restoreSection = h('section', { className: 'dcb-section', 'aria-label': t('restore.title') },
        h('h3', { className: 'dcb-section-title' }, t('restore.title')),
        h('p', { className: 'dcb-section-desc' }, t('restore.description')),
        h('div', { className: 'dcb-input-row' },
          h('input', {
            ref: fileInput,
            type: 'file',
            accept: '.zip,application/zip,application/x-zip-compressed',
            hidden: true,
            onChange: (event) => { actions.chooseRestoreFile(event.target.files?.[0] ?? null) },
          }),
          h(Button, {
            variant: 'outline',
            disabled: restore.busy,
            onClick: () => { fileInput.current?.click?.() },
          }, t('restore.choose')),
          h('span', { className: 'dcb-file-name' }, restore.fileName ?? '')),
        restore.fileName === null ? null : h('p', { className: 'dcb-hint' }, t('restore.confirmHint')),
        restore.busy ? h('p', { className: 'dcb-notice', role: 'status' }, t('restore.running')) : null,
        restore.busy
          ? h('div', { className: 'dcb-progress' },
            h('span', { style: { width: `${Math.round(restore.progress * 100)}%` } }))
          : null,
        restore.fileName === null ? null : h('div', { className: 'dcb-input-row' },
          h(Button, {
            variant: 'primary',
            disabled: restore.busy,
            onClick: () => { void actions.startRestore() },
          }, t('restore.start'))),
        restore.error === null ? null : h('p', { className: 'dcb-error', role: 'alert' }, t('error.generic', { message: restore.error })),
        restore.result === null ? null : h('p', { className: 'dcb-result', role: 'status' },
          t('restore.done', { count: restore.result.restored }),
          restore.result.failed.length > 0 ? ` ${t('restore.failedCount', { count: restore.result.failed.length })}` : '',
          h('br'),
          t('restore.preRestore', { path: restore.result.preRestorePath })),
        restore.result === null ? null : h('p', { className: 'dcb-hint' }, t('restore.restart')),
        restore.result === null ? null : h('div', { className: 'dcb-input-row' },
          h(Button, { variant: 'outline', onClick: () => { window.location.reload() } }, t('restore.reload'))))

      const rows = h('div', { className: 'dcb-rows' },
        h('div', { className: 'dcb-row' },
          h('div', { className: 'dcb-row-copy' },
            h('span', { className: 'dcb-row-title' }, t('auto.enable')),
            h('span', { className: 'dcb-row-hint' }, t('auto.enableHint'))),
          h('div', { className: 'dcb-row-control' },
            h(Switch, {
              checked: draft.autoEnabled,
              label: t('auto.enable'),
              disabled: state.saving,
              onChange: (next) => { edit({ autoEnabled: next }) },
            }))),
        h('div', { className: 'dcb-row' },
          h('label', { className: 'dcb-row-title', htmlFor: 'dcb-auto-interval' }, t('auto.interval')),
          h('div', { className: 'dcb-row-control' },
            h('input', {
              id: 'dcb-auto-interval',
              className: 'dcb-input dcb-number',
              type: 'number',
              min: 1,
              max: 43200,
              step: 1,
              value: draft.intervalMinutes,
              disabled: state.saving,
              onChange: (event) => { edit({ intervalMinutes: event.target.value }) },
            }))),
        h('div', { className: 'dcb-row' },
          h('label', { className: 'dcb-row-title', htmlFor: 'dcb-auto-keep' }, t('auto.keep')),
          h('div', { className: 'dcb-row-control' },
            h('input', {
              id: 'dcb-auto-keep',
              className: 'dcb-input dcb-number',
              type: 'number',
              min: 1,
              max: 1000,
              step: 1,
              value: draft.keep,
              disabled: state.saving,
              onChange: (event) => { edit({ keep: event.target.value }) },
            }))),
        h('div', { className: 'dcb-row' },
          h('div', { className: 'dcb-row-copy' },
            h('label', { className: 'dcb-row-title', htmlFor: 'dcb-auto-dir' }, t('auto.dir')),
            h('span', { className: 'dcb-row-hint' }, t('auto.dirHint', { dir: defaultDir }))),
          h('div', { className: 'dcb-row-control' },
            h('input', {
              id: 'dcb-auto-dir',
              className: 'dcb-input',
              type: 'text',
              spellCheck: false,
              placeholder: defaultDir,
              value: draft.dir,
              disabled: state.saving,
              onChange: (event) => { edit({ dir: event.target.value }) },
            }),
            h(Button, {
              variant: 'outline',
              disabled: state.saving,
              onClick: () => {
                void actions.pickSettingsDir().then((dir) => { if (dir !== null) edit({ dir }) })
              },
            }, t('auto.pick')))))

      const autoSection = h('section', { className: 'dcb-section', 'aria-label': t('auto.title') },
        h('h3', { className: 'dcb-section-title' }, t('auto.title')),
        rows,
        error === null ? null : h('p', { className: 'dcb-error', role: 'alert' }, error),
        h('div', { className: 'dcb-input-row' },
          h(Button, { variant: 'primary', disabled: state.saving || !touched, onClick: save },
            state.saving ? t('auto.saving') : t('auto.save')),
          saved ? h('span', { className: 'dcb-saved', role: 'status' }, t('auto.saved')) : null),
        h('div', { className: 'dcb-row' },
          h('span', { className: 'dcb-row-title' }, t('auto.last')),
          h('span', { className: 'dcb-row-hint' }, lastText)))

      return h('div', { className: 'dcb-page' }, restoreSection, autoSection)
    }

    function apply(ctx) {
      ctx.effect(() => {
        if (typeof document === 'undefined') return undefined
        const tag = document.createElement('style')
        tag.dataset.plugin = '@local/dsh-data-backup'
        tag.dataset.pluginCss = '@local/dsh-data-backup/client.css'
        tag.textContent = CSS
        document.head.appendChild(tag)
        return () => tag.remove()
      }, 'dsh-data-backup: styles')
      ctx.effect(() => ctx.locale.register(NS, DICTS), 'dsh-data-backup: dictionaries')

      const t = ctx.locale.bind(NS)
      const store = createStore({
        status: null,
        settings: { autoEnabled: false, intervalMinutes: 60, keep: 10, dir: '' },
        dialog: { open: false, dir: '', name: '', picked: false, busy: false, error: null, result: null },
        restore: { fileName: null, file: null, busy: false, progress: 0, error: null, result: null },
        saving: false,
        toasts: [],
      })
      /** Monotonic toast identity, so the same copy still restarts its fade. */
      let toastSeq = 0

      const pushToast = (text, tone) => {
        toastSeq += 1
        const id = toastSeq
        store.set((state) => ({ ...state, toasts: [...state.toasts, { id, text, tone }] }))
      }

      const loadState = async () => {
        try {
          const answer = await request('state')
          if (answer.ok === true) {
            store.set({ status: answer, settings: answer.settings })
            return answer
          }
          return null
        } catch {
          return null
        }
      }

      const pickDirectory = async () => {
        const workspace = ctx.get('uiWorkspace')
        if (workspace === undefined || typeof workspace.pickDirectory !== 'function') {
          pushToast(t('picker.unavailable'), 'warning')
          return null
        }
        try {
          const dir = await workspace.pickDirectory()
          return typeof dir === 'string' && dir !== '' ? dir : null
        } catch {
          return null
        }
      }

      const actions = {
        dismissToast(id) {
          store.set((state) => ({ ...state, toasts: state.toasts.filter((toast) => toast.id !== id) }))
        },
        async openDialog() {
          store.set((state) => ({
            ...state,
            dialog: { ...state.dialog, open: true, busy: false, error: null, result: null, picked: false, name: '' },
          }))
          const answer = await loadState()
          if (answer === null) return
          store.set((state) => ({
            ...state,
            dialog: { ...state.dialog, name: state.dialog.name === '' ? answer.defaultFileName : state.dialog.name },
          }))
        },
        closeDialog() {
          store.set((state) => ({ ...state, dialog: { ...state.dialog, open: false, busy: false, error: null, picked: false } }))
        },
        setDialogDir(value) {
          store.set((state) => ({ ...state, dialog: { ...state.dialog, dir: value, picked: true } }))
        },
        setDialogName(value) {
          store.set((state) => ({ ...state, dialog: { ...state.dialog, name: value } }))
        },
        async pickDialogDir() {
          const dir = await pickDirectory()
          if (dir === null) return
          store.set((state) => ({ ...state, dialog: { ...state.dialog, dir, picked: true } }))
        },
        async pickSettingsDir() {
          return pickDirectory()
        },
        async runBackup() {
          const { dialog } = store.getSnapshot()
          const dir = dialog.dir.trim()
          const name = dialog.name.trim()
          store.set((state) => ({ ...state, dialog: { ...state.dialog, busy: true, error: null, result: null } }))
          try {
            const answer = await request('run', { dir, name })
            if (answer.ok !== true) throw new Error(answerError(answer, 'the backup failed'))
            store.set((state) => ({
              ...state,
              dialog: { ...state.dialog, busy: false, result: answer },
              toasts: [...state.toasts, { id: (toastSeq += 1), text: t('toast.backupDone'), tone: 'success' }],
            }))
            void loadState()
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            store.set((state) => ({ ...state, dialog: { ...state.dialog, busy: false, error: message } }))
          }
        },
        chooseRestoreFile(file) {
          store.set((state) => ({
            ...state,
            restore: {
              ...state.restore,
              file: file ?? null,
              fileName: file === null || file === undefined ? null : file.name,
              error: null,
              result: null,
              progress: 0,
            },
          }))
        },
        async startRestore() {
          const { restore } = store.getSnapshot()
          if (restore.file === null) return
          store.set((state) => ({ ...state, restore: { ...state.restore, busy: true, error: null, result: null, progress: 0 } }))
          try {
            const answer = await uploadArchive(restore.file, (fraction) => {
              store.set((state) => ({ ...state, restore: { ...state.restore, progress: fraction } }))
            })
            if (answer === null || typeof answer !== 'object' || answer.ok !== true) {
              throw new Error(answerError(answer, 'the restore failed'))
            }
            store.set((state) => ({
              ...state,
              restore: { ...state.restore, busy: false, progress: 1, result: answer },
              toasts: [...state.toasts, { id: (toastSeq += 1), text: t('toast.restoreDone'), tone: 'success' }],
            }))
            void loadState()
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            store.set((state) => ({ ...state, restore: { ...state.restore, busy: false, error: message } }))
          }
        },
        async saveSettings(patch) {
          store.set({ saving: true })
          try {
            const answer = await request('config', patch)
            if (answer.ok !== true) {
              store.set({ saving: false })
              return { ok: false, error: answerError(answer, 'the settings were rejected') }
            }
            store.set({ saving: false, status: answer, settings: answer.settings })
            return { ok: true }
          } catch (error) {
            store.set({ saving: false })
            return { ok: false, error: error instanceof Error ? error.message : String(error) }
          }
        },
      }

      const face = () => ({ hooks: { backup: store }, actions })

      ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
        name: 'sidebar.footer.action',
        id: 'dsh-data-backup',
        order: 20,
        locale: NS,
        inject: face,
      }, BackupFooterButton))

      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'dsh-data-backup',
        order: 60,
        label: () => t('nav'),
        locale: NS,
        inject: face,
      }, BackupSettings))

      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'dsh-data-backup',
        locale: NS,
        inject: face,
      }, BackupOverlay))

      void loadState()

      // One NDJSON stream carries automatic-backup results to this page.
      ctx.effect(() => {
        const controller = new AbortController()
        let retry
        let closed = false
        async function connect() {
          try {
            const response = await fetch(new URL(`${API}events`, document.baseURI), {
              signal: controller.signal,
              credentials: 'same-origin',
              cache: 'no-store',
              headers: { accept: 'application/x-ndjson' },
            })
            if (!response.ok || response.body === null) throw new Error(`HTTP ${response.status}`)
            const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
            let buffer = ''
            for (;;) {
              const { done, value } = await reader.read()
              if (done) break
              buffer += value
              for (let index = buffer.indexOf('\n'); index >= 0; index = buffer.indexOf('\n')) {
                const line = buffer.slice(0, index).trim()
                buffer = buffer.slice(index + 1)
                if (line === '') continue
                let frame
                try {
                  frame = JSON.parse(line)
                } catch {
                  continue
                }
                if (frame.type === 'auto-backup') {
                  if (frame.ok === true) pushToast(t('toast.autoBackup'), 'success')
                  else pushToast(t('toast.autoBackupFailed', { message: String(frame.error ?? '') }), 'warning')
                  void loadState()
                } else if (frame.type === 'state') {
                  void loadState()
                }
              }
            }
          } catch {
            // A lost stream is retried below; the next request reports the Host state.
          }
          if (closed) return
          retry = setTimeout(() => { void connect() }, 5000)
        }
        void connect()
        return () => {
          closed = true
          controller.abort()
          if (retry !== undefined) clearTimeout(retry)
        }
      }, 'dsh-data-backup: events')
    }

    return { inject: ['slots', 'locale'], apply }
  },
})