// 双模式导航：左上角切换器 / data-nav 集合 / 搜索过滤 / 关于在导航末尾 / 切换后落点
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const appRoot = path.resolve(__dirname, '..')
const outDir = path.join(appRoot, '.verify')
const userData = path.join(appRoot, '.probe-userdata-nav')
fs.mkdirSync(outDir, { recursive: true })
fs.mkdirSync(userData, { recursive: true })

const logFile = path.join(outDir, 'nav.log')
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

const clickNav = (id) =>
  `(function(){var b=document.querySelector('[data-nav="${id}"]');if(!b)return 'missing';b.click();return 'ok'})()`

const clickMode = (mode) =>
  `(function(){var b=document.querySelector('[data-mode="${mode}"]');if(!b)return 'missing';b.click();return 'ok'})()`

const state = () =>
  `({topbar:(document.querySelector('.settings-topbar__title')||{}).textContent||'',
     modeOn:(document.querySelector('.settings-switch__seg-btn.is-on')||{}).textContent||'',
     hasSwitcher: !!document.querySelector('.settings-switch'),
     hasOldBrand: !!document.querySelector('.settings-brand'),
     hasFooter: !!document.querySelector('.settings-side__footer'),
     navs: [].slice.call(document.querySelectorAll('.settings-nav__item[data-nav]')).map(function(b){return b.getAttribute('data-nav')}),
     hasSearch: !!document.querySelector('.settings-search'),
     hasTail: !!document.querySelector('.settings-nav__tail'),
     title: document.title})`

app.whenReady().then(async () => {
  await wait(4500)
  main.openSettingsWindow()
  await wait(3000)

  const win = winByPage('settings.html')
  write('window=' + Boolean(win))
  if (!win) return app.quit()

  // 1) 落地页是总览；左上角是切换器，旧的品牌块与页脚都不在了
  write('landing=' + JSON.stringify(await jsonIn(win, state())))

  // 2) 全部倒数日
  await evalIn(win, clickNav('list'))
  await wait(600)
  write('list=' + JSON.stringify(await jsonIn(win, state())))

  // 3) 左上角切到设置
  await evalIn(win, clickMode('settings'))
  await wait(700)
  write('settings=' + JSON.stringify(await jsonIn(win, state())))

  // 4) 搜索只过滤设置项；关于在导航末尾、不参与过滤
  await evalIn(
    win,
    `(function(){var el=document.querySelector('.settings-search input');if(!el)return 'missing';
      var setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
      setter.call(el,'快捷键');el.dispatchEvent(new Event('input',{bubbles:true}));return 'ok'})()`
  )
  await wait(500)
  write(
    'search=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({navs: [].slice.call(document.querySelectorAll('.settings-nav__item[data-nav]')).map(function(b){return b.getAttribute('data-nav')}),
             tail: !!document.querySelector('.settings-nav__tail')})`
        )
      )
  )

  // 5) 左上角切回总览：段控件写的是「总览」，落点就应该是总览
  await evalIn(win, clickMode('main'))
  await wait(700)
  write('back=' + JSON.stringify(await jsonIn(win, state())))

  // 6) 关于在主界面导航末尾（不是设置里）
  await evalIn(win, clickNav('about'))
  await wait(700)
  write('about=' + JSON.stringify(await jsonIn(win, state())))

  // 7) 再进设置：记得上次停留的设置页（不是关于）
  await evalIn(win, clickMode('settings'))
  await wait(700)
  write('reenter=' + JSON.stringify(await jsonIn(win, state())))

  write('done')
  app.quit()
})
