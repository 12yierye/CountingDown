// 总览与双模式验证：落地页 / data-nav / 网格块 / 编辑态 / 缩放 / 增删 / 拖拽 / 格式 / 导入导出 / 模式切换 / 状态真值
const { app, BrowserWindow, dialog } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const appRoot = path.resolve(__dirname, '..')
const outDir = path.join(appRoot, '.verify')
const userData = path.join(appRoot, '.probe-userdata-overview')
fs.mkdirSync(outDir, { recursive: true })
fs.mkdirSync(userData, { recursive: true })

/**
 * 导出/导入走的是原生对话框，无人值守下点不掉。
 * 在同一个进程里直接把 dialog 的两个方法替掉 —— 只影响本脚本，不改产品代码。
 */
const exportPath = path.join(outDir, 'overview-layout-export.json')
const importPath = path.join(outDir, 'overview-layout-import.json')
dialog.showSaveDialog = async () => ({ canceled: false, filePath: exportPath })
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [importPath] })

const logFile = path.join(outDir, 'overview.log')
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

/**
 * 按渲染入口区分窗口，不再靠标题。
 * 主界面模式下窗口标题就是「倒数日」，和组件窗口同名 —— 用标题找会拿错。
 */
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

/**
 * 读块的渲染态（行内 style）而不是 localStorage：
 * 后者有 250ms 防抖，交互刚结束可能还没落盘，断言会假阴性。
 */
let styleOfImpl = null
const styleOf = (id) =>
  jsonIn(
    windowRef,
    `(function(){var c=document.querySelector('[data-block="${id}"]');
      if(!c)return null;
      return {left:c.style.left,top:c.style.top,width:c.style.width,height:c.style.height}})()`
  )

let windowRef = null

const SEED = [
  {
    id: 'ov_a',
    name: '元旦',
    enabled: true,
    target: { mode: 'annual', date: '2027-01-01T00:00', month: 1, day: 1 },
    text: { hint: '', futureText: '', todayText: '', pastText: '', unit: '' }
  },
  {
    id: 'ov_b',
    name: '毕业纪念',
    enabled: true,
    target: { mode: 'once', date: '2027-06-30T00:00', month: 6, day: 30 },
    text: { hint: '', futureText: '', todayText: '', pastText: '', unit: '' }
  },
  {
    id: 'ov_c',
    name: '已过的那天',
    enabled: true,
    target: { mode: 'once', date: '2024-03-01T00:00', month: 3, day: 1 },
    text: { hint: '', futureText: '', todayText: '', pastText: '', unit: '' }
  }
]

app.whenReady().then(async () => {
  await wait(4500)

  main.openSettingsWindow()
  await wait(3000)

  const win = winByPage('settings.html')
  windowRef = win
  write('settings window found=' + Boolean(win))
  if (!win) return app.quit()

  // 布局存在 localStorage 里，会跨运行残留；先清掉再重载，落地断言才确定
  await evalIn(win, `localStorage.removeItem('cd.overview.layout')`)
  win.webContents.reload()
  await wait(2500)

  // 预置三条数据（一条未来、一条更远、一条已过去）
  await evalIn(
    win,
    `window.cd.updateConfig(${JSON.stringify({ countdowns: SEED, activeId: 'ov_a' })}).then(function(){return 'ok'})`
  )
  await wait(1200)

  // 1) 落地页与标题
  write(
    'landing=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({
            title: document.title,
            winTitle: ${JSON.stringify(win.getTitle())},
            activeNav: (document.querySelector('.settings-nav__item.is-active')||{}).textContent||'',
            topbar: (document.querySelector('.settings-topbar__title')||{}).textContent||'',
            navCount: document.querySelectorAll('[data-nav]').length,
            blocks: [].slice.call(document.querySelectorAll('[data-block]')).map(function(b){return b.getAttribute('data-block')}),
            mainNav: [].slice.call(document.querySelectorAll('.settings-nav__item[data-nav]')).map(function(b){return b.getAttribute('data-nav')}),
            toolbarInTopbar: !!document.querySelector('.settings-topbar__actions #ov-toolbar-slot .el-button'),
            hasBack: !!document.querySelector('[data-mode="main"]')
          })`
        )
      )
  )

  // 9) 窗口缩放：块用列号定位，换宽度后不该重叠、不该溢出网格
  await evalIn(win, `document.querySelector('[data-nav="overview"]').click()`)
  await wait(600)
  const geometry = []
  for (const width of [1200, 1040, 960]) {
    win.setSize(width, 760)
    // 等窗口真的换了宽度再量。某些桌面环境（远程会话 / 固定分辨率）会拒绝程序化改窗口尺寸，
    // 这时只量当前这一档，并显式记下来 —— 免得三档量成同一个宽度还以为通过了
    for (let i = 0; i < 20 && win.getBounds().width !== width; i += 1) await wait(100)
    if (win.getBounds().width !== width) {
      geometry.push({ width, skipped: true, winW: win.getBounds().width, reason: 'resize-refused' })
      break
    }
    await wait(400)
    geometry.push(
      await jsonIn(
        win,
        `(function(){
          var grid=document.querySelector('.ov-grid');
          var gr=grid.getBoundingClientRect();
          var cells=[].slice.call(document.querySelectorAll('.ov-grid__cell'));
          var rects=cells.map(function(c){return {id:c.getAttribute('data-block'),r:c.getBoundingClientRect()}});
          var overlaps=0;
          for(var i=0;i<rects.length;i++){
            for(var j=i+1;j<rects.length;j++){
              var a=rects[i].r,b=rects[j].r;
              if(a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1)overlaps++;
            }
          }
          // 列宽是除出来的小数，右边缘天然有亚像素误差；这里报出最大溢出量而不是只数个数
          var over=0;
          rects.forEach(function(x){
            over=Math.max(over, x.r.right-gr.right, gr.left-x.r.left);
          });
          return {width:${width}, winW: ${win.getBounds().width}, gridW: Math.round(gr.width), cells: rects.length, overlaps: overlaps,
                  overPx: Math.round(over*10)/10,
                  firstLeft: rects.length?Math.round(rects[0].r.left-gr.left):-1};
        })()`
      )
    )
  }
  write('geometry=' + JSON.stringify(geometry))

  // 2) 状态卡：可见性必须来自主进程真值
  await evalIn(win, `window.cd.setWidgetVisible(false).then(function(){return 'ok'})`)
  await wait(2600)
  write(
    'statusAfterHide=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({chip: (document.querySelector('.ov-chip.is-off')||{}).textContent||'',
             on: !!document.querySelector('.ov-chip.is-on'),
             days: (document.querySelector('.ov-status__days strong')||{}).textContent||'',
             date: (document.querySelector('.ov-status__date')||{}).textContent||''})`
        )
      )
  )
  await evalIn(win, `window.cd.setWidgetVisible(true).then(function(){return 'ok'})`)
  await wait(2600)
  write(
    'statusAfterShow=' +
      JSON.stringify(
        await jsonIn(win, `({on: !!document.querySelector('.ov-chip.is-on')})`)
      )
  )

  // 3) 编辑态：把手 / 移除 / 添加 / 网格底纹
  // 进出编辑态前后各量一次内容总高：两者必须一模一样，否则就是「一编辑就冒出滚动条」。
  // 量之前先把过渡/动画关掉 —— 窗口不在前台时 Chromium 会冻结它们，抓到的是首帧，
  // 网格高度会停在视图态的值上，断言就成了假阳性。
  await win.webContents.insertCSS(
    '*, *::before, *::after { animation: none !important; transition: none !important; }'
  ).then((key) => {
    // 后面要验浮层动画，届时得把这层「冻结」撤掉
    global.__noMotionCss = key
  })
  const flowOf = () =>
    jsonIn(
      win,
      `(function(){var c=document.querySelector('.settings-content');
        var ov=document.querySelector('.ov');
        var g=document.querySelector('.ov-grid');
        if(!c||!ov||!g)return null;
        var cs=getComputedStyle(g);
        return {scrollH:c.scrollHeight, clientH:c.clientHeight,
                hasBar:c.scrollHeight>c.clientHeight,
                ovH:Math.round(ov.getBoundingClientRect().height*10)/10,
                gridH:Math.round(g.getBoundingClientRect().height*10)/10,
                gridMarginBottom:cs.marginBottom}})()`
    )
  // 编辑前后各记一次块的 inline 几何：编辑态不允许改变任何尺寸（以前内缩 3px + 外圈 6px 留白）
  const boxesOf = () =>
    jsonIn(
      win,
      `[].slice.call(document.querySelectorAll('[data-block]')).map(function(c){
        return {id:c.getAttribute('data-block'),left:c.style.left,top:c.style.top,
                w:c.style.width,h:c.style.height}})`
    )
  // 先等 ResizeObserver 回填：窗口不在前台时它的回调会被节流，CSS 变量里的列宽
  // 可能还停在上一个窗口宽度。只等盒子宽度稳定不够（盒子早就变了，变量还没跟上），
  // 必须等到「--ov-col」与盒子实际宽度算出的列宽一致，否则会量到两套坐标系。
  for (let i = 0; i < 40; i += 1) {
    const settled = await evalIn(
      win,
      `(function(){
        var g=document.querySelector('.ov-grid');
        if(!g)return 0;
        var cs=getComputedStyle(g);
        var col=parseFloat(cs.getPropertyValue('--ov-col'))||0;
        var gap=parseFloat(cs.getPropertyValue('--ov-gap'))||0;
        var w=g.getBoundingClientRect().width;
        if(!w||!gap)return 0;
        return Math.abs(col-(w-gap*11)/12)<0.05 ? 1 : 0})()`
    )
    if (settled) break
    await wait(150)
  }
  const flowBeforeEdit = await flowOf()
  const boxesBeforeEdit = await boxesOf()
  await evalIn(win, `document.querySelector('#ov-toolbar-slot .el-button').click()`)
  await wait(600)
  const flowInEdit = await flowOf()
  const boxesInEdit = await boxesOf()
  write(
    'scrollEdit=' +
      JSON.stringify({
        before: flowBeforeEdit,
        inEdit: flowInEdit,
        // 内容总高（.ov 的流高度）必须相等：这是「滚动条状态不变」的充要条件
        flowSame: !!(flowBeforeEdit && flowInEdit && flowBeforeEdit.ovH === flowInEdit.ovH),
        barSame: !!(flowBeforeEdit && flowInEdit && flowBeforeEdit.hasBar === flowInEdit.hasBar)
      })
  )
  write(
    'editInset=' +
      JSON.stringify({
        before: boxesBeforeEdit,
        after: boxesInEdit,
        // 编辑态只内缩 2px（不重排）：逐块 left/top +2、w/h -4，id 与顺序不变
        inset2:
          boxesBeforeEdit.length > 0 &&
          boxesBeforeEdit.length === boxesInEdit.length &&
          boxesBeforeEdit.every((box, i) => {
            const other = boxesInEdit[i] || {}
            const d = (key) =>
              Math.round((parseFloat(other[key]) - parseFloat(box[key])) * 100) / 100
            return (
              box.id === other.id &&
              d('left') === 2 &&
              d('top') === 2 &&
              d('w') === -4 &&
              d('h') === -4
            )
          })
      })
  )
  write(
    'editMode=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({tipTooltip: !!document.querySelector('.ov-tip'),
             canvas: !!document.querySelector('.ov-canvas'),
             canvasLines: document.querySelectorAll('.ov-canvas__lines line').length,
             board: !!document.querySelector('.ov-board'),
             grips: document.querySelectorAll('.ov-block__grip').length,
             handles: document.querySelectorAll('.ov-block__resize').length,
             tools: document.querySelectorAll('.ov-block__tool').length,
             gridEditing: !!document.querySelector('.ov-grid.is-editing')})`
        )
      )
  )
  write(
    'canvas=' +
      JSON.stringify(
        await jsonIn(
          win,
          `(function(){
            var content=document.querySelector('.settings-content');
            var canvas=document.querySelector('.ov-canvas');
            var grid=document.querySelector('.ov-grid');
            if(!content||!canvas||!grid)return {error:'missing'};
            var cr=content.getBoundingClientRect();
            var vr=canvas.getBoundingClientRect();
            var gr=grid.getBoundingClientRect();
            var cs=getComputedStyle(grid);
            var stepX=parseFloat(cs.getPropertyValue('--ov-step-x'))||0;
            var stepY=parseFloat(cs.getPropertyValue('--ov-step-y'))||0;
            var gap=parseFloat(cs.getPropertyValue('--ov-gap'))||0;
            var gridX=gr.left-cr.left;
            var gridY=gr.top-cr.top+content.scrollTop;
            var lines=[].slice.call(document.querySelectorAll('.ov-canvas__lines line')).map(function(l){
              return {x1:+l.getAttribute('x1'),y1:+l.getAttribute('y1'),
                      x2:+l.getAttribute('x2'),y2:+l.getAttribute('y2')};
            });
            var v=lines.filter(function(l){return Math.abs(l.x1-l.x2)<0.01;});
            var h=lines.filter(function(l){return Math.abs(l.y1-l.y2)<0.01;});
            var near=function(u,w){return Math.abs(u-w)<0.75};
            // 网格线必须落在容器之间的正中间：x = gridX + k*stepX - gap/2
            var vOk=v.every(function(l){
              var k=(l.x1-gridX+gap/2)/stepX;
              return Math.abs(k-Math.round(k))<0.02;
            });
            // 横线同理：y = gridY + r*stepY - gap/2
            var hOk=h.every(function(l){
              var k=(l.y1-gridY+gap/2)/stepY;
              return Math.abs(k-Math.round(k))<0.02;
            });
            // 竖线纵贯整张画布、横线横贯整张画布
            var spans=v.every(function(l){return near(l.y1,0)&&near(l.y2,vr.height);}) &&
                      h.every(function(l){return near(l.x1,0)&&near(l.x2,vr.width);});
            return {contentW:content.clientWidth, contentH:content.scrollHeight,
                    canvasW:Math.round(vr.width), canvasH:Math.round(vr.height),
                    scrollTop:content.scrollTop,
                    coversWidth:Math.abs(vr.width-content.clientWidth)<1,
                    coversHeight:vr.height>=content.scrollHeight-1,
                    pinned:Math.abs((vr.top-cr.top)+content.scrollTop)<1 &&
                           Math.abs(vr.left-cr.left)<1,
                    vCount:v.length, hCount:h.length,
                    vAligned:vOk, hAligned:hOk, spans:spans,
                    vFirst: v.length?Math.round(v[0].x1):null,
                    hFirst: h.length?Math.round(h[0].y1):null,
                    gridX:Math.round(gridX), gridY:Math.round(gridY),
                    stepX:Math.round(stepX*100)/100, stepY:stepY};
          })()`
        )
      )
  )

  // 3a) 网格线全部落在容器之间的正中间（列/行边界的缝隙中心），不再有单独的缝线/分区线
  for (let i = 0; i < 25; i += 1) {
    const ready = await evalIn(
      win,
      `(function(){var g=document.querySelector('.ov-grid');
        if(!g)return 0;
        var cs=getComputedStyle(g);
        var stepX=parseFloat(cs.getPropertyValue('--ov-step-x'))||0;
        var lines=document.querySelectorAll('.ov-canvas__lines line').length;
        return (stepX>0 && lines>0) ? 1 : 0})()`
    )
    if (ready) break
    await wait(120)
  }
  await wait(250)
  write(
    'gridCenter=' +
      JSON.stringify(
        await jsonIn(
          win,
          `(function(){
            var content=document.querySelector('.settings-content');
            var grid=document.querySelector('.ov-grid');
            if(!content||!grid)return {error:'missing'};
            var cr=content.getBoundingClientRect();
            var gr=grid.getBoundingClientRect();
            var cs=getComputedStyle(grid);
            var gap=parseFloat(cs.getPropertyValue('--ov-gap'))||0;
            var stepX=parseFloat(cs.getPropertyValue('--ov-step-x'))||0;
            var stepY=parseFloat(cs.getPropertyValue('--ov-step-y'))||0;
            var gridX=gr.left-cr.left;
            var gridY=gr.top-cr.top+content.scrollTop;
            var half=gap/2;
            var vLines=[], hLines=[];
            [].slice.call(document.querySelectorAll('.ov-canvas__lines line')).forEach(function(l){
              var x1=+l.getAttribute('x1'), y1=+l.getAttribute('y1'),
                  x2=+l.getAttribute('x2'), y2=+l.getAttribute('y2');
              if(Math.abs(x1-x2)<0.01)vLines.push(x1); else hLines.push(y1);
            });
            var near=function(u,v){return Math.abs(u-v)<0.75};
            // 线在容器之间正中间：(线坐标 + gap/2 - 网格原点) 必须是步距的整数倍
            var centeredV=vLines.every(function(x){
              var k=(x-gridX+half)/stepX; return Math.abs(k-Math.round(k))<0.02;});
            var centeredH=hLines.every(function(y){
              var k=(y-gridY+half)/stepY; return Math.abs(k-Math.round(k))<0.02;});
            // 每个容器到最近网格线的左右/上下距离必须相等，且至少半个缝宽（不贴线）
            var blocks=[].slice.call(document.querySelectorAll('[data-block]')).map(function(c){
              var left=gridX+parseFloat(c.style.left), right=left+parseFloat(c.style.width);
              var top=gridY+parseFloat(c.style.top), bottom=top+parseFloat(c.style.height);
              var dist=function(pos,list){
                var best=1e9; list.forEach(function(v){best=Math.min(best,Math.abs(pos-v))}); return best;
              };
              var dl=dist(left,vLines), dr=dist(right,vLines);
              var dt=dist(top,hLines), db=dist(bottom,hLines);
              return {id:c.getAttribute('data-block'),
                      left:Math.round(dl*100)/100, right:Math.round(dr*100)/100,
                      top:Math.round(dt*100)/100, bottom:Math.round(db*100)/100,
                      equal:near(dl,dr)&&near(dt,db),
                      clear:Math.min(dl,dr,dt,db)>=half-0.01};
            });
            return {gap:gap, half:half, vCount:vLines.length, hCount:hLines.length,
                    centeredV:centeredV, centeredH:centeredH,
                    seamLayerGone: !document.querySelector('.ov-lines'),
                    blocks:blocks,
                    allClear: blocks.length>0 && blocks.every(function(b){return b.equal&&b.clear;}),
                    vX: vLines.map(function(x){return Math.round(x*100)/100;}),
                    hY: hLines.map(function(y){return Math.round(y*100)/100;})};
          })()`
        )
      )
  )

  // 3b) 增删块：添加「统计」→ 4 块；再移除 → 回到 3 块
  // 同时验证滚动条动态计算：加块超出视口才出滚动条，删掉后必须立刻消失（不能被画布高度顶住）
  const scrollSnap = () =>
    jsonIn(
      win,
      `(function(){
        var c=document.querySelector('.settings-content');
        var g=document.querySelector('.ov-grid');
        var canvas=document.querySelector('.ov-canvas');
        return {scrollH:c.scrollHeight, clientH:c.clientHeight,
                hasBar:c.scrollHeight>c.clientHeight,
                scrollTop:c.scrollTop,
                gridH:Math.round(g.getBoundingClientRect().height),
                canvasH:canvas?Math.round(canvas.getBoundingClientRect().height):null,
                blocks:document.querySelectorAll('[data-block]').length};
      })()`
    )
  const scrollBeforeAdd = await scrollSnap()
  await evalIn(
    win,
    `(function(){var bs=[].slice.call(document.querySelectorAll('#ov-toolbar-slot .el-button'));
      var hit=bs.filter(function(b){return b.textContent.trim()==='添加块'})[0];if(hit)hit.click();return hit?'ok':'missing'})()`
  )
  await wait(400)
  await evalIn(
    win,
    `(function(){var rows=[].slice.call(document.querySelectorAll('.ov-add .ov-pop__row'));
      var hit=rows.filter(function(b){return b.textContent.trim()==='统计'})[0];if(hit)hit.click();return hit?'ok':'missing'})()`
  )
  await wait(600)
  const afterAdd = await jsonIn(
    win,
    `[].slice.call(document.querySelectorAll('[data-block]')).map(function(b){return b.getAttribute('data-block')})`
  )
  const scrollAfterAdd = await scrollSnap()
  await evalIn(
    win,
    `(function(){var t=document.querySelector('[data-block="stats"] .ov-block__tool.is-danger');if(t)t.click();return t?'ok':'missing'})()`
  )
  await wait(600)
  const afterRemove = await jsonIn(
    win,
    `[].slice.call(document.querySelectorAll('[data-block]')).map(function(b){return b.getAttribute('data-block')})`
  )
  const scrollAfterRemove = await scrollSnap()
  write('addRemove blocks=' + JSON.stringify({ afterAdd, afterRemove }))
  write(
    'scrollDynamic=' +
      JSON.stringify({
        beforeAdd: scrollBeforeAdd,
        afterAdd: scrollAfterAdd,
        afterRemove: scrollAfterRemove,
        barAppeared: scrollBeforeAdd.hasBar === false && scrollAfterAdd.hasBar === true,
        barGone: scrollAfterRemove.hasBar === false &&
                 scrollAfterRemove.scrollTop === 0 &&
                 scrollAfterRemove.canvasH === scrollAfterRemove.clientH
      })
  )

  // 4) Alt + 方向键换位：list 块右移一格
  const before = await styleOf('list')
  const dispatch = await evalIn(
    win,
    `(function(){var b=document.querySelector('[data-block="list"]');
      if(!b)return 'missing';
      b.focus();
      var ev=new KeyboardEvent('keydown',{key:'ArrowRight',altKey:true,bubbles:true,cancelable:true});
      b.dispatchEvent(ev);
      return 'ok:'+(document.activeElement&&document.activeElement.getAttribute('data-block'))})()`
  )
  write('nudgeDispatch=' + dispatch)
  await wait(900)
  const after = await styleOf('list')
  write('nudge list ' + JSON.stringify(before) + ' -> ' + JSON.stringify(after))

  // 5) 块齿轮：日期样式改短横线 —— 块内变、桌面卡片不变
  await evalIn(
    win,
    `(function(){var b=document.querySelector('[data-block="list"] .ov-block__tool');b.click();return 'ok'})()`
  )
  await wait(500)
  write(
    'popover=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({open: !!document.querySelector('.ov-format'),
             segs: document.querySelectorAll('.ov-format .ov-seg').length,
             titles: [].slice.call(document.querySelectorAll('.ov-format .ov-pop__title')).map(function(n){return n.textContent.trim()})})`
        )
      )
  )
  const dateBefore = await evalIn(
    win,
    `(document.querySelector('[data-block="list"] .ov-list__date')||{}).textContent||''`
  )
  await evalIn(
    win,
    `(function(){var bs=[].slice.call(document.querySelectorAll('.ov-format .ov-seg button'));
      var hit=bs.filter(function(b){return b.textContent.trim()==='短横线'})[0];
      if(hit)hit.click();return hit?'ok':'missing'})()`
  )
  await wait(500)
  const dateAfter = await evalIn(
    win,
    `(document.querySelector('[data-block="list"] .ov-list__date')||{}).textContent||''`
  )
  const widgetTitle = await evalIn(
    winByPage('widget.html'),
    `(document.querySelector('.cd-card__hint')||{}).textContent||''`
  )
  write('dateStyle ' + JSON.stringify({ before: dateBefore, after: dateAfter, widgetHint: widgetTitle }))

  // 6) 指针拖拽：把 quick 块往下拖一行（模拟真实 pointerdown/move/up）
  // 6a) 预测框：按下并移动（不松手）时，网格里应出现带尺寸标注的浅色目标框
  await evalIn(
    win,
    `(function(){
      var cell=document.querySelector('[data-block="quick"]');
      var head=cell.querySelector('.ov-block__head');
      var r=head.getBoundingClientRect();
      window.__cdDrag={x:r.left+4,y:r.top+4};
      head.dispatchEvent(new PointerEvent('pointerdown',{clientX:r.left+4,clientY:r.top+4,bubbles:true}));
      window.dispatchEvent(new PointerEvent('pointermove',{clientX:r.left+4,clientY:r.top+4+108,bubbles:true}));
      return 'ok'})()`
  )
  await wait(400)
  write(
    'ghost=' +
      JSON.stringify(
        await jsonIn(
          win,
          `(function(){var g=document.querySelector('.ov-ghost');
            var cell=document.querySelector('[data-block="quick"]');
            return {exists: !!g,
                    size: g?(g.querySelector('.ov-ghost__size')||{}).textContent:'',
                    ghostTop: g?g.style.top:'',
                    blockTop: cell?cell.style.top:'',
                    follows: !!cell && !!g && cell.style.top !== g.style.top}})()`
        )
      )
  )
  // 松手，恢复现场
  await evalIn(
    win,
    `window.dispatchEvent(new PointerEvent('pointerup',{clientX:window.__cdDrag.x,clientY:window.__cdDrag.y+108,bubbles:true}))`
  )
  await wait(500)

  const dragBefore = await styleOf('quick')
  await evalIn(
    win,
    `(function(){
      var cell=document.querySelector('[data-block="quick"]');
      var head=cell.querySelector('.ov-block__head');
      var r=head.getBoundingClientRect();
      head.dispatchEvent(new PointerEvent('pointerdown',{clientX:r.left+4,clientY:r.top+4,bubbles:true}));
      var stepY=88;
      window.dispatchEvent(new PointerEvent('pointermove',{clientX:r.left+4,clientY:r.top+4+stepY,bubbles:true}));
      window.dispatchEvent(new PointerEvent('pointerup',{clientX:r.left+4,clientY:r.top+4+stepY,bubbles:true}));
      return 'ok'})()`
  )
  await wait(900)
  const dragAfter = await styleOf('quick')
  write('drag quick ' + JSON.stringify(dragBefore) + ' -> ' + JSON.stringify(dragAfter))

  // 5b) 缩放：右下把手左拖一格，宽 5 → 4（quick 的 minW 正好是 4）
  const resizeBefore = await styleOf('quick')
  await evalIn(
    win,
    `(function(){
      var cell=document.querySelector('[data-block="quick"]');
      var h=cell.querySelector('.ov-block__resize');
      var r=h.getBoundingClientRect();
      var grid=document.querySelector('.ov-grid');
      // 列宽/缝宽/留白由页面用 CSS 变量给出，别在脚本里重算公式
      var cs=getComputedStyle(grid);
      var stepX=parseFloat(cs.getPropertyValue('--ov-step-x'));
      h.dispatchEvent(new PointerEvent('pointerdown',{clientX:r.left+2,clientY:r.top+2,bubbles:true}));
      window.dispatchEvent(new PointerEvent('pointermove',{clientX:r.left+2-stepX,clientY:r.top+2,bubbles:true}));
      window.dispatchEvent(new PointerEvent('pointerup',{clientX:r.left+2-stepX,clientY:r.top+2,bubbles:true}));
      return 'ok'})()`
  )
  await wait(900)
  const resizeAfter = await styleOf('quick')
  write('resize quick ' + JSON.stringify(resizeBefore) + ' -> ' + JSON.stringify(resizeAfter))

  // 5c) 导出布局：入口在「备份与恢复」页，不在编辑工具栏
  await evalIn(win, `document.querySelector('[data-mode="settings"]').click()`)
  await wait(700)
  await evalIn(win, `document.querySelector('[data-nav="backup"]').click()`)
  await wait(700)
  write(
    'backupPage=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({topbar:(document.querySelector('.settings-topbar__title')||{}).textContent||'',
             sections: [].slice.call(document.querySelectorAll('.cd-section__title')).map(function(n){return n.textContent.trim()}),
             hasToolbar: !!document.querySelector('#ov-toolbar-slot .el-button')})`
        )
      )
  )
  try {
    fs.rmSync(exportPath, { force: true })
  } catch (error) {
    /* ignore */
  }
  await evalIn(
    win,
    `(function(){var bs=[].slice.call(document.querySelectorAll('.cd-section .el-button'));
      var hit=bs.filter(function(b){return b.textContent.trim()==='导出布局…'})[0];if(hit)hit.click();return hit?'ok':'missing'})()`
  )
  await wait(1200)
  let exported = { ok: false }
  try {
    const raw = fs.readFileSync(exportPath, 'utf8')
    const parsed = JSON.parse(raw)
    exported = {
      ok: true,
      app: parsed.app,
      kind: parsed.kind,
      blocks: (parsed.layout?.blocks || []).map((b) => b.id)
    }
  } catch (error) {
    exported = { ok: false, error: String(error) }
  }
  write('export=' + JSON.stringify(exported))

  // 5d) 导入布局：换成「状态卡 6×3 + 快捷键 3×2」，未知块与越界坐标都要被丢掉/钳制
  fs.writeFileSync(
    importPath,
    JSON.stringify(
      {
        app: 'countingdown',
        kind: 'overview-layout',
        layout: {
          version: 1,
          blocks: [
            { id: 'status', x: 0, y: 0, w: 6, h: 3, density: 'compact' },
            { id: 'hotkey', x: 6, y: 0, w: 3, h: 2, density: 'detailed' },
            { id: 'not-a-block', x: 0, y: 0, w: 4, h: 2 },
            { id: 'stats', x: 99, y: -5, w: 99, h: 99, density: 'weird' }
          ]
        }
      },
      null,
      2
    )
  )
  await evalIn(
    win,
    `(function(){var bs=[].slice.call(document.querySelectorAll('.cd-section .el-button'));
      var hit=bs.filter(function(b){return b.textContent.trim()==='导入布局…'})[0];if(hit)hit.click();return hit?'ok':'missing'})()`
  )
  await wait(1400)
  // 导入后回总览看结果
  await evalIn(win, `document.querySelector('[data-mode="main"]').click()`)
  await wait(900)
  write(
    'import=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({blocks: [].slice.call(document.querySelectorAll('[data-block]')).map(function(b){return b.getAttribute('data-block')}),
             layouts: JSON.parse(localStorage.getItem('cd.overview.layout')||'{"blocks":[]}').blocks,
             compact: !!document.querySelector('[data-block="status"].is-compact')})`
        )
      )
  )

  // 6b) 总览里的「调外观」必须同时切模式，否则会出现「外观面板 + 主界面导航」
  await evalIn(
    win,
    `(function(){var bs=[].slice.call(document.querySelectorAll('[data-block="status"] .el-button'));
      var hit=bs.filter(function(b){return b.textContent.trim()==='调外观'})[0];if(hit)hit.click();return hit?'ok':'missing'})()`
  )
  await wait(800)
  write(
    'statusJump=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({topbar:(document.querySelector('.settings-topbar__title')||{}).textContent||'',
             toolbarInTopbar: !!document.querySelector('.settings-topbar__actions #ov-toolbar-slot .el-button'),
            hasBack: !!document.querySelector('[data-mode="main"]'),
             navs: [].slice.call(document.querySelectorAll('.settings-nav__item[data-nav]')).map(function(b){return b.getAttribute('data-nav')}),
             hasAppearanceForm: !!document.querySelector('.appearance-fields') || document.querySelectorAll('.field-row').length > 0})`
        )
      )
  )
  await evalIn(win, `document.querySelector('[data-mode="main"]').click()`)
  await wait(600)

  // 7) 完成编辑 → 设置模式：返回键 / 五项 / 改名后的文案
  await evalIn(
    win,
    `(function(){var bs=[].slice.call(document.querySelectorAll('#ov-toolbar-slot .el-button'));
      var hit=bs.filter(function(b){return b.textContent.trim()==='完成'})[0];if(hit)hit.click();return 'ok'})()`
  )
  await wait(400)
  await evalIn(
    win,
    `document.querySelector('[data-mode="settings"]').click()`
  )
  await wait(800)
  write(
    'settingsMode=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({winTitle: ${JSON.stringify('')} , title: document.title,
             navs: [].slice.call(document.querySelectorAll('.settings-nav__item[data-nav]')).map(function(b){return b.getAttribute('data-nav')+':'+b.textContent.trim()}),
             toolbarInTopbar: !!document.querySelector('.settings-topbar__actions #ov-toolbar-slot .el-button'),
            hasBack: !!document.querySelector('[data-mode="main"]'),
             search: !!document.querySelector('.settings-search'),
             topbar: (document.querySelector('.settings-topbar__title')||{}).textContent||''})`
        )
      )
  )
  write('titleAfterSwitch=' + win.getTitle())

  await evalIn(win, `document.querySelector('[data-mode="main"]').click()`)
  await wait(700)
  write(
    'backToMain=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({topbar:(document.querySelector('.settings-topbar__title')||{}).textContent||'',
             blocks: document.querySelectorAll('[data-block]').length})`
        )
      )
  )
  write('titleAfterBack=' + win.getTitle())

  // 8) 主界面的列表页仍然可用（改名 + 分模式后不该坏）
  await evalIn(win, `document.querySelector('[data-nav="list"]').click()`)
  await wait(700)
  write(
    'listPage=' +
      JSON.stringify(
        await jsonIn(
          win,
          `({topbar:(document.querySelector('.settings-topbar__title')||{}).textContent||'',
             rows: document.querySelectorAll('.cd-row').length,
             hasEditor: !!document.querySelector('.cd-editor')})`
        )
      )
  )

  // 9) 撤销按钮：总览页一律不显示（总览的布局改动不进撤销栈，按钮只会误导），
  //    别的页照旧。先在「桌面与窗口」页造一条真撤销记录，再回总览看按钮有没有消失。
  const topbarButtons = () =>
    jsonIn(
      win,
      `[].slice.call(document.querySelectorAll('.settings-topbar__actions .el-button'))
        .map(function(b){return b.textContent.trim()})`
    )

  await evalIn(win, `document.querySelector('[data-mode="settings"]').click()`)
  await wait(500)
  await evalIn(win, `document.querySelector('[data-nav="behavior"]').click()`)
  await wait(700)
  const madeUndo = await evalIn(
    win,
    `(function(){var s=document.querySelector('.settings-content .el-switch');
      if(!s)return 'missing';
      s.click(); return 'ok'})()`
  )
  await wait(700)
  const undoOnSettings = await topbarButtons()

  await evalIn(win, `document.querySelector('[data-mode="main"]').click()`)
  await wait(500)
  await evalIn(win, `document.querySelector('[data-nav="overview"]').click()`)
  await wait(700)
  const undoOnOverview = await topbarButtons()

  write(
    'undoButton=' +
      JSON.stringify({
        madeUndo,
        onSettings: undoOnSettings,
        onOverview: undoOnOverview,
        overviewHasUndo: undoOnOverview.indexOf('撤销') >= 0,
        settingsHasUndo: undoOnSettings.indexOf('撤销') >= 0
      })
  )

  // 10) 本轮界面改进：导航等宽 / 快捷项可关 / 块标题可改 / 编辑态锁交互 / 整卡可拖
  // 导航「关于」只在主界面模式挂着，所以在主界面里比宽度
  write(
    'navWidth=' +
      JSON.stringify(
        await jsonIn(
          win,
          `(function(){var w=function(sel){var n=document.querySelector(sel);
              return n?Math.round(n.getBoundingClientRect().width*10)/10:null};
            return {about:w('[data-nav="about"]'), overview:w('[data-nav="overview"]'),
                    list:w('[data-nav="list"]')}})()`
        )
      )
  )

  await evalIn(win, `document.querySelector('[data-nav="overview"]').click()`)
  await wait(600)
  const enterEdit = await evalIn(
    win,
    `(function(){var bs=[].slice.call(document.querySelectorAll('#ov-toolbar-slot .el-button'));
      var hit=bs.filter(function(b){return b.textContent.trim()==='编辑布局'})[0];
      if(hit)hit.click(); return hit?'ok':'missing'})()`
  )
  await wait(700)
  // 几何量测都做完了，撤掉「冻结动效」，后面要验浮层动画
  if (global.__noMotionCss) {
    await win.webContents.removeInsertedCSS(global.__noMotionCss)
    global.__noMotionCss = null
    await wait(200)
  }
  // 导入布局里没有 quick 块，先补回来，后面的快捷项 / 标题 / 拖动都在它身上测
  await evalIn(
    win,
    `(function(){var bs=[].slice.call(document.querySelectorAll('#ov-toolbar-slot .el-button'));
      var hit=bs.filter(function(b){return b.textContent.trim()==='添加块'})[0];
      if(hit)hit.click(); return hit?'ok':'missing'})()`
  )
  await wait(400)
  write(
    'popAnim=' +
      JSON.stringify(
        await jsonIn(
          win,
          `(function(){var add=document.querySelector('.ov-add');
            if(!add)return {open:false};
            var bs=[].slice.call(document.querySelectorAll('#ov-toolbar-slot .el-button'));
            var btn=bs.filter(function(b){return b.textContent.trim()==='添加块'})[0];
            var a=add.getBoundingClientRect();
            var b=btn?btn.getBoundingClientRect():null;
            // 菜单必须以按钮右下角为锚点：右边缘对齐、上沿在按钮下方 6px
            return {open:true, anim:getComputedStyle(add).animationName,
                    gapX: b?Math.round((b.right-a.right)*10)/10:null,
                    gapY: b?Math.round((a.top-b.bottom)*10)/10:null}})()`
        )
      )
  )
  await evalIn(
    win,
    `(function(){var rows=[].slice.call(document.querySelectorAll('.ov-add .ov-pop__row'));
      var hit=rows.filter(function(b){return b.textContent.trim()==='常用开关'})[0];
      if(hit)hit.click(); return hit?'ok':'missing'})()`
  )
  await wait(700)
  write('enterEdit=' + enterEdit)

  // 10a) 快捷项可关：齿轮里取消「开机自启」
  await evalIn(
    win,
    `(function(){var g=document.querySelector('[data-block="quick"] .ov-block__tool');
      if(g)g.click(); return g?'ok':'missing'})()`
  )
  await wait(500)
  write(
    'popFormat=' +
      JSON.stringify(
        await jsonIn(
          win,
          `(function(){var p=document.querySelector('.ov-format');
            return {open:!!p,
                    anim:p?getComputedStyle(p).animationName:null,
                    titleField:!!(p&&p.querySelector('.ov-pop__field input')),
                    checks:p?[].slice.call(p.querySelectorAll('.ov-checks .el-checkbox')).map(function(c){return c.textContent.trim()}):[]}})()`
        )
      )
  )
  const quickBefore = await jsonIn(
    win,
    `[].slice.call(document.querySelectorAll('[data-block="quick"] .ov-switch')).map(function(r){return r.textContent.trim()})`
  )
  await evalIn(
    win,
    `(function(){var rows=[].slice.call(document.querySelectorAll('.ov-checks .el-checkbox'));
      var hit=rows.filter(function(r){return r.textContent.indexOf('开机')>=0})[0];
      if(!hit)return 'missing'; hit.click(); return 'ok'})()`
  )
  await wait(600)
  const quickAfter = await jsonIn(
    win,
    `[].slice.call(document.querySelectorAll('[data-block="quick"] .ov-switch')).map(function(r){return r.textContent.trim()})`
  )
  const layoutItems = await jsonIn(
    win,
    `(function(){var raw=localStorage.getItem('cd.overview.layout');
      if(!raw)return null;
      var l=JSON.parse(raw);
      var q=(l.blocks||[]).filter(function(b){return b.id==='quick'})[0];
      return q?q.items||null:null})()`
  )
  write(
    'quickItems=' +
      JSON.stringify({ before: quickBefore, after: quickAfter, persisted: layoutItems })
  )

  // 10b) 块标题可改：写进输入框，块头跟着变
  await evalIn(
    win,
    `(function(){var inp=document.querySelector('.ov-pop__field input');
      if(!inp)return 'missing';
      var setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
      setter.call(inp,'我的开关');
      inp.dispatchEvent(new Event('input',{bubbles:true}));
      return 'ok'})()`
  )
  await wait(600)
  write(
    'blockTitle=' +
      JSON.stringify({
        head: await evalIn(
          win,
          `(document.querySelector('[data-block="quick"] .ov-block__title')||{}).textContent||''`
        ),
        persisted: await jsonIn(
          win,
          `(function(){var raw=localStorage.getItem('cd.overview.layout');
            if(!raw)return null;
            var q=(JSON.parse(raw).blocks||[]).filter(function(b){return b.id==='quick'})[0];
            return q?q.title||null:null})()`
        )
      })
  )

  // 10c) 编辑态锁交互：真实鼠标点卡片里的开关，必须毫无反应
  // 先把卡片滚进视口 —— 鼠标事件落在视口外等于没点，断言会假阳性
  await evalIn(
    win,
    `(function(){var c=document.querySelector('[data-block="quick"]');
      if(c)c.scrollIntoView({block:'center'});return !!c})()`
  )
  await wait(400)
  await evalIn(win, `document.body.click()`)
  await wait(300)
  const hitPoint = await jsonIn(
    win,
    `(function(){var s=document.querySelector('[data-block="quick"] .ov-switch .el-switch');
      if(!s)return null;
      var r=s.getBoundingClientRect();
      return {x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2),
              checked:s.classList.contains('is-checked')}})()`
  )
  const cfgBefore = await evalIn(
    win,
    `(async function(){var c=await window.cd.getConfig();return JSON.stringify({onTop:c.behavior.alwaysOnTop})})()`
  )
  if (hitPoint) {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: hitPoint.x, y: hitPoint.y })
    win.webContents.sendInputEvent({
      type: 'mouseDown',
      x: hitPoint.x,
      y: hitPoint.y,
      button: 'left',
      clickCount: 1
    })
    win.webContents.sendInputEvent({
      type: 'mouseUp',
      x: hitPoint.x,
      y: hitPoint.y,
      button: 'left',
      clickCount: 1
    })
  }
  await wait(700)
  const cfgAfter = await evalIn(
    win,
    `(async function(){var c=await window.cd.getConfig();return JSON.stringify({onTop:c.behavior.alwaysOnTop})})()`
  )
  write(
    'editLock=' +
      JSON.stringify({
        point: hitPoint,
        cfgBefore: JSON.parse(cfgBefore),
        cfgAfter: JSON.parse(cfgAfter),
        locked: cfgBefore === cfgAfter
      })
  )

  // 10d) 整卡可拖：从卡片正中按下（不是把手）也要能移动
  const cardCenter = await jsonIn(
    win,
    `(function(){var c=document.querySelector('[data-block="quick"]');
      var r=c.getBoundingClientRect();
      return {x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2),
              top:c.style.top}})()`
  )
  const dragFrom = { x: cardCenter.x, y: cardCenter.y }
  win.webContents.sendInputEvent({ type: 'mouseMove', x: dragFrom.x, y: dragFrom.y })
  win.webContents.sendInputEvent({
    type: 'mouseDown',
    x: dragFrom.x,
    y: dragFrom.y,
    button: 'left',
    clickCount: 1
  })
  await wait(120)
  const ghostFromCenter = await evalIn(win, `!!document.querySelector('.ov-ghost')`)
  for (let i = 1; i <= 6; i += 1) {
    win.webContents.sendInputEvent({
      type: 'mouseMove',
      x: dragFrom.x + i * 6,
      y: dragFrom.y + i * 18
    })
    await wait(60)
  }
  win.webContents.sendInputEvent({
    type: 'mouseUp',
    x: dragFrom.x + 36,
    y: dragFrom.y + 108,
    button: 'left',
    clickCount: 1
  })
  await wait(700)
  const cardMoved = await evalIn(
    win,
    `(function(){var c=document.querySelector('[data-block="quick"]');
      return {top:c.style.top, left:c.style.left}})()`
  )
  write(
    'dragAnywhere=' +
      JSON.stringify({
        from: { top: cardCenter.top },
        ghostOnPress: ghostFromCenter,
        after: cardMoved,
        moved: cardCenter.top !== cardMoved.top
      })
  )

  // 10e) 添加块菜单：点别处要收起来（以前它一直挂着，直到再点一次按钮）
  await evalIn(
    win,
    `(function(){var bs=[].slice.call(document.querySelectorAll('#ov-toolbar-slot .el-button'));
      var hit=bs.filter(function(b){return b.textContent.trim()==='添加块'})[0];
      if(hit && !hit.disabled) hit.click(); return hit? (hit.disabled?'disabled':'ok') : 'missing'})()`
  )
  await wait(400)
  const addOpenBefore = await evalIn(win, `!!document.querySelector('.ov-add')`)
  await evalIn(
    win,
    `(function(){var c=document.querySelector('[data-block]');
      if(!c)return 'missing';
      c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
      return 'ok'})()`
  )
  await wait(300)
  const addOpenAfter = await evalIn(win, `!!document.querySelector('.ov-add')`)
  write(
    'addMenu=' + JSON.stringify({ opened: addOpenBefore, closedOnOutsideClick: !addOpenAfter })
  )

  // 11) 本轮修复：开机自启 / 双入口可见性同步 / 浮层定位与容量 / 状态卡按钮配置
  const asyncIn = async (body) => {
    const raw = await evalIn(
      win,
      `(async function(){ return JSON.stringify(await (async function(){ ${body} })()) })()`
    )
    try {
      return JSON.parse(raw)
    } catch (error) {
      return { parseError: String(raw) }
    }
  }

  // 11a) 开机自启：读写都带 {path, args:['--hidden']}，返回注册表真值（最后关掉，不留脏值）
  const startupOn = await asyncIn(`return await window.cd.setStartAtLogin(true)`)
  const startupCfgOn = await asyncIn(`return (await window.cd.getConfig()).runtime.startAtLogin`)
  const startupHostOn = await asyncIn(`return (await window.cd.getHostInfo()).startAtLogin`)
  const startupOff = await asyncIn(`return await window.cd.setStartAtLogin(false)`)
  const startupCfgOff = await asyncIn(`return (await window.cd.getConfig()).runtime.startAtLogin`)
  const startupHostOff = await asyncIn(`return (await window.cd.getHostInfo()).startAtLogin`)
  write(
    'startupToggle=' +
      JSON.stringify({
        on: startupOn,
        cfgOn: startupCfgOn,
        hostOn: startupHostOn,
        off: startupOff,
        cfgOff: startupCfgOff,
        hostOff: startupHostOff,
        consistent:
          startupOn === true &&
          startupCfgOn === true &&
          startupHostOn === true &&
          startupOff === false &&
          startupCfgOff === false &&
          startupHostOff === false
      })
  )

  // 退出编辑态：后面的可见性同步要在真实可点状态下验证
  await evalIn(
    win,
    `(function(){var bs=[].slice.call(document.querySelectorAll('#ov-toolbar-slot .el-button'));
      var hit=bs.filter(function(b){return b.textContent.trim()==='完成'})[0];
      if(hit)hit.click(); return hit?'ok':'missing'})()`
  )
  await wait(700)

  const visSnap = () =>
    jsonIn(
      win,
      `(function(){var q=document.querySelector('[data-block="quick"] .ov-switch .el-switch');
        var chip=document.querySelector('[data-block="status"] .ov-chip');
        var btn=document.querySelector('[data-block="status"] .ov-status__actions .el-button');
        return {quickOn: q?q.classList.contains('is-checked'):null,
                chip: chip?chip.textContent.trim():'',
                statusBtn: btn?btn.textContent.trim():''}})()`
    )

  // 11b) 双入口同步：状态卡点「隐藏」，常用开关立即一致；再从常用开关点开，状态卡立即一致
  const visBefore = await visSnap()
  await evalIn(
    win,
    `document.querySelector('[data-block="status"] .ov-status__actions .el-button').click()`
  )
  await wait(300)
  const visAfterStatus = await visSnap()
  await evalIn(
    win,
    `document.querySelector('[data-block="quick"] .ov-switch .el-switch').click()`
  )
  await wait(300)
  const visAfterQuick = await visSnap()
  write(
    'visibilitySync=' +
      JSON.stringify({
        before: visBefore,
        afterStatusClick: visAfterStatus,
        afterQuickClick: visAfterQuick,
        statusToQuick: visAfterStatus.quickOn === false && visAfterStatus.chip === '已隐藏',
        quickToStatus: visAfterQuick.quickOn === true && visAfterQuick.chip === '显示中'
      })
  )

  // 11c) 状态卡按钮可配置：齿轮里取消「换一项倒数日」，卡片上的按钮立即消失并落盘
  await evalIn(
    win,
    `(function(){var bs=[].slice.call(document.querySelectorAll('#ov-toolbar-slot .el-button'));
      var hit=bs.filter(function(b){return b.textContent.trim()==='编辑布局'})[0];
      if(hit)hit.click(); return hit?'ok':'missing'})()`
  )
  await wait(700)
  // 先回到顶部：前面拖拽测试把内容滚下去了，锚点不在视口里时量出来的位置没有意义
  await evalIn(win, `(function(){var c=document.querySelector('.settings-content');if(c)c.scrollTop=0})()`)
  await wait(300)
  await evalIn(
    win,
    `(function(){var g=document.querySelector('[data-block="status"] .ov-block__tool');
      if(g)g.click(); return g?'ok':'missing'})()`
  )
  await wait(500)
  const actionsBefore = await jsonIn(
    win,
    `[].slice.call(document.querySelectorAll('[data-block="status"] .ov-status__actions .el-button')).map(function(b){return b.textContent.trim()})`
  )
  const formatGeo = await jsonIn(
    win,
    `(function(){var el=document.querySelector('.ov-format');
      if(!el)return null;
      var r=el.getBoundingClientRect();
      var cs=getComputedStyle(el);
      return {top:Math.round(r.top), left:Math.round(r.left), right:Math.round(r.right),
              bottom:Math.round(r.bottom), width:Math.round(r.width),
              vw:window.innerWidth, vh:window.innerHeight,
              overflowY:cs.overflowY, maxHeight:el.style.maxHeight||'',
              checkLabels:[].slice.call(el.querySelectorAll('.ov-checks .el-checkbox')).map(function(c){return c.textContent.trim()})}})()`
  )
  await evalIn(
    win,
    `(function(){var rows=[].slice.call(document.querySelectorAll('.ov-format .ov-checks .el-checkbox'));
      var hit=rows.filter(function(r){return r.textContent.indexOf('换一项')>=0})[0];
      if(!hit)return 'missing'; hit.click(); return 'ok'})()`
  )
  await wait(600)
  const actionsAfter = await jsonIn(
    win,
    `[].slice.call(document.querySelectorAll('[data-block="status"] .ov-status__actions .el-button')).map(function(b){return b.textContent.trim()})`
  )
  const actionsPersisted = await jsonIn(
    win,
    `(function(){var raw=localStorage.getItem('cd.overview.layout');
      if(!raw)return null;
      var s=(JSON.parse(raw).blocks||[]).filter(function(b){return b.id==='status'})[0];
      return s?s.actions||null:null})()`
  )
  write(
    'statusActions=' +
      JSON.stringify({
        before: actionsBefore,
        after: actionsAfter,
        persisted: actionsPersisted,
        removed: actionsAfter.indexOf('换一项倒数日') < 0,
        popover: formatGeo
      })
  )

  // 11d) 浮层定位：把「常用开关」的齿轮滚到视口底部再打开（下方只剩约 90px），
  //      应向上翻转、且整块留在窗口内；同时验证它确实是限高/可滚动的
  await evalIn(win, `document.body.click()`)
  await wait(300)
  const scrollResult = await evalIn(
    win,
    `(function(){var c=document.querySelector('.settings-content');
      var g=document.querySelector('[data-block="quick"] .ov-block__tool');
      if(!c||!g)return 'missing';
      var r=g.getBoundingClientRect();
      c.scrollTop += (r.bottom - (window.innerHeight - 90));
      return 'ok'})()`
  )
  await wait(400)
  await evalIn(win, `document.querySelector('[data-block="quick"] .ov-block__tool').click()`)
  await wait(500)
  write(
    'popoverPlace=' +
      JSON.stringify({
        scrolled: scrollResult,
        ...(await jsonIn(
          win,
          `(function(){var el=document.querySelector('.ov-format');
            var g=document.querySelector('[data-block="quick"] .ov-block__tool');
            if(!el||!g)return null;
            var r=el.getBoundingClientRect(); var a=g.getBoundingClientRect();
            return {top:Math.round(r.top), bottom:Math.round(r.bottom),
                    left:Math.round(r.left), right:Math.round(r.right),
                    anchorTop:Math.round(a.top), anchorBottom:Math.round(a.bottom),
                    vw:window.innerWidth, vh:window.innerHeight,
                    inside: r.top >= 0 && r.left >= 0 && r.right <= window.innerWidth &&
                            r.bottom <= window.innerHeight,
                    flippedAbove: r.bottom <= a.top + 1,
                    maxHeight: el.style.maxHeight||'',
                    scrollable: el.scrollHeight > el.clientHeight}})()`
        ))
      })
  )

  write('done')
  app.quit()
})
