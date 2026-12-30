// Notes from the owner's own editing that no other test covers, checked in the real editor: npm run test:notes.
// Makes its own throwaway recording and project, and removes them. SHOTS=<folder> keeps pictures.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), NAME = `notes-test-${process.pid}`
const REC = path.join(ROOT, 'recordings', NAME), FILE = path.join(ROOT, 'projects', `${NAME}.json`), sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { /* not yet */ } await sleep(100) } return false }
let vite, browser, page, bad = 0
const ok = (name, pass, got) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${got}`); if (!pass) bad++ }
const near = (a, b, tol) => Math.abs(a - b) <= tol
fs.mkdirSync(REC, { recursive: true }); fs.mkdirSync(path.dirname(FILE), { recursive: true })
execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30:duration=40', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '15', '-pix_fmt', 'yuv420p', path.join(REC, 'video.mp4')])
fs.writeFileSync(path.join(REC, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Test', title: 'Test' }, video: { file: 'video.mp4', width: 640, height: 360, fps: 30, duration: 40, hasAudio: false }, events: [[4, 0.3, 0.3], [15, 0.6, 0.6]].flatMap(([t, x, y]) => [{ t, type: 'down', x, y, button: 'left', clicks: 1 }, { t: t + 0.1, type: 'up', x, y, button: 'left', clicks: 1 }]) }))
const edit = (start, end) => ({ trim: { start, end }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } })
const doc = () => ({
  version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), comments: [], markers: [],
  clips: [[2, 8], [12, 18], [22, 30]].map(([a, b], i) => ({ id: `c${i}`, media: NAME, edit: edit(a, b), fit: 'blur', useTest: false })),
  edit: { overlays: [{ id: 't1', kind: 'text', start: 1, end: 5, text: 'Hello', x: 0.5, y: 0.5, size: 6 }], sounds: [], music: [], boxes: [], audio: [] },
  layers: [{ id: 'l1', media: NAME, start: 1, end: 5, offset: 3, rate: 1, box: { x: 0.6, y: 0.1, w: 0.3, h: 0.3 }, fit: 'fit', radius: 0, shadow: 0, opacity: 1, sound: { on: false, volume: 1 }, track: 0 }],
})
try {
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, 'localhost') })
  let port = 5490; while (!(await free(port))) port++
  fs.writeFileSync(FILE, JSON.stringify(doc()))
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore' })
  const url = `http://localhost:${port}/`; if (!(await until(async () => (await fetch(`${url}api/projects`)).ok, 90000))) throw new Error('Vite did not start')
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'] })
  const errors = []
  const open = async (width = 1440, height = 900) => {
    await page?.close(); fs.writeFileSync(FILE, JSON.stringify(doc()))
    page = await browser.newPage({ viewport: { width, height } }); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); await page.locator('.tl-block.layer').waitFor(); await page.waitForTimeout(900)
  }
  const shot = async (n) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${n}.png`) }) }
  const tile = (i) => page.locator('.ptl-clip').nth(i)
  const clock = () => page.evaluate(() => { const m = document.querySelector('.ptl-clock')?.textContent.match(/(\d+):(\d+\.\d)/); return m ? +m[1] * 60 + +m[2] : null })
  const only = process.env.ONLY?.split(',')
  const step = async (name, f) => { if (only && !only.some((o) => name.includes(o))) return; try { await f() } catch (e) { ok(name, false, `did not finish: ${String(e.message).split('\n').slice(0, 4).join(' | ')}`) } }

  // "it should fill the screen. Right now it's getting cut off when my screen's not wide enough"
  await step('nothing is cut off at any window width', async () => {
    const out = []
    await open()
    for (const w of [900, 1024, 1180, 1280, 1440, 1728, 2200]) {
      await page.setViewportSize({ width: w, height: 860 }); await page.waitForTimeout(350)
      const r = await page.evaluate(() => {
        const cut = [...document.querySelectorAll('button, input, .stage-wrap, .timeline')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.ptl-scroll, .tl-scroll, .tl-lane, .ptl-clips') && (b.right > innerWidth + 1 || b.left < -1) })
        const t = document.querySelector('.timeline').getBoundingClientRect()
        return { over: document.documentElement.scrollWidth - innerWidth, cut: cut.map((e) => e.ariaLabel || e.className || e.innerText).slice(0, 3), right: Math.round(innerWidth - t.right) }
      })
      if (r.over > 0 || r.cut.length || r.right > 40) out.push(`${w}: ${JSON.stringify(r)}`)
      if (w === 900) await shot('narrow')
    }
    ok('nothing is cut off, and the timeline reaches the right side, from 900 to 2200 wide', !out.length, out.join(' ; ') || 'all 7 widths fine')
  })
  // "I want this as compact as possible vertically"
  await step('compact on a narrow window', async () => {
    const out = []; await open(900, 860)
    for (const w of [900, 960, 1024, 1100, 1180, 1280]) {
      await page.setViewportSize({ width: w, height: 860 }); await page.waitForTimeout(350)
      const h = await page.evaluate(() => Math.round(document.querySelector('.timeline').getBoundingClientRect().top - document.querySelector('.transport').getBoundingClientRect().top)); out.push([w, h])
      if (w === 900) { await shot('narrow'); if (h > 96) console.log(await page.evaluate(() => JSON.stringify([...document.querySelectorAll('.transport .tl-toolbar, .transport .tl-toolbar > *')].map((e) => [e.innerText.slice(0, 9), Math.round(e.offsetWidth), getComputedStyle(e).padding, getComputedStyle(e).gap])))) } if (w === 1024) await shot('narrow-1024')
    }
    ok('the buttons under the video take two rows at most', out.every(([, h]) => h <= 96), out.map((x) => x.join(': ')).join(', '))
  })
  // "I also never want to see the scroll bar"
  await step('no scroll bars', async () => {
    await open()
    const bars = await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => { const s = getComputedStyle(e); return /auto|scroll/.test(s.overflowY + s.overflowX) && (e.offsetWidth - e.clientWidth - parseFloat(s.borderLeftWidth) - parseFloat(s.borderRightWidth) > 1 || e.offsetHeight - e.clientHeight - parseFloat(s.borderTopWidth) - parseFloat(s.borderBottomWidth) > 1) }).map((e) => e.className))
    ok('no scroll bar shows anywhere', !bars.length, bars.join(', ') || 'none')
  })
  // "I honestly don't need to see my clip names at all"
  await step('clip names', async () => {
    const names = await page.locator('.ptl-clip').allInnerTexts(); ok('clips show no names', names.every((n) => !n.includes('notes-test')), JSON.stringify(names))
  })
  // "when I put my cursor past the beginning playhead, it automatically snaps to the end, and I don't like that"
  await step('left of the start', async () => {
    const r = await page.locator('.tl-ruler').boundingBox(), c = await tile(0).boundingBox()
    await page.mouse.click(c.x + 200, r.y + 10); await page.mouse.move(c.x + 200, r.y + 10); await page.mouse.down(); await page.mouse.move(c.x - 40, r.y + 10, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(250)
    ok('dragged past the start, the playhead stays at the start', (await clock()) === 0, `at ${await clock()}`)
  })
  // "hover the playhead and then press play, it should start from where the playhead is"
  await step('play from hover', async () => {
    const c = await tile(1).boundingBox(); await page.mouse.move(c.x + c.width / 2, c.y + 30, { steps: 5 }); await page.waitForTimeout(400)
    const at = 6 + 3; await page.keyboard.press('Space'); await page.waitForTimeout(700); await page.keyboard.press('Space'); await page.waitForTimeout(200)
    const t = await clock(); ok('pressing play starts where the pointer is', t >= at - 0.2 && t < at + 2.5, `pointer at ${at}, stopped at ${t}`)
  })
  // "it doesn't stay selected on the first half after a cut"
  await step('after a cut', async () => {
    await open(); const c = await tile(1).boundingBox(); await tile(1).click({ position: { x: c.width / 2, y: 40 } }); await page.waitForTimeout(300)
    await page.keyboard.press('Meta+b'); await page.waitForTimeout(500)
    const on = await page.evaluate(() => [...document.querySelectorAll('.ptl-clip')].map((e) => e.classList.contains('on'))); ok('after a cut the first half stays picked', on.length === 4 && on[1] && !on[2], JSON.stringify(on))
  })
  // "dragging the start of dragging to trim, it should show me in the player video where I am"
  await step('trim from the left', async () => {
    await open(); await tile(1).click(); await page.waitForTimeout(300)
    const edge = await tile(1).locator('.edge.l').boundingBox(), before = [await tile(0).boundingBox(), await tile(1).boundingBox(), await tile(2).boundingBox()]
    const look = () => page.locator('.stage-wrap').screenshot().then((b) => b.toString('base64'))
    await page.mouse.move(edge.x + edge.width / 2, edge.y + 40); await page.mouse.down(); await page.mouse.move(edge.x + 40, edge.y + 40, { steps: 6 }); await page.waitForTimeout(500); const a = await look()
    await page.mouse.move(edge.x + 110, edge.y + 40, { steps: 8 }); await page.waitForTimeout(500); const b = await look(); await shot('trim-left')
    const mid = [await tile(0).boundingBox(), await tile(1).boundingBox(), await tile(2).boundingBox()]
    await page.mouse.up(); await page.waitForTimeout(500)
    ok('the picture follows the edge while trimming', a !== b, a !== b ? 'the picture changed with the edge' : 'the same picture')
    ok('trimming from the left leaves the clip after it where it is', near(mid[2].x, before[2].x, 1.5), `next clip moved ${(mid[2].x - before[2].x).toFixed(1)} px`)
  })
  // "It honestly should never snap my window viewport ever" and "when I'm selecting a text, it automatically recenters me"
  await step('the view stays put', async () => {
    await open(1440, 520); await page.mouse.move(700, 400); await page.mouse.wheel(0, 90); await page.waitForTimeout(300)
    const at = () => page.evaluate(() => [scrollY, ...[...document.querySelectorAll('*')].filter((e) => !e.closest('.glass-panel') && e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY)).map((e) => e.scrollTop)].join())
    const row = page.locator('[data-pick="text||t1"]'); await row.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); const b = await row.boundingBox(), x = await at(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(600)
    const y = await at(); ok('picking a text never scrolls the page', x === y && /[1-9]/.test(x), `${x} then ${y}`)
  })
  // "I should be able to select two things ... and move it around the canvas"
  await step('two at once on the video', async () => {
    await open(); const c = await tile(0).boundingBox(); const r = await page.locator('.tl-ruler').boundingBox(); await page.mouse.click(c.x + c.width / 2, r.y + 8); await page.waitForTimeout(400)
    await page.locator('[data-pick="text||t1"]').click(); await page.locator('[data-pick="layer||l1"]').click({ modifiers: ['Shift'] }); await page.waitForTimeout(300); await page.mouse.click(c.x + c.width / 2, r.y + 8, { }); await page.waitForTimeout(300)
    const both = await page.evaluate(() => [...document.querySelectorAll('[data-pick].on')].map((e) => e.dataset.pick)); await shot('two')
    const s = await page.locator('.stage-wrap').boundingBox(), x0 = s.x + s.width / 2, y0 = s.y + s.height / 2
    if (both.length === 2) { await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x0 - 90, y0 + 50, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(400) }
    await page.evaluate(() => window.__studioSave()); await sleep(200); const d = JSON.parse(fs.readFileSync(FILE, 'utf8')), t = d.edit.overlays[0], l = d.layers[0].box
    ok('a text and a layer picked together move together on the video', both.length === 2 && t.x < 0.49 && l.x < 0.59 && near(0.5 - t.x, 0.6 - l.x, 0.03), `${both.length} picked; text to ${t.x},${t.y}; layer to ${l.x},${l.y}`)
  })
  // "need zooming in and out of the timeline to be easier" and "zoom drag without resizing"
  await step('timeline zoom', async () => {
    await open(); const h0 = await tile(0).boundingBox(), w0 = await page.locator('.timeline').boundingBox(); await page.mouse.move(h0.x + 150, h0.y + 30)
    await page.keyboard.down('Meta'); await page.mouse.wheel(0, -240); await page.keyboard.up('Meta'); await page.waitForTimeout(500)
    const h1 = await tile(0).boundingBox(), w1 = await page.locator('.timeline').boundingBox()
    ok('⌘ and scroll zooms the timeline, and nothing changes height', h1.width > h0.width * 1.15 && near(h1.height, h0.height, 0.6) && near(w1.height, w0.height, 1), `clip ${h0.width.toFixed(0)} to ${h1.width.toFixed(0)} wide, ${h0.height} to ${h1.height} tall`)
    await page.getByRole('button', { name: /^Fit/ }).click(); await page.waitForTimeout(400); const h2 = await tile(0).boundingBox(); ok('Fit shows it all again', near(h2.width, h0.width, 2), `${h2.width.toFixed(0)} wide`)
  })
  // "the auto zooms should remain like some sort of dotted dot, even after you delete, so that you can always add it back"
  await step('removed auto zoom', async () => {
    await open(); const dots = page.locator('.tl-ghost'), n = await dots.count(); await dots.first().click(); await page.waitForTimeout(400)
    const z = page.locator('.tl-block.zoom'), back = await z.count(); await z.first().click(); await page.keyboard.press('Delete'); await page.waitForTimeout(400)
    ok('a removed auto zoom leaves a dotted dot, and a click brings it back', n >= 1 && back === 1 && (await z.count()) === 0 && (await dots.count()) === n && (await dots.first().evaluate((e) => getComputedStyle(e).borderStyle)).includes('d'), `${n} dots, ${back} zoom after a click, ${await dots.count()} dots after Delete, ${await dots.first().evaluate((e) => getComputedStyle(e).borderStyle)}`)
  })
  // "choose a diff clip from this video ... send me the board of some of the frames ill choose one"
  await step('swap shot', async () => {
    await open(); const c = await tile(1).boundingBox(); await tile(1).click({ button: 'right', position: { x: c.width / 2, y: 40 } })
    await page.getByRole('menuitem', { name: 'Swap shot' }).click(); await page.locator('.swap-board').waitFor(); await page.waitForTimeout(1500); await shot('swap')
    const n = await page.locator('.swap-shot').count(), box = await page.locator('.swap-board').boundingBox(), drawn = await page.locator('.swap-shot .ptl-thumb').evaluateAll((e) => e.filter((x) => x.style.backgroundImage).length), used = await page.locator('.swap-used').count()
    const wide = (await tile(1).boundingBox()).width, next = (await tile(2).boundingBox()).x
    const look = () => page.locator('.stage-wrap').screenshot().then((b) => b.toString('base64')), was = await look()
    const stage = await page.locator('.stage-wrap').boundingBox() // 29 Dec (Glass): settings float over the video, the board too
    const over = (a, b) => (Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))) / (b.width * b.height)
    await page.locator('.swap-shot').nth(0).click(); await page.waitForTimeout(700)
    ok('the new shot shows in the video at once, and the board leaves most of the video to see', (await look()) !== was && over(box, stage) < 0.35 && box.y >= 0 && box.y + box.height <= page.viewportSize().height, `board over ${(over(box, stage) * 100).toFixed(0)}% of the video`)
    const one = await page.locator('.swap-shot').nth(0).getAttribute('aria-pressed'), stay = await page.locator('.swap-board').isVisible()
    await page.getByRole('radio', { name: 'Anywhere' }).click(); await page.waitForTimeout(900); await shot('swap-anywhere'); await page.locator('.swap-shot').last().click(); await page.waitForTimeout(400)
    await page.getByRole('button', { name: 'Done' }).click(); await page.evaluate(() => window.__studioSave()); await sleep(200)
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8')), t = d.clips[1].edit.trim, w = await tile(1).boundingBox()
    ok('Swap shot: a board of frames that all load, inside the window, with the ones already used marked', n > 3 && drawn === n && used > 0 && box.x >= 0 && box.y >= 0 && box.x + box.width <= 1440 && box.y + box.height <= 900, `${n} frames, ${drawn} drawn, ${used} used`)
    ok('one click puts it in, the board stays for another try, and the clip keeps its place and length', one === 'true' && stay && near(t.start, 34, 0.01) && near(t.end - t.start, 6, 0.01) && near(w.width, wide, 1) && near((await tile(2).boundingBox()).x, next, 1) && !(await page.locator('.swap-board').count()), JSON.stringify(t))
    await page.keyboard.press('Meta+z'); await page.keyboard.press('Meta+z'); await page.waitForTimeout(300); await page.evaluate(() => window.__studioSave()); await sleep(200)
    ok('undo goes back to the first shot', near(JSON.parse(fs.readFileSync(FILE, 'utf8')).clips[1].edit.trim.start, 12, 0.01), JSON.stringify(JSON.parse(fs.readFileSync(FILE, 'utf8')).clips[1].edit.trim))
  })
  // "blur the close up faces": a new shot loses the old shot's blurs, so it says so once, when the board closes
  await step('swap shot says when blurs went', async () => {
    const said = async (boxes) => {
      await page?.close(); const d = doc(); d.edit.boxes = boxes; fs.writeFileSync(FILE, JSON.stringify(d))
      page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); await page.locator('.tl-block.layer').waitFor(); await page.waitForTimeout(900)
      const c = await tile(1).boundingBox(); await tile(1).click({ button: 'right', position: { x: c.width / 2, y: 40 } })
      await page.getByRole('menuitem', { name: 'Swap shot' }).click(); await page.locator('.swap-board').waitFor(); await page.waitForTimeout(900)
      await page.locator('.swap-shot').nth(0).click(); await page.waitForTimeout(300); const early = await page.locator('.toast').count()
      await page.getByRole('button', { name: 'Done' }).click(); await page.waitForTimeout(300)
      return `${early}|${await page.locator('.toast').innerText({ timeout: 600 }).catch(() => '')}`
    }
    const blur = (id, start, end) => ({ id, kind: 'blur', start, end, x: 0.4, y: 0.4, w: 0.1, h: 0.1, amount: 1 })
    const two = await said([blur('b1', 6.5, 8), blur('b2', 8, 11), blur('b3', 1, 3)]); await shot('swap-blurs'); const one = await said([blur('b1', 6.5, 8)]), none = await said([blur('b3', 1, 3)])
    ok('closing the board says the old shot\'s blurs are gone, and nothing when there were none', /^0\|.*2 blurs.*faces/s.test(two) && /^0\|.*its blur .*faces/is.test(one) && none === '0|', JSON.stringify([two, one, none]))
  })
  // a save from outside (Claude working on the comments) while the board is open: the next try must not undo it
  await step('swap shot keeps other changes', async () => {
    await open(); const read = () => JSON.parse(fs.readFileSync(FILE, 'utf8')), c = await tile(1).boundingBox(); await tile(1).click({ button: 'right', position: { x: c.width / 2, y: 40 } })
    await page.getByRole('menuitem', { name: 'Swap shot' }).click(); await page.locator('.swap-board').waitFor(); await page.waitForTimeout(900)
    await page.locator('.swap-shot').nth(0).click(); await page.waitForTimeout(400); await page.evaluate(() => window.__studioSave()); await sleep(300)
    const d = read(); d.revision++; d.updatedAt = new Date().toISOString(); d.comments = [...(d.comments ?? []), { id: 'theirs', t: 1, text: 'from outside', author: 'claude', resolved: false, createdAt: d.updatedAt }]; fs.writeFileSync(FILE, JSON.stringify(d)); await page.waitForTimeout(6000)
    const open2 = await page.locator('.swap-board').count(); if (open2) { await page.locator('.swap-shot').nth(2).click(); await page.waitForTimeout(400) } await page.evaluate(() => window.__studioSave()); await sleep(300)
    const now = read(); ok('a change that comes in while the board is open is still there after the next try', now.comments.some((x) => x.id === 'theirs') && open2 === 1 && now.clips[1].edit.trim.start !== d.clips[1].edit.trim.start, `${now.comments.length} comments, board open: ${open2}, shot from ${now.clips[1].edit.trim.start}`)
  })
  // the same board when things are tight: hardly any other footage, a small window, no mouse
  await step('swap shot under stress', async () => {
    const openWith = async (change, width = 1440, height = 900) => {
      await page?.close(); const d = doc(); change(d); fs.writeFileSync(FILE, JSON.stringify(d))
      page = await browser.newPage({ viewport: { width, height } }); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); await page.locator('.tl-block.layer').waitFor(); await page.waitForTimeout(900)
    }
    const board = async (i) => { await tile(i).click({ button: 'right', position: { x: 12, y: 40 } }); await page.getByRole('menuitem', { name: 'Swap shot' }).click(); await page.locator('.swap-board').waitFor(); await page.waitForTimeout(500) }
    await openWith((d) => { d.clips[0].edit.trim = { start: 0.2, end: 39.6 } }); await board(0); await page.getByRole('radio', { name: 'Anywhere' }).click(); await page.waitForTimeout(400)
    const at = (await page.locator('.swap-shot').evaluateAll((e) => e.map((x) => x.getAttribute('aria-label')))).map((l) => { const m = l.match(/(\d+):(\d+\.\d)/); return +m[1] * 60 + +m[2] })
    ok('with 0.6 s of footage to spare, Anywhere shows no lookalike frames', at.length <= 2 && at.every((t, i) => !i || t - at[i - 1] >= 0.29), at.join(', '))
    const out = []
    for (const [w, h] of [[900, 600], [1024, 640], [1280, 700]]) {
      await openWith(() => {}, w, h); await tile(1).scrollIntoViewIfNeeded(); await board(1); const b = await page.locator('.swap-board').boundingBox(), v = await page.locator('.stage-wrap').boundingBox()
      const hidden = b.y < v.y + v.height && b.y + b.height > v.y && b.x < v.x + v.width && b.x + b.width > v.x
      if (w === 900) await shot('swap-small')
      if (b.x < 0 || b.y < 0 || b.x + b.width > w + 0.5 || b.y + b.height > h + 0.5) out.push(`${w}x${h} off the screen`)
      if (hidden) out.push(`${w}x${h} covers ${Math.round(100 * (Math.min(b.y + b.height, v.y + v.height) - Math.max(b.y, v.y)) / v.height)}% of the height of the video`)
    }
    ok('on a small window the board stays on screen', !out.some((x) => x.includes('off')), out.join('; ') || 'on screen, clear of the video')
    await openWith(() => {}); await tile(1).click({ button: 'right', position: { x: 40, y: 40 } }); await page.getByRole('menuitem', { name: 'Swap shot' }).focus(); await page.keyboard.press('Enter'); await page.locator('.swap-board').waitFor(); await page.waitForTimeout(400)
    const where = () => page.evaluate(() => document.activeElement?.className ?? ''), first = await where(), label = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label')), a0 = await label()
    await page.keyboard.press('ArrowRight'); const a1 = await label(); await page.keyboard.press('Enter'); await page.waitForTimeout(400); const pressed = await page.evaluate(() => document.activeElement?.getAttribute('aria-pressed'))
    await page.keyboard.press('Escape'); await page.waitForTimeout(300); const gone = !(await page.locator('.swap-board').count())
    ok('no mouse needed: the board opens on the shot in use, arrows move, Return picks, Esc closes', /swap-shot on/.test(first) && a1 !== a0 && !!a1 && pressed === 'true' && gone, JSON.stringify([first, a0, a1, pressed, gone]))
  })
  // Zoomed all the way out, a right-click often lands on the join between two clips, with no clip picked
  await step('Swap shot with no clip picked', async () => {
    await open(); await page.keyboard.press('Escape'); const j = await tile(1).boundingBox(); await page.mouse.click(j.x + 1, j.y + 4, { button: 'right' }); await page.waitForTimeout(300)
    const names = (await page.getByRole('menuitem').allInnerTexts()).map((x) => x.split('\n')[0]), picked = await page.locator('.ptl-clip.on').count(); await shot('swap-join')
    let opens = false; if (names.includes('Swap shot')) { await page.getByRole('menuitem', { name: 'Swap shot' }).click(); await page.locator('.swap-board').waitFor(); opens = true; await page.keyboard.press('Escape') }
    ok('Swap shot is there wherever Detach audio is, clip picked or not', names.includes('Detach audio') && opens, `${picked} picked: ${names.join(', ')}`)
  })
  // A long vlog zoomed all the way out: a white join button on every cut hid the clips, and took clicks meant for them
  await step('joins on a crowded timeline', async () => {
    await page?.close(); const d = doc(); d.layers = []; d.clips = Array.from({ length: 60 }, (_, i) => ({ id: `c${i}`, media: NAME, edit: edit(2 + (i % 30), 3.2 + (i % 30)), fit: 'blur', useTest: false, ...(i === 9 ? { transition: { kind: 'dissolve', duration: 0.4 } } : {}) }))
    fs.writeFileSync(FILE, JSON.stringify(d)); page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); await tile(59).waitFor(); await page.waitForTimeout(900)
    const seen = () => page.locator('.ptl-joint.clip').evaluateAll((l) => l.filter((e) => +getComputedStyle(e).opacity > 0.5).length)
    const b = await tile(30).boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + 60); await page.waitForTimeout(400); const far = await seen(); await shot('joins-far')
    await page.mouse.click(b.x + 1, b.y + 4); await page.waitForTimeout(200); const picked = await tile(30).evaluate((e) => e.classList.contains('on'))
    await page.keyboard.press('Escape'); for (let i = 0; i < 9 && (await tile(1).boundingBox())?.width < 60; i++) { await page.locator('[aria-label="Zoom timeline in"]').click(); await page.waitForTimeout(300) }
    const row = await page.locator('.ptl-clips').boundingBox(); await page.mouse.move(700, row.y + 60); await page.waitForTimeout(400); const close = await seen(), there = await page.locator('.ptl-joint.clip').count(); await shot('joins-close')
    ok('zoomed out, only real transitions show and a click picks the clip; zoomed in, every join shows', far === 1 && picked && close > 1 && close === there, `${b.width.toFixed(0)} px clips: ${far} joins showing, clip picked ${picked}; zoomed in ${close} of ${there}`)
  })
  // The same for the buttons on cuts inside a clip (a pause taken out): 18 px each, they lay over whole clips
  await step('cuts on a crowded timeline', async () => {
    await page?.close(); const d = doc(); d.layers = []; const cuts = Array.from({ length: 29 }, (_, i) => ({ id: `k${i}`, start: 3 + i, end: 3.5 + i }))
    d.clips = Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, media: NAME, edit: { ...edit(2, 32), cuts }, fit: 'blur', useTest: false }))
    fs.writeFileSync(FILE, JSON.stringify(d)); page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); await tile(0).waitFor(); await page.waitForTimeout(900)
    const marks = () => page.locator('.ptl-cut').evaluateAll((l) => l.filter((e) => +getComputedStyle(e).opacity > 0.5).length)
    const b = await tile(40).boundingBox(), far = await marks(); await page.mouse.click(b.x + b.width / 2, b.y + 44); await page.waitForTimeout(400)
    const picked = await page.locator('.ptl-clip.on').count(), card = await page.locator('.cut-card').count(); await shot('cuts-far')
    ok('zoomed out, a click on a cut-up clip picks it and opens no cut card', picked > 0 && card === 0 && far === 0, `${b.width.toFixed(0)} px pieces: ${picked} picked, ${card} cards, ${far} cut marks`)
    await page.keyboard.press('Escape'); for (let i = 0; i < 9 && (await tile(1).boundingBox())?.width < 60; i++) { await page.locator('[aria-label="Zoom timeline in"]').click(); await page.waitForTimeout(300) }
    const c = page.locator('.ptl-cut').first(); await c.click(); await page.getByRole('button', { name: 'Undo cut' }).waitFor({ timeout: 3000 }); await shot('cuts-close')
    ok('zoomed in, a cut can be opened again', (await marks()) > 0, `${await marks()} cut marks`)
  })
  // Claude's idea: a long project opened at 0:00, zoomed all the way out, every time
  await step('opens where you left it', async () => {
    await page?.close(); const d = doc(); d.layers = []; d.clips = Array.from({ length: 60 }, (_, i) => ({ id: `c${i}`, media: NAME, edit: edit(2 + (i % 30), 8 + (i % 30)), fit: 'blur', useTest: false }))
    fs.writeFileSync(FILE, JSON.stringify(d)); page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message))
    const visit = async () => { await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); await tile(0).waitFor(); await page.waitForTimeout(1200) }, look = async () => [await clock(), await page.locator('.ptl-clip').evaluateAll((l) => l.map((e) => e.getBoundingClientRect()).map((b) => [Math.round(b.left), Math.round(b.width)]).slice(0, 4).join(' '))]
    /* 29 Dec (Glass): a long project opens zoomed in, under a strip of all of it; Fit shows every clip */ await visit(); const fresh = await look(); await page.locator('button.fit').click(); await page.waitForTimeout(400); const first = await look(), all = await tile(40).boundingBox(); await page.mouse.click(all.x + all.width / 2, all.y + 40); for (let i = 0; i < 4; i++) { await page.locator('[aria-label="Zoom timeline in"]').click(); await page.waitForTimeout(250) } await page.keyboard.press('Escape'); await page.mouse.move(700, 200); await page.waitForTimeout(500)
    const left = await look(); await page.goto('about:blank'); await visit(); const back = await look(); await shot('left-off')
    await page.locator('button.fit').click(); await page.keyboard.press('Home'); await page.waitForTimeout(400); await page.goto('about:blank'); await visit(); const start = await look()
    ok('a long project opens where you left it, zoomed in as it was, and at the start if you left it there', first[0] === 0 && left[0] > 200 && near(back[0], left[0], 0.11) && back[1] === left[1] && start[0] === 0 && start[1] === fresh[1], JSON.stringify([left, back, start[0]]))
    ok('and nothing about it is saved in the project', JSON.stringify(JSON.parse(fs.readFileSync(FILE, 'utf8'))) === JSON.stringify(d), 'file unchanged')
  })
  // Claude's idea: mistakes nobody sees while editing, listed before exporting
  await step('a look before exporting', async () => {
    const load = async (d) => { await page?.close(); fs.writeFileSync(FILE, JSON.stringify(d)); page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message)); await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); await tile(0).waitFor(); await page.waitForTimeout(900); await page.locator('.export-btn').click(); await page.locator('.export-panel').waitFor() }
    const line = () => page.locator('.export-panel button[aria-expanded]', { hasText: 'to look at' })
    const clean = doc(); clean.layers = []; clean.clips = [{ id: 'a', media: NAME, edit: edit(0, 6), fit: 'blur', useTest: false }]; clean.edit = { overlays: [], sounds: [], music: [] }
    await load(clean); const quiet = await line().count()
    const d = structuredClone(clean); d.clips = [[0, 6], [10, 10.2], [20, 26]].map(([a, b], i) => ({ id: `c${i}`, media: NAME, edit: edit(a, b), fit: 'blur', useTest: false }))
    await load(d); const says = (await line().innerText()).trim(); await line().click(); const rows = await page.locator('.export-checks button').allInnerTexts(); await page.locator('.export-checks button').first().click(); await page.waitForTimeout(400)
    const at = await clock(), still = await page.locator('.export-panel').count(), go = await (async () => { await page.locator('.export-btn').click(); return page.locator('[data-export-youtube]').isEnabled() })()
    // with the mouse, Space still plays; with the keyboard, focus goes back to Export
    const onExport = () => page.evaluate(() => !!document.activeElement?.matches('.export-btn'))
    await load(d); await line().click(); await page.locator('.export-checks button').first().click(); await page.waitForTimeout(200); const mouse = await onExport()
    await load(d); await line().focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await page.waitForTimeout(300); const keys = await onExport(), there = await clock()
    ok('from the keyboard, focus goes back to Export; after a click it does not', !mouse && keys && near(there, 6, 0.11), JSON.stringify([mouse, keys, there]))
    ok('Export says what looks like a mistake, a click goes there, and it never stops the export', quiet === 0 && /^1 thing to look at\s+Show$/.test(says) && rows.length === 1 && /0:06/.test(rows[0]) && near(at, 6, 0.11) && still === 0 && go, JSON.stringify([quiet, says, rows, at, still, go]))
  })
  // B3 in the design rules: with "Reduce motion" on in macOS, nothing slides or grows; colours and fades stay
  await step('reduced motion', async () => {
    await open(); const moving = () => page.evaluate(() => {
      const calm = /^(opacity|color|background-color|border(-\w+)*-color|outline-color|box-shadow|fill|stroke|filter|none)$/, out = new Set()
      for (const e of document.querySelectorAll('*')) { const c = getComputedStyle(e), d = c.transitionDuration.split(',').map(parseFloat); c.transitionProperty.split(',').forEach((x, i) => { if (d[i % d.length] > 0.01 && !calm.test(x.trim())) out.add(`${e.className?.baseVal ?? e.className}: ${x.trim()}`) }) }
      return [...out]
    })
    const usual = (await moving()).length; await page.emulateMedia({ reducedMotion: 'reduce' }); await page.waitForTimeout(200); const calm = await moving()
    await tile(1).click({ button: 'right', position: { x: 12, y: 40 } }); const menu = await page.locator('.ctx-menu').first().evaluate((e) => [getComputedStyle(e).animationName, getComputedStyle(e).animationIterationCount]); await page.keyboard.press('Escape')
    const c = await tile(0).boundingBox(); await page.mouse.move(c.x + c.width - 2, c.y + 50); await page.mouse.down(); await page.mouse.move(c.x + c.width - 60, c.y + 50, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(300); const after = await tile(0).boundingBox()
    ok('with Reduce Motion on nothing slides, colours still fade, and trimming still works', usual > 0 && !calm.length && menu[0] === 'fade-in' && after.width < c.width - 30, `${usual} moving kinds usually, ${calm.length} with it on ${calm.slice(0, 3).join('; ')}, menu ${menu}, clip ${c.width.toFixed(0)} to ${after.width.toFixed(0)}`)
  })
  ok('no page errors', !errors.length, errors[0] ?? 'none')
} catch (e) { ok('ran to the end', false, String(e.message).split('\n').slice(0, 3).join(' | ')) } finally {
  await browser?.close(); vite?.kill()
  fs.rmSync(REC, { recursive: true, force: true })
  for (const dir of ['projects', 'outputs']) { const d = path.join(ROOT, dir); if (fs.existsSync(d)) for (const x of fs.readdirSync(d)) if (x.startsWith(NAME)) fs.rmSync(path.join(d, x), { recursive: true, force: true }) }
}
process.exit(bad ? 1 : 0)
