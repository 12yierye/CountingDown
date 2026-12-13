// 外观页：可达性 / 控件规模 / 「完整参数」展开与收起
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const appRoot = path.resolve(__dirname, '..')
const outDir = path.join(appRoot, '.verify')
const userData = path.join(appRoot, '.probe-userdata-appearance')
fs.mkdirSync(outDir, { recursive: true })
fs.mkdirSync(userData, { recursive: true })

const logFile = path.join(outDir, 'appearance-page.log')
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

const counts = `({topbar:(document.querySelector('.settings-topbar__title')||{}).textContent||'',
  sections: document.querySelectorAll('.cd-section').length,
  rows: document.querySelectorAll('.field-row').length,
  sliders: document.querySelectorAll('.el-slider').length,
  colors: document.querySelectorAll('.color-field').length,
  numbers: document.querySelectorAll('.el-input-number').length,
  textRows: document.querySelectorAll('.row').length})`

const clickText = (selector, text) =>
  `(function(){var bs=[].slice.call(document.querySelectorAll('${selector}'));
    var hit=bs.filter(function(b){return b.textContent.trim()==='${text}'})[0];
    if(!hit)return 'missing';hit.click();return 'ok'})()`

app.whenReady().then(async () => {
  await wait(4500)
  main.openSettingsWindow()
  await wait(3000)

  const win = winByPage('settings.html')
  write('window=' + Boolean(win))
  if (!win) return app.quit()

  await evalIn(win, `document.querySelector('[data-mode="settings"]').click()`)
  await wait(600)
  await evalIn(win, `document.querySelector('[data-nav="appearance"]').click()`)
  await wait(900)
  write('appearance=' + JSON.stringify(await jsonIn(win, counts)))

  // 四段文字样式默认只给字号与颜色，字重/字距/透明度藏在「完整参数」后面
  const before = await jsonIn(win, counts)
  const toggled = await evalIn(win, clickText('.cd-section .el-button', '完整参数'))
  await wait(600)
  const expanded = await jsonIn(win, counts)
  const collapsed = await evalIn(win, clickText('.cd-section .el-button', '精简参数'))
  await wait(600)
  const restored = await jsonIn(win, counts)
  write(
    'advanced=' +
      JSON.stringify({
        toggled,
        beforeRows: before.rows,
        expandedRows: expanded.rows,
        beforeTextRows: before.textRows,
        expandedTextRows: expanded.textRows,
        grew: expanded.textRows > before.textRows,
        collapsed,
        restoredTextRows: restored.textRows,
        back: restored.textRows === before.textRows
      })
  )

  write('done')
  app.quit()
})
