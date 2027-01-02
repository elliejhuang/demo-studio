// The bugs found in the 1 Jan hunt, one check each, so they stay fixed: npm run test:bugs.
// Makes its own throwaway recording and projects, and removes them. ONLY=<words in a name> runs just those.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { /* not yet */ } await sleep(100) } return false }
const TAG = `bugs-test-${process.pid}`, file = (n) => path.join(ROOT, 'projects', `${n}.json`), read = (n) => JSON.parse(fs.readFileSync(file(n), 'utf8'))
const edit = (start, end, zooms = []) => ({ trim: { start, end }, splits: [], cuts: [], speeds: [], zooms, clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } })
const project = () => ({ version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), comments: [], markers: [], layers: [], clips: [{ id: 'c1', media: TAG, edit: edit(0, 5, [{ id: 'z1', t: 2, x: 0.5, y: 0.5, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7 }]), fit: 'blur', useTest: false }, { id: 'c2', media: TAG, edit: edit(5, 9), fit: 'blur', useTest: false }], edit: { overlays: [{ id: 't1', kind: 'text', start: 6, end: 8, text: 'Hello', x: 0.5, y: 0.3, size: 6 }], sounds: [], music: [], boxes: [] } })
const rec = path.join(ROOT, 'recordings', TAG); fs.mkdirSync(rec, { recursive: true }); fs.mkdirSync(path.join(ROOT, 'projects'), { recursive: true })
execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=30:duration=9', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(rec, 'recording.mp4')])
fs.writeFileSync(path.join(rec, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Test', title: 'Test' }, video: { file: 'recording.mp4', width: 1280, height: 720, fps: 30, duration: 9, codec: 'h264', cursorInVideo: false }, stats: { clicks: 1, cursorSamples: 0, clickSource: 'test', droppedFrames: 0 }, events: [{ t: 3, type: 'down', x: 0.3, y: 0.3, button: 'left', clicks: 1 }, { t: 3.1, type: 'up', x: 0.3, y: 0.3, button: 'left', clicks: 1 }], keys: [] }))

let vite, browser, url, bad = 0
const ok = (name, pass, got) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${typeof got === 'string' ? got : JSON.stringify(got)}`); if (!pass) bad++ }
// The page's helpers. The export API can be answered here instead (`exporting`), so nothing is rendered.
const kit = (page, P) => {
  const k = { page, P }
  k.open = async (size = [1440, 900]) => { fs.writeFileSync(file(P), JSON.stringify(project())); await page.setViewportSize({ width: size[0], height: size[1] }); await page.goto(`${url}?project=${encodeURIComponent(P)}`); await page.locator('.ptl-clip').nth(1).waitFor(); await sleep(700) }
  k.save = async () => { await sleep(120); await page.evaluate(() => window.__studioSave()); await sleep(120); return read(P) }
  k.tool = (t) => page.locator(`[data-tool="${t}"]`)
  k.panels = () => page.locator('.glass-panel').evaluateAll((es) => es.map((e) => e.getAttribute('aria-label')))
  k.esc = async () => { await page.keyboard.press('Escape'); await sleep(220) }
  k.count = (s) => page.locator(s).count()
  k.status = () => page.locator('.export-status').innerText({ timeout: 500 }).catch(() => null)
  k.exporting = async (v) => {
    const st = { v, posts: 0 }
    await page.route(/\/api\/export(\?.*)?$/, (r) => {
      const m = r.request().method()
      if (m === 'GET') return r.fulfill({ json: st.v })
      if (m === 'DELETE') return r.fulfill({ json: { ok: true } })
      st.posts++
      if (st.v.state === 'running') return r.fulfill({ status: 409, json: { error: 'An export is already running.' } })
      st.v = { state: 'running', name: P, done: 10, total: 100 }
      return r.fulfill({ status: 202, json: { ok: true } })
    })
    return st
  }
  return k
}

const CHECKS = {
  'export: another project’s finished, failed or cancelled export isn’t shown here': async (k) => {
    const st = await k.exporting({ state: 'idle' }), seen = []
    for (const s of [{ state: 'done', file: 'x.mp4' }, { state: 'error', error: 'boom' }, { state: 'cancelled' }]) { st.v = { ...s, name: 'someone-else' }; await k.open(); const other = await k.status(); st.v = { ...s, name: k.P }; await k.open(); seen.push([s.state, other, !!(await k.status())]) }
    return [seen.every(([, other, own]) => other === null && own), seen]
  },
  'export: at 1440×900 its progress, buttons or error never push a tool out of view': async (k) => {
    const st = await k.exporting({ state: 'idle' }), hidden = []
    for (const s of [{ state: 'running', done: 30, total: 1000 }, { state: 'done', file: 'x.mp4', credits: ['c'] }, { state: 'error', error: 'Your edits aren’t saved yet, so the export didn’t start. Save, then export.' }]) {
      st.v = { ...s, name: k.P }; await k.open(); await k.page.locator('.export-status').waitFor()
      const gone = await k.page.evaluate(() => [...document.querySelectorAll('.side-col.right [data-tool]')].filter((e) => { const b = e.getBoundingClientRect(), t = document.elementFromPoint(b.left + b.width / 2, b.bottom - 3); return !t || !e.contains(t) }).map((e) => e.dataset.tool)); if (gone.length) hidden.push([s.state, gone])
    }
    return [!hidden.length, hidden.length ? hidden : 'all in view']
  },
  'export: pressing Export during one keeps its progress and Cancel': async (k) => {
    const st = await k.exporting({ state: 'idle' }); await k.open(); await k.tool('export').click(); await k.page.locator('.export-go').click(); await sleep(900); await k.tool('export').click(); const go = k.page.locator('.export-go'); await go.waitFor(); if (await go.isEnabled()) await go.click(); await sleep(900)
    return [/%/.test((await k.status()) ?? '') && (await k.count('[aria-label="Cancel export"]')) === 1, { status: await k.status(), asked: st.posts }]
  },
  'export: renaming the project afterwards keeps what it says about the export': async (k) => {
    await k.open(); await k.save(); const to = `${k.P}-new`, state = () => fetch(`${url}api/export`).then((r) => r.json())
    await fetch(`${url}api/export?name=${encodeURIComponent(k.P)}&width=1920`, { method: 'POST' }); await until(async () => (await state()).state === 'running'); await fetch(`${url}api/export`, { method: 'DELETE' }); await until(async () => (await state()).state === 'cancelled'); await k.open()
    const before = await k.status(); await k.page.locator('.title-btn').click(); await k.page.locator('.title-input').fill(to); await k.page.keyboard.press('Enter'); await until(() => fs.existsSync(file(to))); await sleep(1500)
    return [!!before && (await k.status()) === before, { before, after: await k.status() }]
  },
  'export: one that ends while you’re in another project says so once, done or failed': async (k) => {
    const st = await k.exporting({ state: 'idle' }), said = []
    for (const s of [{ state: 'done', file: 'x.mp4' }, { state: 'error', error: 'boom' }]) { st.v = { state: 'running', name: 'someone-else', done: 5, total: 10 }; await k.open(); await k.page.locator('.export-status').waitFor(); st.v = { ...s, name: 'someone-else' }; await until(async () => !(await k.status())); await sleep(300); said.push((await k.page.locator('.toast').innerText({ timeout: 1000 }).catch(() => '')).replace(/\s+/g, ' ')) }
    return [/someone-else is exported/.test(said[0]) && /someone-else didn.t export/.test(said[1]), said]
  },
  'export: started while another project’s is running, it follows that one instead of an error': async (k) => {
    const st = await k.exporting({ state: 'idle' }); await k.open(); await k.tool('export').click(); await k.page.locator('.export-go').waitFor(); st.v = { state: 'running', name: 'someone-else', done: 5, total: 10 }; await k.page.locator('.export-go').click(); await sleep(1200)
    return [st.posts === 1 && /someone-else/.test((await k.status()) ?? '') && !/fail/i.test((await k.status()) ?? ''), { asked: st.posts, status: await k.status() }]
  },
  'export: the bar fills from the left, across the column, in a colour that shows': async (k) => {
    await k.exporting({ state: 'running', name: 'A very long project name (draft, with all of the notes)', done: 25, total: 100 }); await k.open(); await k.page.locator('.export-status .progress').waitFor(); await sleep(500)
    const r = await k.page.evaluate(() => { const b = document.querySelector('.export-status .progress'), f = b.firstElementChild, B = b.getBoundingClientRect(), F = f.getBoundingClientRect(), W = document.querySelector('.export-status').getBoundingClientRect(), T = document.querySelector('.export-status .g-row'); return { left: F.left - B.left, filled: F.width / B.width, across: B.width / W.width, colours: [getComputedStyle(b).backgroundColor, getComputedStyle(f).backgroundColor], text: T.innerText.replace(/\s+/g, ' '), lines: Math.round(T.getBoundingClientRect().height) } })
    return [Math.abs(r.left) < 1 && Math.abs(r.filled - 0.25) < 0.02 && r.across > 0.98 && r.colours[0] !== r.colours[1] && r.lines <= 31 && /25%/.test(r.text), r]
  },
  'Esc in a number box puts the old number back, and the panel stays': async (k) => {
    await k.open(); await k.tool('window').click(); const i = k.page.locator('.glass-panel .numbox input').first(); const was = await i.inputValue(), look = JSON.stringify((await k.save()).look); await i.click(); await i.fill('33'); await k.esc()
    return [(await k.panels()).length === 1 && (await i.inputValue()) === was && JSON.stringify((await k.save()).look) === look, { was, panels: await k.panels() }]
  },
  'Esc in a zoom’s time box puts the old time back': async (k) => {
    await k.open(); await k.page.locator('.tl-block.zoom').first().click(); const i = k.page.locator('.pop-time-box input').first(); await i.waitFor(); const z = JSON.stringify((await k.save()).clips[0].edit.zooms); await i.click(); await i.fill('1.2'); await k.esc(); const now = JSON.stringify((await k.save()).clips[0].edit.zooms)
    return [now === z, now === z ? 'unchanged' : now]
  },
  'Esc with a range set and a panel open shuts only the panel': async (k) => {
    await k.open(); const range = () => k.count('.tl-range, .ptl-range, [class*="range-band"]'); for (const x of ['Home', 'i', 'ArrowRight', 'ArrowRight', 'o']) await k.page.keyboard.press(x); await sleep(200); const r = await range(); await k.tool('canvas').click(); await sleep(150); await k.esc()
    return [r > 0 && (await range()) === r && !(await k.panels()).length, { range: [r, await range()], panels: await k.panels() }]
  },
  'Esc with a clip’s settings and the transcript open shuts only the settings': async (k) => {
    await k.open(); await k.tool('clip').click(); await sleep(200); await k.page.getByRole('button', { name: 'Transcript', exact: true }).click(); await sleep(400); const a = [(await k.panels()).length, await k.count('.g-dock')]; await k.esc(); const b = [(await k.panels()).length, await k.count('.g-dock')]
    return [a.join() === '1,1' && b.join() === '0,1', { before: a, after: b }]
  },
  'Esc on “Replace every zoom?” and in a version’s name leaves the panel open': async (k) => {
    await k.open(); await k.tool('zooms').click(); await k.page.getByRole('button', { name: /Put a zoom on every click/ }).click(); const asked = await k.count('.confirm-inline'); await k.esc(); const a = [await k.count('.confirm-inline'), (await k.panels()).length]; await k.esc()
    await k.tool('versions').click(); await k.page.getByRole('button', { name: 'Save version' }).click(); await k.esc(); const b = [await k.count('.v-name'), (await k.panels()).length]
    return [asked === 1 && a.join() === '0,1' && b.join() === '0,1', { zooms: a, versions: b }]
  },
  'Esc in a menu or a name box shuts only that, not the panel behind it': async (k) => {
    // The folders are answered here, so the real ones are never touched.
    await k.page.route('**/api/project-folders', (r) => r.fulfill({ json: [{ id: 'f1', name: 'Test folder', projects: [] }] })); await k.open(); const d = project(); d.clips[0].edit.cuts = [{ id: 'k1', start: 3.5, end: 4 }]; fs.writeFileSync(file(k.P), JSON.stringify(d)); await k.page.reload(); await k.page.locator('.ptl-clip').nth(1).waitFor(); await sleep(700)
    const me = k.page.locator('.pick', { hasText: k.P }).first(), out = []; await me.scrollIntoViewIfNeeded()
    const small = { 'status menu': ['.status-pop', () => k.page.locator('.status-btn').click()], 'project name': ['.title-input', () => k.page.locator('.title-btn').click()], 'project menu': ['.project-menu', () => me.click({ button: 'right' })], 'name in the list': ['.name-input', () => me.dblclick()], 'folder’s name': ['.name-input', () => k.page.locator('.folder-head', { hasText: 'Test folder' }).dblclick()], 'cut’s card': ['.cut-card', () => k.page.locator('.ptl-cut').first().click()], 'delete question': ['.confirm-row', async () => { await me.click({ button: 'right' }); await k.page.getByRole('menuitem', { name: /Delete|Trash/ }).click() }] }
    for (const [n, [sel, go]] of Object.entries(small)) { if (!(await k.panels()).length) await k.tool('frame').click(); await sleep(200); await go(); await sleep(200); const was = await k.count(sel); await k.esc(); const now = [await k.count(sel), (await k.panels()).length]; if (!was || now.join() !== '0,1') out.push([n, was ? 'panel or box wrong' : 'never opened', now]); if (now[0]) await k.esc() }
    return [!out.length, out.length ? out : 'all seven']
  },
  'Esc closes Comments, as it does Transcript, but not from a comment being written': async (k) => {
    await k.open(); await k.page.getByRole('button', { name: 'Comments', exact: true }).click(); await sleep(300); await k.page.keyboard.press('c'); await sleep(150); const v = await k.page.locator('.stage').boundingBox(); await k.page.mouse.click(v.x + v.width * 0.3, v.y + v.height * 0.5); await k.page.locator('.pin-form textarea').waitFor(); await k.esc(); const a = [await k.count('.pin-form'), await k.count('.g-dock')]; await k.esc(); const b = await k.count('.g-dock')
    return [a.join() === '0,1' && b === 0, { writing: a, then: b }]
  },
  'Esc on a comment’s “Delete?” takes back the question and leaves Comments open': async (k) => {
    await k.open(); const d = project(); d.comments = [{ id: 'k1', t: 2, x: 0.5, y: 0.5, text: 'Bigger', createdAt: '2026-01-01T00:00:00Z', resolved: false }]; fs.writeFileSync(file(k.P), JSON.stringify({ ...d, revision: 1 })); await k.page.reload(); await k.page.locator('.ptl-clip').nth(1).waitFor(); await sleep(600)
    await k.page.getByRole('button', { name: 'Comments', exact: true }).click(); await k.page.locator('.g-dock').getByRole('button', { name: 'Delete', exact: true }).click(); const asked = await k.page.locator('.g-dock').getByText('Delete?').count(); await k.esc(); const now = [await k.page.locator('.g-dock').getByText('Delete?').count(), await k.count('.g-dock'), await k.count('.g-dock .comment-list li')]
    return [asked === 1 && now.join() === '0,1,1', { asked, after: now }]
  },
  'Esc with the status menu open over Versions shuts only the menu': async (k) => {
    await k.open(); await k.tool('versions').click(); await sleep(200); await k.page.locator('.status-btn').focus(); await k.page.keyboard.press('Enter'); await sleep(200); const was = [await k.count('.status-pop'), (await k.panels()).length]; await k.esc(); const now = [await k.count('.status-pop'), (await k.panels()).length]
    return [was.join() === '1,1' && now.join() === '0,1', { was, now }]
  },
  'Esc in the middle of a drag puts the block back, and ⌘Z then undoes the change before it': async (k) => {
    const d = project(), no = []; d.edit.sounds = [{ id: 's1', t: 2, sound: 'builtin/pop', volume: 1 }]; d.edit.boxes = [{ id: 'b1', kind: 'blur', start: 1, end: 3, x: 0.4, y: 0.3, w: 0.2, h: 0.3, shape: 'rect', amount: 15 }]; d.markers = [{ id: 'm1', t: 4, label: 'One' }]; d.clips[1].edit.speeds = [{ id: 'sp', start: 6, end: 8, rate: 2 }]
    await k.open(); fs.writeFileSync(file(k.P), JSON.stringify(d)); await k.page.reload(); await k.page.locator('.ptl-clip').nth(1).waitFor(); await sleep(700)
    await k.page.keyboard.press('Home'); await k.page.keyboard.press('m'); await sleep(150); await k.esc(); const what = (p) => JSON.stringify([p.clips, p.edit, p.markers])
    for (const [n, sel] of [['text', '.tl-block.text:not(.tl-mask)'], ['blur', '.tl-mask.blur'], ['sound', '.tl-block.cue'], ['zoom', '.tl-block.zoom'], ['speed', '.tl-block.speed'], ['marker', '.tl-marker >> nth=-1']]) {
      const was = what(await k.save()), e = k.page.locator(sel).first(); await e.scrollIntoViewIfNeeded(); const b = await e.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2
      await k.page.mouse.move(x, y); await k.page.mouse.down(); await k.page.mouse.move(x - 50, y, { steps: 5 }); const mid = await e.boundingBox(), ghost = await k.count('.tl-block.pending'); if (Math.abs(mid.x - b.x) < 20 && !ghost) no.push(`${n} never moved`); await k.page.keyboard.press('Escape'); await k.page.mouse.move(x - 65, y, { steps: 2 }); await k.page.mouse.up(); await sleep(150); const now = what(await k.save()); if (now !== was) no.push(n); await k.esc(); await k.esc(); if (now !== was) { await k.page.keyboard.press('Meta+z'); await sleep(150) }
    }
    const before = (await k.save()).markers.length; await k.page.keyboard.press('Meta+z'); await sleep(200); const after = (await k.save()).markers.length
    return [!no.length && before === 2 && after === 1, { moved: no, markers: [before, after] }]
  },
  'A message’s own Undo can be redone, and fast ⌘Z presses each take back one change': async (k) => {
    const d = project(), c = (id, resolved) => ({ id, t: 2, x: 0.5, y: 0.5, text: id, createdAt: '2026-01-01T00:00:00Z', resolved }); d.comments = [c('k1', false), c('k2', true)]; await k.open(); fs.writeFileSync(file(k.P), JSON.stringify(d)); await k.page.reload(); await k.page.locator('.ptl-clip').nth(1).waitFor(); await sleep(700); const n = async () => (await k.save()).comments.length
    await k.page.getByRole('button', { name: 'Comments', exact: true }).click(); await k.page.getByRole('button', { name: /^Clear done/ }).click(); await sleep(150); const cleared = await n(); await k.page.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await sleep(150); const back = await n(); await k.page.keyboard.press('Meta+Shift+z'); await sleep(150); const again = await n()
    const marks = async () => (await k.save()).markers.length; for (let i = 0; i < 4; i++) { await k.page.keyboard.press('Shift+ArrowRight'); await k.page.keyboard.press('m'); await sleep(800) } const four = await marks(); for (let i = 0; i < 3; i++) await k.page.keyboard.press('Meta+z'); await sleep(200); const one = await marks()
    for (let i = 0; i < 3; i++) await k.page.keyboard.press('Meta+Shift+z'); await sleep(200); const redone = await marks()
    return [[cleared, back, again].join() === '1,2,1' && [four, one, redone].join() === '4,1,4', { comments: [cleared, back, again], markers: [four, one, redone] }]
  },
  'After a slider is used, Space still plays and ⌘B still splits; its arrows stay its own': async (k) => {
    await k.open(); for (let i = 0; i < 2; i++) await k.page.keyboard.press('Shift+ArrowRight'); await k.tool('window').click(); const s = k.page.locator('.glass-panel input[type=range]').first(); await s.click(); const v = await s.inputValue(), clock = () => k.page.locator('.ptl-clock').first().innerText(), at = await clock(); await k.page.keyboard.press('ArrowRight'); await sleep(120); const moved = (await s.inputValue()) !== v && (await clock()) === at
    await k.page.keyboard.press('Meta+b'); await sleep(200); const clips = (await k.save()).clips.length; await k.page.keyboard.press('Space'); const plays = await until(() => k.count('[aria-label="Pause"]'), 2500)
    return [moved && clips === 3 && plays, { arrows: moved, clips, plays }]
  },
}

try {
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, 'localhost') })
  let port = 5475; while (!(await free(port))) port++
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore' })
  url = `http://localhost:${port}/`; if (!(await until(async () => (await fetch(`${url}api/projects`)).ok, 90000))) throw new Error('Vite did not start')
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--mute-audio'] })
  const errors = []; let n = 0
  for (const [name, check] of Object.entries(CHECKS)) {
    if (process.env.ONLY && !name.includes(process.env.ONLY)) continue
    const page = await browser.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message))
    try { ok(name, ...(await check(kit(page, `${TAG}-${++n}`)))) } catch (e) { ok(name, false, String(e.message).split('\n')[0]) }
    await page.close()
  }
  ok('no page errors', !errors.length, errors[0] ?? 'none')
} catch (e) { ok('ran to the end', false, String(e.message).split('\n')[0]) } finally {
  await browser?.close(); vite?.kill()
  for (const d of ['projects', 'recordings', 'outputs']) { const p = path.join(ROOT, d); if (fs.existsSync(p)) for (const f of fs.readdirSync(p)) if (f.startsWith(TAG)) fs.rmSync(path.join(p, f), { recursive: true, force: true }) }
}
process.exit(bad ? 1 : 0)
