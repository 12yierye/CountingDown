// 预设主题页：缩略图渲染 / 套用立即写入全局外观
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const appRoot = path.resolve(__dirname, '..')
const outDir = path.join(appRoot, '.verify')
const userData = path.join(appRoot, '.probe-userdata-preset')
fs.mkdirSync(outDir, { recursive: true })
fs.mkdirSync(userData, { recursive: true })

const logFile = path.join(outDir, 'preset-page.log')
fs.writeFileSync(logFile, 'start ' + new Date().toISOString() + '\n')

const write = (line) => {
  const text = typeof line === 'string' ? line : JSON.stringify(line)
  try {
    fs.appendFileSync(logFile, text + '\n')
  } catch (error) {
    /* ignore */
  }
  try {
    process.stdout.write(text + '\n')
  } catch (error) {
    /* ignore */
  }
}

process.on('uncaughtException', (error) => write('MAIN_UNCAUGHT ' + (error && error.stack)))
app.setPath('userData', userData)
const main = require(path.join(appRoot, 'out/main/index.js'))
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function winByPage(page) {
  return (
    BrowserWindow.getAllWindows().find((win) => {
      try {
        return win.webContents.getURL().indexOf(page) >= 0
      } catch (error) {
        return false
      }
    }) || null
  )
}

async function evalIn(win, expression) {
  if (!win) return 'NO_WINDOW'
  try {
    return await win.webContents.executeJavaScript(expression)
  } catch (error) {
    return 'EVAL_FAIL ' + error
  }
}

async function jsonIn(win, expression) {
  const raw = await evalIn(win, `JSON.stringify(${expression})`)
  try {
    return JSON.parse(raw)
  } catch (error) {
    return { parseError: String(raw) }
  }
}

app.whenReady().then(async () => {
  await wait(4500)
  main.openSettingsWindow()
  await wait(3000)

  const win = winByPage('settings.html')
  write('window=' + Boolean(win))
  if (!win) return app.quit()

  await evalIn(win, `document.querySelector('[data-mode="settings"]').click()`)
  await wait(600)
  await evalIn(win, `document.querySelector('[data-nav="preset"]').click()`)
  await wait(1200)

  write(
    'presetPage=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({topbar:(document.querySelector('.settings-topbar__title')||{}).textContent||'',
             items: document.querySelectorAll('.preset-item').length,
             canvases: document.querySelectorAll('.preset-canvas').length,
             names: [].slice.call(document.querySelectorAll('.preset-footer__name')).map(function(n){return n.textContent.trim()}).slice(0,8)})`
        )
      )
  )

  // 先把外观按回一个已知基线：上一轮可能已经套过同一个预设，否则「有没有变化」无从判断
  await evalIn(
    win,
    `window.cd.updateConfig({appearance:{background:{color:'#101010',radius:4},count:{fontSize:64}}}).then(function(){return 'ok'})`
  )
  await wait(700)

  // 取当前全局外观
  const READ_APPEARANCE = `window.cd.getConfig().then(function(c){return JSON.stringify({color:c.appearance.background.color, radius:c.appearance.background.radius, font:c.appearance.count.fontSize})})`
  const before = JSON.parse(await evalIn(win, READ_APPEARANCE))
  write('before=' + JSON.stringify(before))

  // 点第一个预设的「使用」
  const applied = await evalIn(
    win,
    `(function(){var items=[].slice.call(document.querySelectorAll('.preset-item'));
      if(items.length<2)return 'too-few';
      var target=items[1];
      var name=(target.querySelector('.preset-footer__name')||{}).textContent||'';
      var bs=[].slice.call(target.querySelectorAll('button'));
      var hit=bs.filter(function(b){return /使用|Apply/.test(b.textContent)})[0];
      if(!hit)return 'no-apply:'+bs.map(function(b){return b.textContent.trim()}).join('|');
      hit.click();return 'ok:'+name.trim()})()`
  )
  await wait(1200)
  const after = JSON.parse(await evalIn(win, READ_APPEARANCE))
  write(
    'applied=' +
      JSON.stringify({ clicked: applied, after, changed: JSON.stringify(before) !== JSON.stringify(after) })
  )

  write('done')
  app.quit()
})
