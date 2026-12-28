// Demo Studio as a Mac app: the editor in a window, the recorder in the menu bar, and Claude applying comments if you ask
// for it. How it's put together and built is in docs/app.md.
import { app, BrowserWindow, desktopCapturer, dialog, globalShortcut, Menu, nativeImage, screen, shell, systemPreferences, Tray } from 'electron'
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { findOn, prepareHome, recordArgs, screenList, toolPath } from './home.mjs'

const MAC = process.platform === 'darwin'
const STUDIO = app.isPackaged ? path.join(process.resourcesPath, 'studio') : path.join(import.meta.dirname, 'build/studio')
const BIN = path.join(STUDIO, 'bin')
const HOME = process.env.DEMO_STUDIO_HOME || path.join(os.homedir(), 'Movies', 'Demo Studio')
const PORT = process.env.DEMO_STUDIO_PORT || '47615'
const STOP_KEYS = 'Control+Command+R'

if (process.env.DEMO_STUDIO_DATA) app.setPath('userData', process.env.DEMO_STUDIO_DATA) // for tests
if (!app.requestSingleInstanceLock()) app.exit(0)

let win = null
let tray = null
let url = ''
let server = null
let claude = null
let recorder = null // while recording
let quitting = false
let env = process.env

// ---- What's switched on in the menus, kept between launches ------------------------------------
const SETTINGS = path.join(app.getPath('userData'), 'settings.json')
const settings = { mic: false, sound: false, camera: false, claude: false }
try {
  Object.assign(settings, JSON.parse(fs.readFileSync(SETTINGS, 'utf8')))
} catch {
  /* the first launch */
}
const set = (key, value) => {
  settings[key] = value
  fs.mkdirSync(path.dirname(SETTINGS), { recursive: true })
  fs.writeFileSync(SETTINGS, JSON.stringify(settings))
  buildMenu()
}

const say = (message, detail, buttons = ['OK']) => {
  const o = { type: 'info', message, detail, buttons, defaultId: 0, cancelId: buttons.length - 1 }
  return (win?.isVisible() ? dialog.showMessageBox(win, o) : dialog.showMessageBox(o)).then((r) => r.response)
}

// Terminal's PATH, which has the places people install commands to.
const shellPath = () =>
  new Promise((resolve) => {
    if (!MAC) return resolve(process.env.PATH ?? '')
    execFile(process.env.SHELL || '/bin/zsh', ['-ilc', 'printf "\\n__PATH__%s" "$PATH"'], { timeout: 5000 }, (_e, out) => resolve(String(out ?? '').split('__PATH__')[1]?.trim() || process.env.PATH || ''))
  })

// ---- The editor ---------------------------------------------------------------------------------
// Runs one of the app's scripts with the Node inside the app, so nobody has to install Node.
const runNode = (file, options) => spawn(process.execPath, [file], { ...options, env: { ...env, ELECTRON_RUN_AS_NODE: '1' } })

const startServer = () =>
  new Promise((resolve, reject) => {
    server = runNode(path.join(STUDIO, 'editor/server.mjs'), { stdio: ['pipe', 'pipe', 'pipe'] })
    let said = ''
    let ready = false
    server.stderr.on('data', (d) => {
      said = (said + d).slice(-4000)
      process.stderr.write(d)
    })
    server.stdout.on('data', (d) => {
      const m = String(d).match(/READY (\S+)/)
      if (!m) return
      ready = true
      resolve(m[1])
    })
    server.on('error', reject)
    server.on('exit', () => {
      if (quitting) return
      if (!ready) return reject(new Error(said || 'It stopped without saying why.'))
      void say('The editor stopped working.', `Your saved work is safe. Open Demo Studio again to carry on.\n\n${said.trim().split('\n').pop() ?? ''}`, ['Quit']).then(() => app.exit(1))
    })
  })

const outside = (to) => /^https?:/.test(to) && void shell.openExternal(to)

function openWindow() {
  if (win) return win.show()
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 720,
    minHeight: 480,
    title: 'Demo Studio',
    show: false,
    webPreferences: { preload: path.join(import.meta.dirname, 'preload.cjs'), sandbox: true, contextIsolation: true },
  })
  win.once('ready-to-show', () => win?.show())
  win.webContents.setWindowOpenHandler(({ url: to }) => {
    outside(to)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, to) => {
    if (new URL(to).origin === url) return
    e.preventDefault()
    outside(to)
  })
  // The page saves what's left to save on `pagehide`. It's told first and given a moment, as a closing page can't finish a big save.
  let saved = false
  win.on('close', (e) => {
    if (saved) return
    e.preventDefault()
    saved = true
    const done = () => win?.close()
    win.webContents.executeJavaScript(`dispatchEvent(new Event('pagehide')); new Promise((r) => setTimeout(r, 600))`).then(done, done)
  })
  win.on('closed', () => {
    win = null
    if (quitting) app.quit()
  })
  void win.loadURL(url)
}

// ---- Recording ----------------------------------------------------------------------------------
const settingsPane = (pane) => shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${pane}`)

// True when macOS lets the app record. Otherwise it says what to switch on, and where.
async function mayRecord() {
  if (!MAC) return true
  if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
    await desktopCapturer.getSources({ types: ['screen'] }).catch(() => {}) // puts the app in the list in System Settings
    if ((await say('Allow Demo Studio to record your screen', 'In System Settings, turn on Demo Studio under Screen & System Audio Recording. Then quit Demo Studio and open it again.', ['Open System Settings', 'Cancel'])) === 0)
      void settingsPane('Privacy_ScreenCapture')
    return false
  }
  if (!systemPreferences.isTrustedAccessibilityClient(false)) {
    const go = await say('Allow Demo Studio to see your clicks', 'Automatic zooms follow your clicks. In System Settings, turn on Demo Studio under Accessibility. Without it, some clicks can be missed.', ['Open System Settings', 'Record Anyway', 'Cancel'])
    if (go === 0) systemPreferences.isTrustedAccessibilityClient(true)
    if (go !== 1) return false
  }
  for (const [on, kind, name, pane] of [[settings.mic, 'microphone', 'microphone', 'Privacy_Microphone'], [settings.camera, 'camera', 'camera', 'Privacy_Camera']]) {
    if (!on || (await systemPreferences.askForMediaAccess(kind))) continue
    if ((await say(`Demo Studio can’t use your ${name}`, `Turn it on in System Settings, or turn off ${name[0].toUpperCase() + name.slice(1)} in the Record menu.`, ['Open System Settings', 'Cancel'])) === 0) void settingsPane(pane)
    return false
  }
  return true
}

async function record(source) {
  if (recorder || !(await mayRecord()) || recorder) return
  win?.hide()
  let said = ''
  const child = spawn(path.join(BIN, 'demo-recorder'), recordArgs(source.id, source.display_id, HOME, settings), { env, stdio: ['pipe', 'pipe', 'pipe'] })
  recorder = child
  child.stdin.on('error', () => {})
  child.stdout.on('data', () => {})
  child.stderr.on('data', (d) => (said = (said + d).slice(-4000)))
  showTray()
  globalShortcut.register(STOP_KEYS, stopRecording)
  buildMenu()
  let ended = false
  const end = (code) => {
    if (ended) return
    ended = true
    recorder = null
    globalShortcut.unregister(STOP_KEYS)
    tray?.destroy()
    tray = null
    buildMenu()
    if (quitting) return app.quit()
    // The new recording shows at the top of the list once the page loads again.
    if (win) {
      win.show()
      win.webContents.executeJavaScript(`dispatchEvent(new Event('pagehide')); new Promise((r) => setTimeout(r, 600))`).catch(() => {}).then(() => win?.webContents.reload())
    } else openWindow()
    if (code !== 0) void say('The recording wasn’t saved', said.replace(/^(Error|Note): /gm, '').trim() || 'The recorder stopped without saying why.')
  }
  child.on('error', (e) => {
    said = e.message
    end(1)
  })
  child.on('exit', end)
}

// The same as pressing Enter in Terminal: the recorder stops and saves.
const stopRecording = () => recorder?.stdin.write('\n')

function showTray() {
  tray = new Tray(nativeImage.createEmpty())
  if (MAC) tray.setTitle('● Stop')
  tray.setToolTip('Stop recording')
  tray.on('click', stopRecording)
}

// Windows to record. Asking for them makes macOS ask for permission, so it's only done once it's been given.
async function windows() {
  if (MAC && systemPreferences.getMediaAccessStatus('screen') !== 'granted') return []
  const all = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 16, height: 16 } }).catch(() => [])
  return all.filter((s) => s.name && s.name !== 'Demo Studio')
}

async function chooseWindow() {
  if (!(await mayRecord())) return
  const list = await windows()
  if (!list.length) return void say('No windows to record', 'Open the window you want to record, and make sure it isn’t minimised.')
  Menu.buildFromTemplate(list.slice(0, 40).map((s) => ({ label: s.name.slice(0, 70), click: () => void record(s) }))).popup(win ? { window: win } : {})
}

async function recordScreen() {
  if (!(await mayRecord())) return
  // Not from desktopCapturer: its list of screens sometimes comes back empty.
  const list = screenList(screen.getAllDisplays(), screen.getPrimaryDisplay().id)
  if (list.length === 1) return void record(list[0])
  if (!list.length) return void say('No screen to record', 'Quit Demo Studio, open it again and try once more.')
  Menu.buildFromTemplate(list.map((s) => ({ label: s.name, click: () => void record(s) }))).popup(win ? { window: win } : {})
}

// ---- Claude -------------------------------------------------------------------------------------
// scripts/watch-reviews.mjs, which has Claude Code apply the comments you hand over, with your own Claude account.
function startClaude() {
  if (claude || !settings.claude) return
  if (!findOn(env.PATH, 'claude')) return
  const child = runNode(path.join(STUDIO, 'scripts/watch-reviews.mjs'), { cwd: HOME, stdio: ['ignore', 'pipe', 'pipe'] })
  claude = child
  const log = fs.createWriteStream(path.join(app.getPath('userData'), 'claude.log'))
  child.stdout.pipe(log)
  child.stderr.pipe(log)
  child.on('error', () => {})
  child.on('exit', () => {
    if (claude === child) claude = null
  })
}

async function switchClaude(on) {
  if (on && !findOn(env.PATH, 'claude')) {
    buildMenu() // unticks it
    if ((await say('Claude Code isn’t on this Mac', 'Install Claude Code and sign in with your own account. Then quit Demo Studio, open it again and turn this on.', ['Get Claude Code', 'Cancel'])) === 0) outside('https://claude.com/claude-code')
    return
  }
  if (on) {
    const ok = await say('Let Claude apply your comments?', 'When you press Copy for Claude, Claude Code changes the edit by itself, using your own Claude account. The edit from before is kept in Versions. Your comments and the edit are sent to Claude.', ['Turn On', 'Cancel'])
    if (ok !== 0) return buildMenu()
  }
  set('claude', on)
  if (on) startClaude()
  else claude?.kill()
}

// ---- Menus --------------------------------------------------------------------------------------
function buildMenu() {
  const tick = (label, key) => ({ label, type: 'checkbox', checked: settings[key], enabled: !recorder, click: () => set(key, !settings[key]) })
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(MAC ? [{ role: 'appMenu' }] : []),
      {
        label: 'File',
        submenu: [
          { label: 'Show Exported Videos', click: () => void shell.openPath(path.join(HOME, 'outputs')) },
          { label: 'Show Demo Studio Folder', click: () => void shell.openPath(HOME) },
          { type: 'separator' },
          { role: 'close' },
        ],
      },
      { role: 'editMenu' },
      {
        label: 'Record',
        submenu: [
          { label: 'Record Screen', enabled: !recorder, click: () => void recordScreen() },
          { label: 'Record a Window…', enabled: !recorder, click: () => void chooseWindow() },
          { label: 'Stop Recording', enabled: !!recorder, accelerator: STOP_KEYS, registerAccelerator: false, click: stopRecording },
          { type: 'separator' },
          tick('Microphone', 'mic'),
          tick('Computer Sound', 'sound'),
          tick('Camera', 'camera'),
        ],
      },
      {
        label: 'Claude',
        submenu: [
          { label: 'Apply Comments Automatically', type: 'checkbox', checked: settings.claude, click: () => void switchClaude(!settings.claude) },
          { label: 'Show What Claude Did', click: () => void shell.openPath(path.join(app.getPath('userData'), 'claude.log')) },
        ],
      },
      { label: 'View', submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }])] },
      { role: 'windowMenu' },
    ]),
  )
}

// ---- Starting and quitting ----------------------------------------------------------------------
app.on('second-instance', openWindow)
app.on('activate', () => url && !recorder && openWindow())
app.on('window-all-closed', () => {
  if (!MAC && !recorder) app.quit()
})

let sure = false
app.on('before-quit', (e) => {
  quitting = true
  if (recorder) {
    e.preventDefault() // it quits once the recording is saved
    return stopRecording()
  }
  if (sure || !url) return
  e.preventDefault()
  void fetch(`${url}/api/export`).then((r) => r.json()).catch(() => ({})).then(async (job) => {
    if (job.state === 'running' && (await say('A video is still exporting', 'If you quit now, the export stops and has to be started again.', ['Keep Exporting', 'Quit'])) === 0) {
      quitting = false
      return
    }
    sure = true
    app.quit()
  })
})
app.on('will-quit', () => {
  claude?.kill()
  server?.kill()
})

void app.whenReady().then(async () => {
  buildMenu()
  try {
    env = { ...process.env, PATH: toolPath(BIN, await shellPath(), os.homedir()), DEMO_STUDIO_HOME: HOME, DEMO_STUDIO_PORT: PORT, DEMO_STUDIO_NODE: process.execPath }
    prepareHome(HOME, STUDIO)
    url = await startServer()
  } catch (e) {
    await say('Demo Studio couldn’t start', e.message, ['Quit'])
    return app.exit(1)
  }
  openWindow()
  startClaude()
})
