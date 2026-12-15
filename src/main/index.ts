import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  powerMonitor,
  screen,
  session,
  shell,
  Tray
} from 'electron'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { autoUpdater } from 'electron-updater'
import { getSettings, setSettings, updateReaction } from './store'
import { IPC } from '../shared/ipc'
import type {
  DisplayInfo,
  HotkeyStatus,
  HotkeyStatuses,
  Reaction,
  Settings,
  TriggerPayload
} from '../shared/types'
import {
  DEFAULT_APPLAUSE_PHRASES,
  REDUCED_MOTION_MAX_HOLD_MS
} from '../shared/types'

// electron-vite globals: __dirname -> out/main; ELECTRON_RENDERER_URL set in dev.
const isDev = !!process.env['ELECTRON_RENDERER_URL']
const RENDERER_DEV_URL = process.env['ELECTRON_RENDERER_URL']
// True when running from the Microsoft Store (MSIX/AppX) package. The Store
// handles signing, updates and launch-at-login for that build.
const isStoreBuild = process.windowsStore === true

let settingsWindow: BrowserWindow | null = null
let overlayWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let overlayHideTimer: NodeJS.Timeout | null = null

function resourcePath(name: string): string {
  const devPath = join(__dirname, '../../resources', name)
  if (existsSync(devPath)) return devPath
  return join(process.resourcesPath, 'resources', name)
}

function rendererPath(name: 'settings' | 'overlay'): string {
  return join(__dirname, `../renderer/${name}.html`)
}

function preloadPath(name: 'settings' | 'overlay'): string {
  return join(__dirname, `../preload/${name}.js`)
}

function createSettingsWindow(): void {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    if (!settingsWindow.isVisible()) settingsWindow.show()
    settingsWindow.focus()
    return
  }
  settingsWindow = new BrowserWindow({
    width: 880,
    height: 600,
    minWidth: 720,
    minHeight: 480,
    title: 'Fanfare',
    icon: resourcePath('app-icon.png'),
    backgroundColor: '#0e0b1a',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath('settings'),
      sandbox: true,
      contextIsolation: true
    }
  })

  settingsWindow.on('ready-to-show', () => settingsWindow?.show())
  settingsWindow.on('close', (e) => {
    // Hide-to-tray; the tray's Quit item is the only way to fully exit.
    if (!isQuitting && settingsWindow) {
      e.preventDefault()
      settingsWindow.hide()
    }
  })
  settingsWindow.on('closed', () => {
    settingsWindow = null
  })
  settingsWindow.webContents.setWindowOpenHandler(({ url }) => {
    safeOpenExternal(url)
    return { action: 'deny' }
  })
  lockDownNavigation(settingsWindow)

  if (isDev && RENDERER_DEV_URL) {
    settingsWindow.loadURL(`${RENDERER_DEV_URL}/settings.html`)
  } else {
    settingsWindow.loadFile(rendererPath('settings'))
  }
}

function createOverlayWindow(): void {
  if (overlayWindow && !overlayWindow.isDestroyed()) return
  const primary = screen.getPrimaryDisplay()
  const { x, y, width, height } = primary.bounds

  overlayWindow = new BrowserWindow({
    x,
    y,
    width,
    height,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    show: false,
    alwaysOnTop: true,
    // 'screen-saver' level sits above most app windows including fullscreen on macOS.
    // 'panel' window type on macOS keeps it from stealing focus or app activation.
    type: process.platform === 'darwin' ? 'panel' : undefined,
    webPreferences: {
      preload: preloadPath('overlay'),
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false
    }
  })

  overlayWindow.setAlwaysOnTop(true, 'screen-saver')
  overlayWindow.setIgnoreMouseEvents(true, { forward: true })
  overlayWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  lockDownNavigation(overlayWindow)
  if (process.platform === 'darwin') {
    overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  }

  if (isDev && RENDERER_DEV_URL) {
    overlayWindow.loadURL(`${RENDERER_DEV_URL}/overlay.html`)
  } else {
    overlayWindow.loadFile(rendererPath('overlay'))
  }

  overlayWindow.on('closed', () => {
    overlayWindow = null
  })
}

function positionOverlayForTrigger(): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return
  const settings = getSettings()
  let display: Electron.Display
  if (settings.displayId === 'primary') {
    display = screen.getPrimaryDisplay()
  } else if (typeof settings.displayId === 'number') {
    const found = screen.getAllDisplays().find((d) => d.id === settings.displayId)
    display = found ?? screen.getPrimaryDisplay()
  } else {
    const cursor = screen.getCursorScreenPoint()
    display = screen.getDisplayNearestPoint(cursor)
  }
  const { x, y, width, height } = display.bounds
  overlayWindow.setBounds({ x, y, width, height })
}

function listDisplays(): DisplayInfo[] {
  const primaryId = screen.getPrimaryDisplay().id
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id,
    label: d.label && d.label.trim().length > 0 ? d.label : `Display ${i + 1}`,
    primary: d.id === primaryId,
    bounds: d.bounds
  }))
}

function resolvePickedReaction(reaction: Reaction): Reaction | null {
  if (reaction.animationKey !== 'random') return reaction
  const pool = getSettings().reactions.filter(
    (r) => r.enabled && r.animationKey !== 'random'
  )
  if (pool.length === 0) return null
  return pool[Math.floor(Math.random() * pool.length)]
}

function triggerReaction(reaction: Reaction): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) createOverlayWindow()
  if (!overlayWindow) return

  const picked = resolvePickedReaction(reaction)
  if (!picked) return

  positionOverlayForTrigger()
  if (!overlayWindow.isVisible()) overlayWindow.showInactive()

  const settings = getSettings()
  const payload: TriggerPayload = {
    reactionId: reaction.id,
    reactionName: picked.name,
    reactionEmoji: picked.emoji,
    animationKey: picked.animationKey,
    durationMs: reaction.durationMs,
    position: reaction.position,
    reducedMotion: settings.reducedMotion,
    phrases:
      picked.animationKey === 'applause'
        ? picked.phrases && picked.phrases.length > 0
          ? picked.phrases
          : DEFAULT_APPLAUSE_PHRASES
        : undefined
  }
  if (overlayHideTimer) clearTimeout(overlayHideTimer)
  overlayWindow.webContents.send(IPC.OverlayTrigger, payload)
  const holdMs = settings.reducedMotion
    ? Math.min(reaction.durationMs, REDUCED_MOTION_MAX_HOLD_MS)
    : reaction.durationMs
  overlayHideTimer = setTimeout(() => {
    if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.hide()
    overlayHideTimer = null
  }, holdMs + 150)
}

// ---------- hotkey registration ----------

let registeredAccelerators: string[] = []
let masterMuteAccelerator: string | null = null
let hotkeyStatuses: HotkeyStatuses = {
  master: {
    accelerator: '',
    code: 'unset',
    message: 'No master shortcut is set.'
  },
  reactions: {}
}

function normalizeAccelerator(accelerator: string): string {
  return accelerator
    .split('+')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
    .join('+')
}

function makeHotkeyStatus(
  accelerator: string,
  code: HotkeyStatus['code'],
  message: string
): HotkeyStatus {
  return { accelerator, code, message }
}

function publishHotkeyStatuses(): void {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send(IPC.HotkeysStatusChanged, hotkeyStatuses)
  }
}

// Keep master mute registration isolated from reaction registration.
// Re-registering an accelerator from inside its own callback is unreliable
// on Windows (the second register() silently fails), so we only touch the
// master mute binding when the master mute *hotkey itself* changes — never
// just because the pause state flipped.
function applyMasterMuteRegistration(settings: Settings): void {
  const desired = settings.masterMuteHotkey || null
  if (!desired) {
    hotkeyStatuses.master = makeHotkeyStatus('', 'unset', 'No master shortcut is set.')
  } else if (masterMuteAccelerator === desired) {
    hotkeyStatuses.master = makeHotkeyStatus(
      desired,
      'active',
      'The master shortcut is ready.'
    )
    return
  }

  if (masterMuteAccelerator) {
    globalShortcut.unregister(masterMuteAccelerator)
    masterMuteAccelerator = null
  }
  if (!desired) return
  try {
    const ok = globalShortcut.register(desired, () => toggleMasterMute())
    if (ok) {
      masterMuteAccelerator = desired
      hotkeyStatuses.master = makeHotkeyStatus(
        desired,
        'active',
        'The master shortcut is ready.'
      )
    } else {
      hotkeyStatuses.master = makeHotkeyStatus(
        desired,
        'unavailable',
        'Windows or another app has already reserved this shortcut.'
      )
      console.warn('[fanfare] failed to register master mute hotkey', desired)
    }
  } catch (err) {
    hotkeyStatuses.master = makeHotkeyStatus(
      desired,
      'unavailable',
      'This shortcut is not valid on this system.'
    )
    console.warn('[fanfare] invalid master mute accelerator', desired, err)
  }
}

function applyReactionHotkeys(settings: Settings): void {
  for (const acc of registeredAccelerators) globalShortcut.unregister(acc)
  registeredAccelerators = []
  hotkeyStatuses.reactions = {}

  const enabled = settings.reactions.filter(
    (reaction) => reaction.enabled && reaction.hotkey
  )
  const acceleratorCounts = new Map<string, number>()
  for (const reaction of enabled) {
    const key = normalizeAccelerator(reaction.hotkey)
    acceleratorCounts.set(key, (acceleratorCounts.get(key) ?? 0) + 1)
  }
  const masterKey = normalizeAccelerator(settings.masterMuteHotkey)

  for (const reaction of settings.reactions) {
    if (!reaction.enabled) {
      hotkeyStatuses.reactions[reaction.id] = makeHotkeyStatus(
        reaction.hotkey,
        'disabled',
        'Turn this reaction on to register its shortcut.'
      )
      continue
    }
    if (!reaction.hotkey) {
      hotkeyStatuses.reactions[reaction.id] = makeHotkeyStatus(
        '',
        'unset',
        'Choose a shortcut to trigger this reaction globally.'
      )
      continue
    }
    if (settings.hotkeysPaused) {
      hotkeyStatuses.reactions[reaction.id] = makeHotkeyStatus(
        reaction.hotkey,
        'paused',
        'Hotkeys are paused. The master shortcut can resume them.'
      )
      continue
    }

    const normalized = normalizeAccelerator(reaction.hotkey)
    if (masterKey && normalized === masterKey) {
      hotkeyStatuses.reactions[reaction.id] = makeHotkeyStatus(
        reaction.hotkey,
        'conflict',
        'This shortcut is already used by the master shortcut.'
      )
      console.warn(
        '[fanfare] skipping reaction hotkey that collides with master mute:',
        reaction.hotkey
      )
      continue
    }
    if ((acceleratorCounts.get(normalized) ?? 0) > 1) {
      hotkeyStatuses.reactions[reaction.id] = makeHotkeyStatus(
        reaction.hotkey,
        'conflict',
        'Another enabled reaction uses this shortcut.'
      )
      continue
    }
    try {
      const ok = globalShortcut.register(reaction.hotkey, () => triggerReaction(reaction))
      if (ok) {
        registeredAccelerators.push(reaction.hotkey)
        hotkeyStatuses.reactions[reaction.id] = makeHotkeyStatus(
          reaction.hotkey,
          'active',
          'This shortcut is ready.'
        )
      } else {
        hotkeyStatuses.reactions[reaction.id] = makeHotkeyStatus(
          reaction.hotkey,
          'unavailable',
          'Windows or another app has already reserved this shortcut.'
        )
        console.warn('[fanfare] failed to register', reaction.hotkey)
      }
    } catch (err) {
      hotkeyStatuses.reactions[reaction.id] = makeHotkeyStatus(
        reaction.hotkey,
        'unavailable',
        'This shortcut is not valid on this system.'
      )
      console.warn('[fanfare] invalid accelerator', reaction.hotkey, err)
    }
  }
}

function registerHotkeys(settings: Settings): void {
  applyMasterMuteRegistration(settings)
  applyReactionHotkeys(settings)
  publishHotkeyStatuses()
}

// Windows silently drops globalShortcut (RegisterHotKey) bindings across system
// sleep/resume and screen lock/unlock. When that happens the app keeps running
// but no hotkey fires, and the only recovery was to Quit + relaunch. Force a
// clean re-register on those OS events so the hotkeys re-arm themselves. We
// clear the cached accelerator state first because the OS may have dropped the
// bindings without telling us, and applyMasterMuteRegistration short-circuits
// when it believes the binding is already in place.
function reRegisterAllHotkeys(): void {
  for (const acc of registeredAccelerators) globalShortcut.unregister(acc)
  registeredAccelerators = []
  if (masterMuteAccelerator) {
    globalShortcut.unregister(masterMuteAccelerator)
    masterMuteAccelerator = null
  }
  registerHotkeys(getSettings())
}

function toggleMasterMute(): void {
  const current = getSettings()
  const next: Settings = { ...current, hotkeysPaused: !current.hotkeysPaused }
  const saved = setSettings(next)
  // Only reaction hotkeys need re-applying here — the master mute binding
  // is the very callback we're inside, so leave it alone.
  applyReactionHotkeys(saved)
  publishHotkeyStatuses()
  refreshTrayMenu()
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send(IPC.SettingsChanged, saved)
  }
}

// ---------- IPC ----------

function isTrustedRendererUrl(rawUrl: string): boolean {
  if (RENDERER_DEV_URL) {
    try {
      const candidate = new URL(rawUrl)
      const devServer = new URL(RENDERER_DEV_URL)
      return (
        candidate.origin === devServer.origin &&
        (candidate.pathname === '/settings.html' || candidate.pathname === '/overlay.html')
      )
    } catch {
      return false
    }
  }

  return (
    rawUrl === pathToFileURL(rendererPath('settings')).href ||
    rawUrl === pathToFileURL(rendererPath('overlay')).href
  )
}

// Reject IPC from any frame other than our two bundled renderer documents.
function isTrustedSender(evt: Electron.IpcMainInvokeEvent): boolean {
  return isTrustedRendererUrl(evt.senderFrame?.url ?? '')
}

function registerIpc(): void {
  ipcMain.handle(IPC.SettingsGet, (evt) => {
    if (!isTrustedSender(evt)) throw new Error('untrusted sender')
    return getSettings()
  })

  ipcMain.handle(IPC.SettingsUpdate, (evt, next: Settings) => {
    if (!isTrustedSender(evt)) throw new Error('untrusted sender')
    const saved = setSettings(next)
    registerHotkeys(saved)
    applyLoginItem(saved)
    refreshTrayMenu()
    return saved
  })

  ipcMain.handle(IPC.ReactionUpdate, (evt, id: string, patch: Partial<Reaction>) => {
    if (!isTrustedSender(evt)) throw new Error('untrusted sender')
    const saved = updateReaction(id, patch)
    registerHotkeys(saved)
    refreshTrayMenu()
    return saved
  })

  ipcMain.handle(IPC.ReactionTest, (evt, id: string) => {
    if (!isTrustedSender(evt)) throw new Error('untrusted sender')
    const settings = getSettings()
    const reaction = settings.reactions.find((r) => r.id === id)
    if (reaction) triggerReaction(reaction)
    return true
  })

  // Recording mode in the settings UI needs keydowns to reach the renderer;
  // a registered globalShortcut would swallow them and fire its reaction instead.
  ipcMain.handle(IPC.HotkeysPause, (evt) => {
    if (!isTrustedSender(evt)) throw new Error('untrusted sender')
    for (const acc of registeredAccelerators) globalShortcut.unregister(acc)
  })
  ipcMain.handle(IPC.HotkeysResume, (evt) => {
    if (!isTrustedSender(evt)) throw new Error('untrusted sender')
    registerHotkeys(getSettings())
  })

  ipcMain.handle(IPC.HotkeysStatusGet, (evt) => {
    if (!isTrustedSender(evt)) throw new Error('untrusted sender')
    return hotkeyStatuses
  })

  ipcMain.handle(IPC.DisplaysList, (evt) => {
    if (!isTrustedSender(evt)) throw new Error('untrusted sender')
    return listDisplays()
  })

  ipcMain.handle(IPC.AppGetVersion, (evt) => {
    if (!isTrustedSender(evt)) throw new Error('untrusted sender')
    return app.getVersion()
  })

  ipcMain.handle(IPC.AppIsStoreBuild, (evt) => {
    if (!isTrustedSender(evt)) throw new Error('untrusted sender')
    return isStoreBuild
  })

  ipcMain.handle(IPC.AppOpenStartupSettings, async (evt) => {
    if (!isTrustedSender(evt)) throw new Error('untrusted sender')
    if (process.platform === 'win32') await shell.openExternal('ms-settings:startupapps')
  })
}

// The Store build declares a StartupTask in its manifest instead (toggled by the
// user in Windows Settings > Apps > Startup); Run-key entries written from inside
// an MSIX package are virtualized and never fire.
function applyLoginItem(settings: Settings): void {
  if (process.platform === 'linux' || isStoreBuild) return
  app.setLoginItemSettings({ openAtLogin: settings.launchOnStartup })
}

// ---------- auto-update ----------

// In production, check GitHub Releases (same repo as `build.publish`) for a newer
// version and download it in the background. On Windows the update is applied the
// next time the app launches. electron-updater reads the latest.yml that
// electron-builder publishes with every release, so no extra infrastructure is
// needed. Disabled in dev (there is no published feed to check against).
//
// Note: macOS only applies updates to a signed + notarized build. Until the Mac
// build is signed, the check runs but silently no-ops there. The Microsoft Store
// build is updated by the Store itself.
function setupAutoUpdates(): void {
  if (isDev || isStoreBuild) return
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('error', (err) => {
    console.warn('[fanfare] auto-update error:', err?.message ?? err)
  })
  autoUpdater.checkForUpdatesAndNotify().catch((err) => {
    console.warn('[fanfare] update check failed:', err?.message ?? err)
  })
}

// ---------- tray ----------

function trayImage(): Electron.NativeImage {
  if (process.platform === 'darwin') {
    // On macOS, prefer the template image so it adapts to light/dark menu bar.
    const img = nativeImage.createFromPath(resourcePath('tray-iconTemplate.png'))
    img.setTemplateImage(true)
    return img
  }
  return nativeImage.createFromPath(resourcePath('tray-icon.png'))
}

function buildTrayMenu(): Electron.Menu {
  const settings = getSettings()
  const enabledReactions = settings.reactions.filter((r) => r.enabled)

  const reactionItems: Electron.MenuItemConstructorOptions[] = enabledReactions.map((r) => ({
    label: `${r.emoji ?? ''}  ${r.name}`,
    click: () => triggerReaction(r),
    accelerator: r.hotkey || undefined
  }))

  return Menu.buildFromTemplate([
    { label: 'Open Fanfare', click: () => createSettingsWindow() },
    { type: 'separator' },
    ...(reactionItems.length
      ? [{ label: 'Trigger reaction', submenu: reactionItems }]
      : [{ label: 'No reactions enabled', enabled: false }]),
    { type: 'separator' },
    {
      label: settings.hotkeysPaused ? 'Resume hotkeys' : 'Pause hotkeys',
      accelerator: settings.masterMuteHotkey || undefined,
      click: () => toggleMasterMute()
    },
    { type: 'separator' },
    {
      label: 'Quit Fanfare',
      click: () => {
        isQuitting = true
        app.quit()
      }
    }
  ])
}

function createTray(): void {
  if (tray) return
  try {
    tray = new Tray(trayImage())
  } catch (err) {
    console.warn('[fanfare] failed to create tray icon:', err)
    return
  }
  tray.setToolTip('Fanfare \u2014 Hotkey-triggered joy')
  tray.setContextMenu(buildTrayMenu())
  tray.on('click', () => createSettingsWindow())
  tray.on('double-click', () => createSettingsWindow())
}

function refreshTrayMenu(): void {
  if (tray) tray.setContextMenu(buildTrayMenu())
}

// ---------- lifecycle ----------

// Block in-page navigation away from our bundled HTML — defense against
// preload exploits that try to swap the page to an attacker-controlled origin.
function lockDownNavigation(win: BrowserWindow): void {
  win.webContents.on('will-navigate', (e, url) => {
    if (!isTrustedRendererUrl(url)) {
      e.preventDefault()
      safeOpenExternal(url)
    }
  })
}

// Only http/https are forwarded to the OS; other schemes (file:, javascript:,
// custom protocol handlers) are silently dropped.
function safeOpenExternal(url: string): void {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      shell.openExternal(url)
    }
  } catch {
    /* swallow malformed URLs */
  }
}

// We never need camera, mic, geolocation, notifications, etc. — deny everything.
function lockDownPermissions(): void {
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
}

app.whenReady().then(() => {
  // Single instance guard so hotkeys don't double-fire.
  const gotLock = app.requestSingleInstanceLock()
  if (!gotLock) {
    app.quit()
    return
  }
  app.on('second-instance', () => {
    createSettingsWindow()
  })

  // MSIX packages get their AppUserModelID from the package identity.
  if (process.platform === 'win32' && !isStoreBuild) {
    app.setAppUserModelId('com.fanfare.app')
  }

  const settings = getSettings()
  applyLoginItem(settings)
  lockDownPermissions()
  registerIpc()
  createOverlayWindow()
  createTray()
  if (!settings.hasSeenWelcome || !tray) {
    createSettingsWindow()
  }
  registerHotkeys(settings)
  setupAutoUpdates()

  // Re-arm global hotkeys after the OS may have silently dropped them (the app
  // keeps running through sleep/lock, but Windows discards the registrations).
  powerMonitor.on('resume', reRegisterAllHotkeys)
  powerMonitor.on('unlock-screen', reRegisterAllHotkeys)

  app.on('activate', () => {
    createSettingsWindow()
  })
})

app.on('before-quit', () => {
  isQuitting = true
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  if (overlayHideTimer) {
    clearTimeout(overlayHideTimer)
    overlayHideTimer = null
  }
  if (tray) {
    tray.destroy()
    tray = null
  }
})

// Keep the process alive for hotkeys even when all windows are hidden/closed.
app.on('window-all-closed', () => {
  /* no-op */
})
