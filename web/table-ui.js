import {liveTable} from './live-table.js?v=33'
import {tableSettings,saveTableSettings,subscribeTableSettings,QUICK_DEFAULTS,ratioLabel} from './table-settings.js?v=1'
import {rebuyView} from './rebuy.js?v=13'
import {playGameSound,preloadGameSounds} from './game-audio.js?v=8'
// Shared components for the portable React client. Keep all room commands in the app.
export function tableView({React, useRoom, translate: t, useDialog, Drawer,
  Chat, clock, formatClock, blindText, copy, Lock, Chip, Smile, Avatar, Back, Plus, format, cardName}) {
  const el = React.createElement
  const {useState} = React
  const icons = ['menu','bell','add','cart','history','rank','message','smile']
  const faces = [
    '🃏','🤫','👇','😈','🤮','🙂','🥺',
    '😍','😳','😎','😭','😌','🤐','😴',
    '😱','😓','😡','😜','😁','😲','☹️',
    '🙄','😂','😅','🤭','😊','😯','🤔',
    '😑','😰','😄','🪖','😤','🧐','🤨',
  ]
  const love = ['❤️','🧡','💛','💚','💙','💜','🩷','🥰','😘','💕','💖','💝','🌹','💐','👋','👍','👏','🙌','🤝','🍀','🎉','☕','🐟','🦑','🍄','🏆','🔥','💎']
  function Face({text}) {
    const i = faces.indexOf(text)
    return i < 0 ? text : el('span',{className:'rf-face',role:'img','aria-label':text,
      style:{backgroundPosition:(i%7)*100/6+'% '+Math.floor(i/7)*25+'%'}})
  }
  function Palette({send, busy, close, inline=false}) {
    const [tab,setTab] = useState(0)
    const tabs = ['常用表情','爱心表情']
    const content = [
      el('div',{className:'rf-tabs',key:'tabs'}, tabs.map((name,i)=>
        el('button',{type:'button',key:name,onClick:()=>setTab(i),'aria-label':t(name),
          'aria-pressed':tab===i},i?el('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor'},el('path',{d:'M12 21L3 12C-3 5 6-2 12 5C18-2 27 5 21 12Z'})):el(Smile)))),
      el('div',{className:'rf-grid',key:'grid'},(tab?love:faces).map(text=>
        el('button',{type:'button',key:text,'aria-label':text,disabled:busy,
          onClick:()=>send({kind:'emoji',text})},el(Face,{text}))))
    ]
    return inline ? el('div',{className:'rf-palette inline'},content) :
      el(Popup,{title:'选择表情',className:'rf-palette',close},content)
  }
  function Popup({title,className,close,children}) {
    const ref=useDialog(close)
    return el('div',{className:'rf-mask',onClick:e=>{if(e.target===e.currentTarget) close()}},
      el('section',{className,role:'dialog','aria-modal':true,'aria-label':t(title),ref,tabIndex:-1},children))
  }
  function Reactions({cmd,close}) {
    const [busy,setBusy]=useState(false)
    async function send(message) {
      if(busy) return
      setBusy(true)
      try {await cmd('chat',message); close()} finally {setBusy(false)}
    }
    return el(Palette,{busy,send,close})
  }
  // perf31：聊天发送成功后自动关闭抽屉。文字/快捷语/表情/语音都走
  // bundle Chat 的同一 send 回调（回车与发送按钮同为表单 submit，
  // 输入法组合中回车不触发 submit），在此统一包装即可全覆盖。
  // cmd 失败会抛错（api 弹 toast），抛错时不关闭、bundle 也不清输入，
  // 用户可改后重发；空内容在 bundle 表单层已被拦截，不会走到这里。
  // 关闭优先点抽屉自带关闭键，走其滑出动画（215ms 后卸载），
  // 找不到时回落 close() 直接关闭。
  function TableChat({t:room,close,cmd}) {
    async function send(message) {
      await cmd('chat',message)
      const x=document.querySelector('.table-overlay .drawer-x')
      if(x) x.click(); else close()
    }
    return el(Drawer,{t:room,side:'left',title:'牌桌聊天',close},
      el(Chat,{table:true,lines:room.chat,send}))
  }
  function Menu({t:room,cmd,close,seat,stand,disband,open}) {
    const {go,ask}=useRoom()
    const leave=()=>go('home',true)
    const sng=room.rules.mode==='sng'
    const locked=sng&&room.started&&seat?.stack>0
    function exit() {
      if(!seat||room.closed||seat.leaving) return leave()
      ask({title:'退出牌局？',detail:locked?'比赛进行中，返回好友桌后将自动托管。':
        room.opened?'将立即离开座位并自动弃掉本手牌，已完成的牌谱会保留。':'将释放座位并返回好友桌。',
        yes:'确认退出',onAccept:async()=>{if(!locked) await cmd('leave'); leave()}})
    }
    const entries=[
      ['退出牌局',exit],
      ['站起围观',stand,!seat||seat.leaving||locked||room.closed],
      ['解散牌局',disband,!room.admin||room.closed||room.stop],
      ['规则说明',()=>open('rules')],
      [seat?.out?'回到牌桌':'保位离桌',async()=>{await cmd('away');close()},!seat||sng||seat.leaving||room.closed],
      ['桌面设置',()=>open('tools')]
    ]
    return el(Popup,{title:'牌桌菜单',close,className:'rf-menu'},entries.map(([name,action,disabled],i)=>
      el('button',{key:i,onClick:action,disabled:!!disabled},
        el('i',{'aria-hidden':true,style:{backgroundPosition:20*i+'% 50%'}}),t(name))))
  }
  // Clockwise, starting from the viewer's chair. The original replay layout is independent.
  const playRows = {
    2:[], 3:[31], 4:[38.7], 5:[56,22], 6:[56,22],
    7:[60.45,38.7,17.8], 8:[60.45,38.7,17.8], 9:[62.8,46.8,30.8,14.8]
  }
  // Waiting seats sit closer to the centre. During play leave room for cards and bets.
  const waitingRows = {
    2:[], 3:[40.8], 4:[40.8], 5:[54,28], 6:[54,28],
    7:[58.1,40.8,24.15], 8:[58.1,40.8,24.15], 9:[63.4,48.4,33.4,18.4]
  }
  function seatPosition(count,index,playing) {
    if(index===0) return [50,playing?75.2:76.35]
    if(index===count/2) return [50,playing?11.7:14.86]
    const right=index>count/2
    const row=(right?count-index:index)-1
    const y=playing?playRows[count][row]*.89+9.2:waitingRows[count][row]
    const side=playing?10.6:19.45
    return [right?100-side:side,y]
  }
  function Clock({room,inline=false}) {
    const {now}=useRoom()
    if(!inline&&!room.hand) return null
    const timing=clock(room,now)
    const tournament=room.rules.mode==='sng'
    const title=t(tournament?'下次升盲':'剩余时间')
    const left=tournament?timing.untilLevel:timing.remaining
    const display=tournament&&!left&&!room.closed&&!room.stop?t('最高级别'):formatClock(room.stop?0:left)
    return el('div',{className:inline?'rf-time':'rf-clock',role:'timer','aria-label':title},
      inline&&el('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','aria-hidden':true},
        el('circle',{cx:12,cy:12,r:10}),el('path',{d:'M12 6v7h5',strokeLinecap:'round',strokeLinejoin:'round'})),
      tournament&&!inline&&el('small',null,title),
      el('span',null,display),
      room.paused&&el('small',{className:'rf-paused'},t('已暂停')))
  }
  // Center 本体不订阅 context：tell 由外层 Center 以 props 传入（bundle 里
  // tell 是 useCallback 稳定引用），再 memo。否则 context 每秒换新（now tick）
  // 会绕过 memo 让品牌/底池/房间信息整块陪跑。内部 Clock 自己订阅 now，
  // memo 挡不住它、也不该挡：剩余时间/升盲倒计时照常每秒更新。
  // 比较字段 = CenterView 与 Clock 实际读到的全部 room 字段：Clock 拿到的是
  // memo 保留的旧 room 对象，clock() 读的 paused/pauseAt/started/pausedFor/
  // deadline/level/stop/rules.minutes/levelMinutes 任一变化都必须放行，
  // 否则时钟会用旧参数算。invite 闭包捕获 room.name/id/count，一并比较；
  // showScore 只切抽屉、不捕获房间数据，不比引用。
  function CenterView({room,invite,showScore,pot,tell}) {
    const rules=room.hand&&room.rules.mode==='sng'?{...room.rules,bb:room.hand.bb,sb:room.hand.bb/2}:room.rules
    return el(React.Fragment,null,
      el('button',{className:'rf-pot',onClick:showScore,'aria-label':t('总底池')+(pot!=null?' '+pot:'')},el('span',null,pot??t('总底池'))),
      el('div',{className:'rf-brand','aria-hidden':true},
        el('svg',{viewBox:'0 0 100 100',fill:'none'},
          el('path',{d:'M14 76A46 46 0 1 1 27 89L7 96Z',stroke:'currentColor',style:{strokeWidth:6},strokeLinejoin:'round'}),
          el('path',{d:'M50 20C38 35 22 41 22 55C22 68 37 76 47 65L41 79H59L53 65C63 76 78 68 78 55C78 41 62 35 50 20Z',fill:'currentColor'})),
        el('strong',null,'河畔牌友'),el('span',null,'RIVER FRIENDS')),
      room.hand ? null : room.closed ? el('span',{className:'table-invite'},t('牌局结束')) :
        el('button',{className:'table-invite',onClick:invite},t('邀请好友')),
      el('div',{className:'rf-info'},
        el('div',{className:'rf-details'},
          el('button',{className:'code-link','aria-label':t('复制房间 ID'),onClick:()=>copy(room.id,tell)},
            el(Chip),blindText(rules),el(Lock),room.id),
          el(Clock,{room,inline:true})),
        el('span',{className:'limit'},'<'+room.name+'>'),
        el('button',{onClick:invite,'aria-label':t('邀请好友')},location.host)))
  }
  const CenterMemo=React.memo(CenterView,(a,b)=>{
    const ra=a.room,rb=b.room
    return a.pot===b.pot&&a.tell===b.tell&&
      ra.id===rb.id&&ra.name===rb.name&&ra.count===rb.count&&
      ra.closed===rb.closed&&ra.paused===rb.paused&&ra.pauseAt===rb.pauseAt&&
      ra.started===rb.started&&ra.pausedFor===rb.pausedFor&&
      ra.deadline===rb.deadline&&ra.level===rb.level&&ra.stop===rb.stop&&
      !!ra.hand===!!rb.hand&&ra.hand?.bb===rb.hand?.bb&&
      ra.rules.mode===rb.rules.mode&&ra.rules.sb===rb.rules.sb&&
      ra.rules.bb===rb.rules.bb&&ra.rules.ante===rb.rules.ante&&
      ra.rules.straddle===rb.rules.straddle&&
      ra.rules.minutes===rb.rules.minutes&&
      ra.rules.levelMinutes===rb.rules.levelMinutes
  })
  function Center(props) {
    const {tell}=useRoom()
    return el(CenterMemo,{...props,tell})
  }
  const {Live,LiveActions,presetAmount,roundResult,canReveal}=liveTable({React,useRoom,translate:t,Avatar,Back,Plus,format,cardName,Center,seatPosition})
  function RunoutButtons({room,busy}) {
    const {api,now}=useRoom()
    const [sending,setSending]=useState(false)
    const hand=room.hand
    const disabled=busy||sending||now>=hand.deadline
    async function vote(twice) {
      if(disabled) return
      setSending(true)
      try {
        await api('runVote',{room:room.id,hand:hand.id,twice})
      } finally {
        setSending(false)
      }
    }
    return el(React.Fragment,null,
      el('button',{className:'table-action fold',disabled,onClick:()=>vote(false)},t('发一次')),
      el('button',{className:'table-action call',disabled,onClick:()=>vote(true)},t('发两次')))
  }

  // Insurance picker: classic fixed-odds insurance. Offered to the leader
  // of the largest pot during an all-in runout, judged fresh each street:
  // the flop buyer who still leads on the turn may continue (outs and
  // premium recalculated), and if overtaken the new leader is offered
  // instead. The player
  // picks outs and a cover amount (up to the largest pot); premium =
  // ceil(cover / odds(selected outs)). Optional split buying divides the
  // selected outs into two groups, each insured for the full cover amount
  // at its own odds. Server revalidates and reprices everything.
  function InsurancePanel({room}) {
    const {api,now}=useRoom()
    const offer=room.insurance
    const hand=room.hand
    const maxCover=offer.maxCover??offer.cover
    const [picked,setPicked]=useState(()=>new Set(offer.outCards||[]))
    const [cover,setCover]=useState(maxCover)
    const [split,setSplit]=useState(false)
    const [sending,setSending]=useState(false)
    const seconds=Math.max(0,Math.ceil((hand.deadline-now)/1000))
    // Legacy server (pre-perf9) offers have no outCards/street/maxCover:
    // they only quote on the turn with cover=min(spent). Detect that shape
    // and fall back to a simple buy/decline panel using the server-quoted
    // outs/premium instead of rendering an empty picker with premium 0.
    // The fix for the full picker is restarting the server on the new
    // server.mjs; this fallback only keeps mixed deployments usable.
    const legacy=!Array.isArray(offer.outCards)||!offer.outCards.length
    const boardLen=hand.boards?.[0]?.length||offer.street||4
    const title=offer.continuation?'继续投保（保河牌）':
      offer.overtaken?'被反超·领先方保险（保河牌）':
      boardLen===3?'翻牌圈保险（保转牌）':'转牌圈保险（保河牌）'
    const chosen=(offer.outCards||[]).filter(c=>picked.has(c))
    const oddsTable=offer.odds||[0,30,16,10,8,6,5,4,3.5,3,2.5,2.2,2,1.8,1.6,1.4]
    const oddsFor=n=>n>15?(offer.oddsCap??1.4):oddsTable[n]
    const premiumFor=(n,c)=>n&&c>0?Math.ceil(c/oddsFor(n)):0
    const coverInt=Math.max(0,Math.min(maxCover,Math.floor(cover)||0))
    const canSplit=split&&chosen.length>=2
    const half=Math.ceil(chosen.length/2)
    const groups=canSplit?[chosen.slice(0,half),chosen.slice(half)]:[chosen]
    const premium=groups.reduce((sum,g)=>sum+premiumFor(g.length,coverInt),0)
    const wholePremium=premiumFor(chosen.length,coverInt)
    const chance=offer.unknown?Math.round(chosen.length/offer.unknown*1000)/10:0
    // Premium payment preview: chips behind first, shortfall becomes
    // insurance debt collected at settle / from the next buy-in.
    const myScore=(room.scores||[]).find(x=>x.id===offer.id)
    const myDebt=myScore?.insuranceDebt||0
    const myStack=offer.buyerStack??hand.players?.find(x=>x.id===offer.id)?.stack??0
    const payFromStack=Math.min(myStack,premium)
    const payDebt=premium-payFromStack
    const suitMark={s:'\u2660',h:'\u2665',d:'\u2666',c:'\u2663'}
    async function send(buy) {
      if(sending) return
      setSending(true)
      try {
        await api('insure',{room:room.id,hand:hand.id,buy,
          purchases:buy?groups.map(g=>({outs:g,cover:coverInt})):undefined})
      } finally { setSending(false) }
    }
    function toggle(card) {
      setPicked(prev=>{
        const next=new Set(prev)
        if(next.has(card)) next.delete(card); else next.add(card)
        return next
      })
    }
    if(legacy) return el('section',{className:'rf-insurance',role:'dialog','aria-label':t('保险')},
      el('header',null,el('strong',null,t(title)),el('span',null,seconds+'s')),
      el('p',{className:'rf-insurance-summary'},
        t('反超')+' '+(offer.outs||0)+' '+t('张')+' · '+t('保障')+' '+format(offer.cover||0)+
        ' · '+t('保费')+' '+format(offer.premium||0)),
      el('p',{className:'rf-insurance-meta'},
        t('服务端保险为旧版（仅转牌报价），请重启服务端后刷新以启用翻牌圈报价与挑选 outs')),
      el('div',{className:'rf-insurance-actions'},
        el('button',{type:'button',className:'table-action fold',disabled:sending,
          onClick:()=>send(false)},t('不投保')),
        el('button',{type:'button',className:'table-action call',
          disabled:sending||now>=hand.deadline,
          onClick:()=>send(true)},t('购买保险')+' '+format(offer.premium||0))))
    return el('section',{className:'rf-insurance',role:'dialog','aria-label':t('保险')},
      el('header',null,
        el('strong',null,t(title)),
        el('span',null,seconds+'s')),
      el('p',{className:'rf-insurance-summary'},
        t('自动计算：反超')+' '+(offer.outCards||[]).length+' '+t('张')+
        ' · '+t('已选')+' '+chosen.length+' '+t('张')+
        (chosen.length?' · '+t('赔率')+' 1:'+oddsFor(chosen.length):'')+
        ' · '+t('所需保费')+' '+format(premium)),
      el('p',{className:'rf-insurance-meta'},
        t('最大底池')+' '+format(maxCover)+
        (offer.aliveCount>2?' · '+t('多人全下')+' '+offer.aliveCount+' '+t('人'):'')+
        ' · '+t('反超概率')+' '+chance+'%（'+t('未知牌')+' '+offer.unknown+'）'),
      offer.prevOuts!=null&&el('p',{className:'rf-insurance-meta'},
        t('上街')+' '+offer.prevOuts+' '+t('张outs')+' → '+t('本街')+' '+(offer.outCards||[]).length+' '+t('张')+
        ((offer.outCards||[]).length>offer.prevOuts?'（'+t('outs增加，保费已重算')+'）':
         (offer.outCards||[]).length<offer.prevOuts?'（'+t('outs减少，保费已重算')+'）':'（'+t('outs未增加')+'）')+
        (offer.prevBought?' · '+t(offer.prevHit?'上街保险已命中':'上街保险未命中'):'')), 
      el('div',{className:'rf-insurance-outs'},
        (offer.outCards||[]).map(card=>el('button',{
          key:card,type:'button',
          className:'rf-insurance-card suit-'+card[1]+(picked.has(card)?' picked':''),
          'aria-pressed':picked.has(card),
          'aria-label':cardName(card),
          onClick:()=>toggle(card)
        },(card[0]==='T'?'10':card[0])+suitMark[card[1]]))),
      el('div',{className:'rf-insurance-cover'},
        [25,50,75,100].map(pct=>el('button',{key:pct,type:'button',
          className:'rf-insurance-tier'+(coverInt===Math.floor(maxCover*pct/100)?' picked':''),
          onClick:()=>setCover(Math.floor(maxCover*pct/100))},pct+'%')),
        el('input',{type:'number',min:1,max:maxCover,value:cover,
          'aria-label':t('保障额'),
          onChange:e=>setCover(e.target.value)})),
      el('label',{className:'rf-insurance-split'},
        el('input',{type:'checkbox',checked:split,disabled:chosen.length<2,
          onChange:e=>setSplit(e.target.checked)}),
        t('拆分购买（两组各保全额）')),
      canSplit&&el('p',{className:'rf-insurance-meta'},
        groups.map((g,i)=>t('第')+(i+1)+t('组')+' '+g.length+' '+t('张')+
          ' 1:'+oddsFor(g.length)+' · '+t('保费')+' '+format(premiumFor(g.length,coverInt))).join('；')+
        ' · '+t('整买保费')+' '+format(wholePremium)),
      el('p',{className:'rf-insurance-meta'},
        t('保障')+' '+format(coverInt)+(canSplit?' ×2':'')+
        ' · '+t('命中赔付')+' '+format(coverInt)+
        ' · '+t('总保费')+' '+format(premium)),
      el('p',{className:'rf-insurance-meta'},
        t('保费支付')+'：'+(payDebt>0?
          (payFromStack>0?t('身后筹码扣')+' '+format(payFromStack)+' · ':'')+
          t('不足部分记保险欠款')+' '+format(payDebt)+'（'+t('结算时先抵扣本手所得，未清下次带入抵扣，筹码不会为负')+'）':
          t('身后筹码扣除')+' '+format(payFromStack))+
        (myDebt>0?' · '+t('当前欠款')+' '+format(myDebt):'')),
      el('div',{className:'rf-insurance-actions'},
        el('button',{type:'button',className:'table-action fold',disabled:sending,
          onClick:()=>send(false)},t('不投保')),
        el('button',{type:'button',className:'table-action call',
          disabled:sending||!chosen.length||coverInt<=0||now>=hand.deadline,
          onClick:()=>send(true)},t(offer.continuation?'继续投保':'购买保险')+' '+format(premium))))
  }

  function Tools({room,seat,open,invite,buy,pending,playing,actions,status,...controls}) {
    const {me,help,now,api}=useRoom()
    const seatIds=React.useRef(null)
    React.useEffect(()=>{
      preloadGameSounds(me.prefs.sound)
      const next=new Set(room.seats.map(s=>s.id))
      const previous=seatIds.current
      seatIds.current=next
      if(!previous||!me.prefs.sound) return
      if([...next].some(id=>!previous.has(id))) playGameSound('voice-ruzuo')
      if([...previous].some(id=>!next.has(id))) playGameSound('voice-lizuo')
    })
    const player=room.hand?.players.find(p=>p.id===me.id)
    const vote=room.hand?.runout?.voting&&!room.paused&&!room.closed
    const canChoose=vote&&room.hand.runout.canChoose
    const seconds=vote?Math.max(0,Math.ceil((room.hand.deadline-now)/1000)):0
    const live=player&&seat&&!room.hand.end&&!room.closed&&!room.paused&&!room.insurance
    const returning=!!seat?.out&&!!room.hand&&!room.hand.end&&!!player
    function icon(key,label,onClick,badge,disabled) {
      return el('button',{className:'rf-tool rf-'+key,'aria-label':t(label),
        disabled:!!disabled,'aria-disabled':!!disabled,onClick:disabled?undefined:onClick},
        el('i',{'aria-hidden':true,style:{backgroundPosition:(icons.indexOf(key)*100/7)+'% 50%'}}),
        !!badge&&el('b',null,badge))
    }
    const requests=room.requests.length
    const review=!!room.closed
    const awarded=roundResult(room,seat,player,now)
    const showActions=canChoose||!live&&!awarded&&(playing||review||room.paused||seat?.out||seat?.leaving||seat?.stack===0||
      (!seat&&(pending||room.count===room.rules.seats||room.rules.mode==='sng'&&room.started))||
      (room.admin&&seat&&room.count>1&&!room.next))
    const latest=room.chat.at(-1)
    const showLatest=latest&&latest.kind!=='notice'&&!me.prefs.quiet&&now-latest.at<5500
    const approval=room.admin&&room.rules.approval||pending
    const label=approval?'带入审核':'牌桌玩家'
    return el(React.Fragment,null,
      icon('menu','牌桌菜单',()=>open('menu')),
      el('div',{className:'rf-top'},
        icon('bell',label,()=>open(approval?'requests':'players'),requests),
        // perf28：补充筹码仅落座可用；未落座购物车图标置灰禁用（入座走空座位/底部按钮），
        // 牌局已结算时该图标是实时战绩，保持可用。
        icon('cart',review?'实时战绩':'补充筹码',()=>review?open('ranking'):buy(),0,!review&&!seat),
        icon('history','牌局记录',()=>open('reviews'))),
      el('button',{className:'rf-shield','aria-label':t('安全卫士'),
        onClick:()=>help('安全卫士','本桌由本地服务洗牌、发牌并校验行动。旁观者和对手只能查看公开的底牌。'+
          (room.rules.gps?'本桌已开启位置和 IP 限制。':''))},
        el('svg',{viewBox:'0 0 40 46',fill:'none'},
          el('path',{d:'M2 7Q12 7 20 2Q28 7 38 7V22Q38 38 20 44Q2 38 2 22Z',fill:'#38e2dc',stroke:'#63fff3'}),
          el('path',{d:'M5 10Q15 9 20 5V22H5ZM20 22H35Q35 35 20 41Z',fill:'#efffff'}))),
      live&&!room.hand.runout&&!player.folded&&player.stack>0&&el(LiveActions,{room,player,...controls}),
      room.insurance?.id===me.id&&!room.paused&&!room.closed&&
        el(InsurancePanel,{key:room.hand.id+'-'+room.insurance.street,room}),
      el('footer',{className:'rf-bottom'+(showActions?' with-actions':'')},
        el('div',{className:'rf-row'},
          icon('rank','实时排名',()=>open('ranking')),
          icon('message','牌桌聊天',()=>open('chat')),
          el('div',{className:'rf-status'},returning?
            el('button',{className:'rf-return',type:'button',onClick:()=>api('away',{room:room.id})},t('回到牌桌')):
            vote?el('span',{className:'turn-hint lt-run-hint'},t(canChoose?'是否发两次？需全员同意':'等待其他玩家确认发两次'),' · ',seconds,'s'):
            showActions?status:null),
          icon('smile','选择表情',()=>open('faces'))),
        showActions&&el('div',{className:'game-buttons'},canChoose?
          el(RunoutButtons,{key:room.hand.id,room,busy:controls.busy}):actions)),
      showLatest&&el('button',{className:'rf-fly',onClick:()=>open('chat')},
        latest.kind==='emoji'?el(Face,{text:latest.text}):el('span',{className:'limit'},latest.from.name+'　'+latest.text)))
  }
  function syncDelay(table,now) {
    const h=table?.hand
    if(!h||table.paused) return 560
    if(h.end&&now<h.revealUntil) return Math.min(120,h.revealUntil-now+45)
    if(!h.runout||table.insurance) return 200
    if(h.runout.voting) return 120
    // Fetch just after the server deals, with a short retry for timer drift.
    return Math.min(200,Math.max(55,h.deadline-now+45))
  }
  // perf20：桌面设置三页签（牌桌设置/快捷加注/系统设置），深色弹窗。
  // 桌面颜色/牌背/牌面/音效/人声走服务端 prefs；单位/快捷加注/预留开关
  // 存本机 localStorage（table-settings.js）。座位/房主/返回好友桌仍在
  // bundle 弹窗的下半部（本组件之后），不在这里重复。
  function Settings({open,go}) {
    const {me,api}=useRoom()
    const [tab,setTab]=useState(0)
    const [sel,setSel]=useState(0)
    const [,force]=React.useReducer(n=>n+1,0)
    React.useEffect(()=>subscribeTableSettings(force),[])
    const s=tableSettings()
    const prefs=me.prefs
    const setPref=patch=>api('prefs',patch)
    const setUnit=unit=>{saveTableSettings({unit});setPref({showBB:unit===2})}
    const unit=prefs.showBB?2:s.unit
    const seg=(options,value,onPick)=>el('div',{className:'ts-seg'},options.map(([v,label])=>
      el('button',{key:v,type:'button',className:value===v?'on':'','aria-pressed':value===v,
        onClick:()=>onPick(v)},label)))
    const toggle=(label,on,onFlip,reserved)=>el('button',{type:'button',className:'ts-switch',
      'aria-pressed':!!on,onClick:onFlip},
      el('span',{className:'ts-switch-text'},el('b',null,label),
        el('small',{className:on?'on':''},on?'已开启':'未开启',reserved?' · 预留':'')),
      el('i',{className:'ts-toggle'+(on?' on':'')},el('i')))
    const section=(title,body)=>el('div',{className:'ts-section'},el('h4',null,title),body)
    const backs=['碧绿','枣红','靛蓝','葡萄','玄黑','鎏金']
    const felts=[['经典绿','#067a5e'],['湖蓝','#126483'],['幽兰紫','#525386'],['丹霞红','#7a4148'],['龙之宝藏','#1c1a14']]
    const ratios=s.quickRatios[s.quickCount]
    const picked=Math.min(sel,ratios.length-1)
    const setRatio=value=>{
      const next={...s.quickRatios,[s.quickCount]:ratios.map((r,i)=>i===picked?value:r)}
      saveTableSettings({quickRatios:next})
    }
    const pages=[
      el('div',{key:'table',className:'ts-page'},
        section('记分牌显示单位',seg([[0,'常规数字'],[1,'单位“万”'],[2,'大盲“BB”']],unit,setUnit)),
        section('牌背设置',el('div',{className:'ts-backs'},backs.map((name,i)=>
          el('button',{key:name,type:'button',className:'ts-back'+(prefs.back===i?' on':''),
            'aria-label':'牌背 '+name,'aria-pressed':prefs.back===i,onClick:()=>setPref({back:i})},
            el(Back,{c:'',mini:true,back:i}),el('i',{className:'ts-radio'+(prefs.back===i?' on':'')}))))),
        section('牌面设置',el('div',{className:'ts-faces'},[[false,'经典双色'],[true,'四色大花色']].map(([four,label])=>
          el('button',{key:label,type:'button',className:'ts-face'+(!!prefs.four===four?' on':''),
            'aria-pressed':!!prefs.four===four,onClick:()=>setPref({four})},
            el('span',{className:'ts-face-cards'+(four?' four':'')},
              [['A','s'],['K','c'],['Q','d'],['J','h']].map(([rank,suit])=>
                el('i',{key:suit,className:'ts-mini lt-'+suit},rank,el('b',null,{s:'♠',h:'♥',c:'♣',d:'♦'}[suit])))),
            el('small',null,label))))),
        section('桌面风格',el('div',{className:'ts-felts'},felts.map(([name,color],i)=>
          el('button',{key:name,type:'button',className:'ts-felt'+(prefs.felt===i?' on':''),
            'aria-pressed':prefs.felt===i,onClick:()=>setPref({felt:i})},
            el('i',{style:{background:'radial-gradient(ellipse at 50% 42%,'+color+' 0 58%,#00000055 100%)'}}),
            el('small',null,name)))))),
      el('div',{key:'quick',className:'ts-page'},
        section('牌局按钮设置',el(React.Fragment,null,
          seg([[3,'3个按钮'],[4,'4个按钮'],[5,'5个按钮']],s.quickCount,
            n=>{saveTableSettings({quickCount:n});setSel(0)}),
          el('div',{className:'ts-ratios'},ratios.map((ratio,i)=>
            el('button',{key:i,type:'button',className:'ts-ratio'+(picked===i?' on':''),
              'aria-pressed':picked===i,onClick:()=>setSel(i)},
              el('small',null,'底池'),el('b',null,ratioLabel(ratio))))))),
        section('自定义底池比例',el('div',{className:'ts-slider'},
          el('div',{className:'ts-slider-value'},ratios[picked]+'%'),
          el('input',{type:'range',min:10,max:200,step:1,value:ratios[picked],
            'aria-label':'自定义底池比例','--range':((ratios[picked]-10)/190*100)+'%',
            style:{'--range':((ratios[picked]-10)/190*100)+'%'},
            onChange:e=>setRatio(Number(e.target.value))}),
          el('div',{className:'ts-slider-range'},el('span',null,'10%'),el('span',null,'200%')),
          el('button',{type:'button',className:'ts-reset',
            onClick:()=>saveTableSettings({quickRatios:{...s.quickRatios,
              [s.quickCount]:[...QUICK_DEFAULTS[s.quickCount]]},quickXbb:false,quickPotCall:true})},
            '↺ 恢复默认设置'))),
        section('其他设置',el('div',{className:'ts-switches'},
          toggle('翻前首次加注使用XBB',s.quickXbb,()=>saveTableSettings({quickXbb:!s.quickXbb})),
          toggle('底池计算包括跟注',s.quickPotCall,()=>saveTableSettings({quickPotCall:!s.quickPotCall}))))),
      el('div',{key:'system',className:'ts-page'},
        section('系统开关',el('div',{className:'ts-switches'},
          toggle('游戏音效',prefs.sound,()=>setPref({sound:!prefs.sound})),
          toggle('游戏人声',prefs.voice,()=>setPref({voice:!prefs.voice})))),
        section('功能开关',el('div',{className:'ts-switches'},
          toggle('松手加注',s.looseRaise,()=>saveTableSettings({looseRaise:!s.looseRaise}),true),
          toggle('抽好运',s.luckDraw,()=>saveTableSettings({luckDraw:!s.luckDraw}),true),
          toggle('猜手牌',s.guessHand,()=>saveTableSettings({guessHand:!s.guessHand}),true))))
    ]
    return el('div',{className:'ts-settings'},
      el('div',{className:'ts-tabs',role:'tablist'},['牌桌设置','快捷加注','系统设置'].map((name,i)=>
        el('button',{key:name,type:'button',role:'tab','aria-selected':tab===i,
          className:tab===i?'on':'',onClick:()=>setTab(i)},name))),
      pages[tab])
  }
  // perf27：规则弹窗删标题/关闭按钮与底部本桌信息，牌型 10 行一屏展示
  //（perf26 双页签：牌型 / 保险规则，深色弹窗）。
  // 牌面跟随用户四色偏好；保险内容为本游戏自己的规则（固定赔率表，
  // 与服务端 INSURANCE_ODDS_DEFAULT 一致，后台可调）。
  function Rules({mode}) {
    const {me}=useRoom()
    const [tab,setTab]=useState(0)
    const four=!!me?.prefs?.four
    const glyph={s:'♠',h:'♥',c:'♣',d:'♦'}
    // [名称, [[点数,花色,是否踢脚灰显],...]]，关键牌高亮、踢脚灰显。
    const hands=[
      ['皇家同花顺',[['A','s'],['K','s'],['Q','s'],['J','s'],['10','s']]],
      ['同花顺',[['K','h'],['Q','h'],['J','h'],['10','h'],['9','h']]],
      ['四条',[['A','s'],['A','h'],['A','c'],['A','d'],['K','s',1]]],
      ['葫芦',[['A','s'],['A','h'],['A','c'],['K','d'],['K','s']]],
      ['同花',[['A','s'],['K','s'],['J','s'],['9','s'],['7','s']]],
      ['顺子',[['A','s'],['K','h'],['Q','c'],['J','d'],['10','h']]],
      ['三条',[['A','s'],['A','h'],['A','c'],['Q','c',1],['K','s',1]]],
      ['两对',[['A','s'],['A','h'],['J','d'],['J','s'],['Q','c',1]]],
      ['对子',[['A','s'],['A','h'],['K','s',1],['Q','c',1],['J','d',1]]],
      ['高牌',[['A','s'],['K','s',1],['Q','c',1],['J','d',1],['9','d',1]]]
    ]
    const odds=[30,16,10,8,6,5,4,3.5,3,2.5,2.2,2,1.8,1.6,1.4]
    const card=([rank,suit,grey],i)=>el('i',{key:i,
      className:'rl-card lt-'+suit+(grey?' grey':'')},rank,el('b',null,glyph[suit]))
    const handsPage=el('div',{className:'rl-page'+(four?' four':'')},
      hands.map(([name,cards])=>el('div',{key:name,className:'rl-hand'},
        el('span',{className:'rl-cards'},cards.map(card)),el('b',null,name))),
      mode==='short'&&el('p',{className:'rl-note'},
        '短牌模式：牌组为 6–A，同花大于葫芦，A-6-7-8-9 为最小顺子。'),
      mode==='omaha'&&el('p',{className:'rl-note'},
        '奥马哈：必须用恰好 2 张底牌 + 3 张公共牌组成牌型。'))
    const li=(text,key)=>el('li',{key},text)
    const insurancePage=el('div',{className:'rl-page rl-text'},
      el('h4',null,'基本介绍'),
      el('ul',null,[
        '全下且无后续行动（所有未弃牌玩家都已全下或无需再下注）时，可购买保险；还有人能继续下注打边池时不提供。',
        '由最大底池的领先者购买；多人全下时按最大底池层判定，短筹码不在最大底池层内没有购买权；领先并列（牌型相同）时不提供。',
        '翻牌圈（保转牌）和转牌圈（保河牌）每轮都可购买：上一轮买过不影响下一轮，领先方变化时由新的领先者购买。',
        'Outs 是下一张能让任一对手反超你的牌，可逐张挑选购买（默认全选）；打平的牌不算 outs。'
      ].map(li)),
      el('h4',null,'赔率表'),
      el('p',null,'保费按固定赔率表计算，与概率无关：',
        el('b',{className:'rl-hl'},'保费 = 保障额度 ÷ 赔率，向上取整'),
        '。保障额度可自选（最高为最大底池），也可把 outs 拆成两组分别投保、任一组命中都赔付该组保障额度。'),
      el('div',{className:'rl-odds'},
        odds.map((o,i)=>el('span',{key:i},el('small',null,(i+1)+' 张'),el('b',null,'1 : '+o)))),
      el('p',{className:'rl-note'},'超过 15 张 outs 按 1 : 1.4 计算。赔率表可在后台保险管理中调整，已弹出的报价按弹出时赔率锁定。'),
      el('h4',null,'详细规则'),
      el('ul',null,[
        '命中赔付：购买的 outs 在下一张牌发出即赔付保障额度，与最终胜负无关；两轮都买、两轮都可赔付。',
        '保费预付：先从身后筹码扣除，不足部分记为保险欠款，从本手赢款、后续补码/带入或离桌退款中收取，筹码不会变负。',
        '保险与发两次互斥，同一手只能选一种。',
        'SNG 比赛不提供保险；陪练领先时不弹购买。',
        '购买窗口 15 秒，超时或离桌视为放弃本轮，下一轮仍可购买。'
      ].map(li)))
    return el('div',{className:'rl-rules'},
      el('div',{className:'ts-tabs rl-tabs',role:'tablist'},
        ['牌型','保险规则'].map((name,i)=>el('button',{key:name,type:'button',role:'tab',
          'aria-selected':tab===i,className:tab===i?'on':'',onClick:()=>setTab(i)},name))),
      tab?insurancePage:handsPage)
  }

  // perf29：点击头像的玩家资料卡（参考图：深绿半透明卡片）。
  // 数据走服务端 playerCard 命令（性别/签名/钻石/生涯聚合数据）；
  // 陪练无账号数据，用本桌 score 兜底。表情点击发到牌桌聊天并关闭；
  // 自己签名可点笔编辑（profile 命令）；他人保留好友/屏蔽/备注入口。
  function PlayerCard({p:player,close}) {
    const {me,api,go,tell,s:state}=useRoom()
    const self=me.id===player.id
    const bot=String(player.id).startsWith('bot')
    const [card,setCard]=useState(null)
    const [busy,setBusy]=useState(false)
    const [editing,setEditing]=useState(false)
    const [bio,setBio]=useState('')
    const [noteOpen,setNoteOpen]=useState(false)
    const [note,setNote]=useState(()=>me.notes[player.id]||{tag:0,alias:'',memo:''})
    React.useEffect(()=>{
      if(bot) return
      let live=true
      // 静默请求：api() 会把错误弹 toast，旧服务端无 playerCard 时点自己
      // 头像会弹「不能选择自己」；这里直连 /api，失败回落本桌 score。
      fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({cmd:'playerCard',id:player.id,view:'',
          nonce:Math.random().toString(36).slice(2)+Date.now()})})
        .then(r=>r.json()).then(d=>{if(live&&d?.result)setCard(d.result)}).catch(()=>{})
      return ()=>{live=false}
    },[player.id])
    const roomScore=state?.table?.scores?.find(x=>x.id===player.id)
    const stats=card?.stats||roomScore||{hands:0,won:0,vpip:0,sd:0,sdWon:0}
    const pct=(a,b)=>b?Math.round(a/b*100)+'%':'—'
    const gender=card?.gender||(self?me.gender:'')
    const bioText=card?.bio??(self?me.bio:'')
    const diamond=card?.diamond??(self?me.wallet?.diamond:undefined)
    const quickFaces=['😡','😈','🤮','🙂','🥺','😍','😎','😭','😜','🤔']
    async function sendFace(text) {
      if(busy||!state?.table) return
      setBusy(true)
      try {await api('chat',{room:state.table.id,kind:'emoji',text}); close()}
      catch(e){tell(e.message)} finally {setBusy(false)}
    }
    async function saveBio() {
      if(busy) return
      setBusy(true)
      try {
        await api('profile',{name:me.name,avatar:me.avatar,gender:me.gender,bio:bio.trim()})
        setCard(c=>c?{...c,bio:bio.trim()}:c); setEditing(false); tell('签名已保存')
      } catch(e){tell(e.message)} finally {setBusy(false)}
    }
    const stat=(label,value)=>el('div',{className:'pc-stat',key:label},
      el('small',null,label),el('b',null,value))
    return el(Popup,{title:'玩家资料',className:'pc-card',close},
      el('div',{className:'pc-head'},
        el(Avatar,{p:player,size:5.2}),
        el('div',{className:'pc-id'},
          el('div',{className:'pc-name'},
            gender==='男'&&el('span',{className:'pc-gender male','aria-label':'男'},'♂'),
            gender==='女'&&el('span',{className:'pc-gender female','aria-label':'女'},'♀'),
            el('b',null,me.notes[player.id]?.alias||player.name)),
          bot?el('div',{className:'pc-sub'},'电脑陪练'):
            el('div',{className:'pc-sub'},
              el('span',{className:'pc-idtag'},'ID'),player.id,
              diamond!=null&&el('span',{className:'pc-diamond'},'💎 ',diamond)),
          !bot&&(editing?
            el('div',{className:'pc-bio-edit'},
              el('input',{value:bio,maxLength:100,placeholder:'写一句自我介绍','aria-label':'个人签名',
                onChange:e=>setBio(e.target.value)}),
              el('button',{type:'button',disabled:busy,onClick:saveBio},'保存')):
            el('div',{className:'pc-bio'},
              el('span',null,'签名：'+(bioText||'这家伙很懒，什么信息都没留')),
              self&&el('button',{type:'button','aria-label':'编辑签名',
                onClick:()=>{setBio(bioText||'');setEditing(true)}},'✎'))))),
      el('div',{className:'pc-stats'},
        stat('总手数',format(stats.hands||0)),
        stat('胜率',pct(stats.won||0,stats.hands||0)),
        stat('入池率',pct(stats.vpip||0,stats.hands||0)),
        stat('摊牌胜率',pct(stats.sdWon||0,stats.sd||0))),
      state?.table&&el('div',{className:'pc-faces'},
        quickFaces.map(text=>el('button',{key:text,type:'button','aria-label':text,
          disabled:busy,onClick:()=>sendFace(text)},el(Face,{text})))),
      !self&&!bot&&el('div',{className:'pc-actions'},
          el('button',{type:'button',className:'pc-action',onClick:async()=>{
            if(me.friends.includes(player.id)){close();go('dm/'+player.id)}
            else {await api('friend',{id:player.id});tell('好友申请已发送');close()}
          }},me.friends.includes(player.id)?'发消息':'加为好友'),
          el('button',{type:'button',className:'pc-action',onClick:()=>setNoteOpen(!noteOpen)},'备注'),
          el('button',{type:'button',className:'pc-action',onClick:async()=>{
            await api('block',{id:player.id});close()
          }},me.blocks.includes(player.id)?'解除屏蔽':'屏蔽')),
      noteOpen&&!self&&!bot&&el('div',{className:'pc-note'},
        el('input',{placeholder:'备注昵称',value:note.alias,maxLength:20,
          onChange:e=>setNote({...note,alias:e.target.value})}),
        el('textarea',{placeholder:'私密笔记',value:note.memo,maxLength:200,
          onChange:e=>setNote({...note,memo:e.target.value})}),
        el('select',{'aria-label':'玩家标签',value:note.tag,
          onChange:e=>setNote({...note,tag:Number(e.target.value)})},
          [[0,'无'],[1,'谨慎'],[2,'激进'],[3,'稳健'],[4,'宽松']].map(([v,label])=>
            el('option',{key:v,value:v},label))),
        el('button',{type:'button',className:'pc-action',onClick:async()=>{
          await api('note',{id:player.id,...note});tell('已保存');close()
        }},'保存备注')))
  }

  return {syncDelay,canReveal,seatPosition, Live, presetAmount, Center, Tools, Menu, TableChat, Reactions, Palette, Face, Settings, Rules, PlayerCard,
    ...rebuyView({React,useRoom,useDialog,translate:t,format})}
}
