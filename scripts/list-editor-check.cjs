// 全部倒数日 + 单项编辑：行渲染 / 打开编辑页 / 改名保存落盘 / 返回列表 / 新建后放弃即删除
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const appRoot = path.resolve(__dirname, '..')
const outDir = path.join(appRoot, '.verify')
const userData = path.join(appRoot, '.probe-userdata-listeditor')
fs.mkdirSync(outDir, { recursive: true })
fs.mkdirSync(userData, { recursive: true })

const logFile = path.join(outDir, 'list-editor.log')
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

/** 等条件成立而不是等固定毫秒：新建的项要经过一次 IPC 往返，固定 900ms 会偶发踩在重渲染中间态 */
async function waitFor(win, expression, timeout = 4000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (await evalIn(win, expression)) return true
    await new Promise((resolve) => setTimeout(resolve, 120))
  }
  return false
}

const SEED = [
  {
    id: 'le_a',
    name: '元旦',
    enabled: true,
    target: { mode: 'annual', date: '2027-01-01T00:00', month: 1, day: 1 },
    text: { hint: '', futureText: '', todayText: '', pastText: '', unit: '' }
  },
  {
    id: 'le_b',
    name: '毕业纪念',
    enabled: true,
    target: { mode: 'once', date: '2027-06-30T00:00', month: 6, day: 30 },
    text: { hint: '', futureText: '', todayText: '', pastText: '', unit: '' }
  }
]

app.whenReady().then(async () => {
  await wait(4500)
  main.openSettingsWindow()
  await wait(3000)

  const win = winByPage('settings.html')
  write('window=' + Boolean(win))
  if (!win) return app.quit()

  await evalIn(
    win,
    `window.cd.updateConfig(${JSON.stringify({ countdowns: SEED, activeId: 'le_a' })}).then(function(){return 'ok'})`
  )
  await wait(900)

  await evalIn(win, `document.querySelector('[data-nav="list"]').click()`)
  await wait(800)
  write(
    'list=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({topbar:(document.querySelector('.settings-topbar__title')||{}).textContent||'',
             rows: document.querySelectorAll('.cd-row').length,
             names: [].slice.call(document.querySelectorAll('.cd-row__name')).map(function(n){return n.textContent.trim()})})`
        )
      )
  )

  // 打开第一行编辑页
  await evalIn(win, `document.querySelector('.cd-row__main').click()`)
  await waitFor(win, `!!document.querySelector('.editor-sticky')`)
  write(
    'editor=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({sticky: !!document.querySelector('.editor-sticky'),
             form: !!document.querySelector('.editor-form'),
             saveBtn: !!document.querySelector('.editor-head__save'),
             nameValue: (document.querySelector('.editor-form input')||{}).value||''})`
        )
      )
  )

  // 改名 → 保存（保存不返回列表）
  await evalIn(
    win,
    `(function(){var el=document.querySelector('.editor-form input');
      var setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
      setter.call(el,'改名验证');el.dispatchEvent(new Event('input',{bubbles:true}));return 'ok'})()`
  )
  await wait(400)
  await evalIn(win, `document.querySelector('.editor-head__save').click()`)
  await wait(1200)
  write(
    'saved=' +
      JSON.stringify({
        stillEditing: await evalIn(win, `!!document.querySelector('.editor-sticky')`),
        config: JSON.parse(
          await evalIn(
            win,
            `window.cd.getConfig().then(function(c){return JSON.stringify(c.countdowns.map(function(i){return i.name}))})`
          )
        )
      })
  )

  // 返回列表
  await evalIn(win, `document.querySelector('.editor-head .el-button').click()`)
  await wait(800)
  write(
    'backToList=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({rows: document.querySelectorAll('.cd-row').length,
             editing: !!document.querySelector('.editor-sticky'),
             names: [].slice.call(document.querySelectorAll('.cd-row__name')).map(function(n){return n.textContent.trim()})})`
        )
      )
  )

  // 新建 → 放弃 → 空白项不应残留
  await evalIn(
    win,
    `(function(){var bs=[].slice.call(document.querySelectorAll('.panel-card__header .el-button'));
      var hit=bs.filter(function(b){return /新建/.test(b.textContent)})[0];if(hit)hit.click();return hit?'ok':'missing'})()`
  )
  await waitFor(win, `!!document.querySelector('.editor-sticky')`)
  write(
    'afterNew=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({editing: !!document.querySelector('.editor-sticky'),
             rows: document.querySelectorAll('.cd-row').length})`
        )
      )
  )
  await evalIn(win, `document.querySelector('.editor-head .el-button').click()`)
  await waitFor(win, `!document.querySelector('.editor-sticky')`)
  // 空项没有改动，直接返回列表；若有确认框则点「放弃修改」
  await evalIn(
    win,
    `(function(){var b=document.querySelector('.el-message-box__btns .el-button--primary');if(b){b.click();return 'confirmed'}return 'no-dialog'})()`
  )
  await wait(900)
  write(
    'newThenDiscard=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({rows: document.querySelectorAll('.cd-row').length,
             editing: !!document.querySelector('.editor-sticky')})`
        )
      )
  )
  write(
    'disk=' +
      JSON.stringify(
        JSON.parse(
          await evalIn(
            win,
            `window.cd.getConfig().then(function(c){return JSON.stringify({count:c.countdowns.length, names:c.countdowns.map(function(i){return i.name})})})`
          )
        )
      )
  )

  write('done')
  app.quit()
})
