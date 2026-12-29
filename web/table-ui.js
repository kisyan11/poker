import {liveTable} from './live-table.js?v=27'
import {rebuyView} from './rebuy.js?v=13'
import {playGameSound,preloadGameSounds} from './game-audio.js?v=7'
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
  function TableChat({t:room,close,cmd}) {
    return el(Drawer,{t:room,side:'left',title:'牌桌聊天',close},
      el(Chat,{table:true,lines:room.chat,send:message=>cmd('chat',message)}))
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
    return el('div',{className:inline?'rf-time':'rf-clock',role:'timer','aria-label':title,title},
      inline&&el('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','aria-hidden':true},
        el('circle',{cx:12,cy:12,r:10}),el('path',{d:'M12 6v7h5',strokeLinecap:'round',strokeLinejoin:'round'})),
      tournament&&!inline&&el('small',null,title),
      el('span',null,display),
      room.paused&&el('small',{className:'rf-paused'},t('已暂停')))
  }
  function Center({room,invite,showScore,pot}) {
    const {tell}=useRoom()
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
          el('button',{className:'code-link',title:t('复制房间 ID'),onClick:()=>copy(room.id,tell)},
            el(Chip),blindText(rules),el(Lock),room.id),
          el(Clock,{room,inline:true})),
        el('span',{className:'limit'},'<'+room.name+'>'),
        el('button',{onClick:invite,title:t('邀请好友')},location.host)))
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
    function icon(key,label,onClick,badge) {
      return el('button',{className:'rf-tool rf-'+key,'aria-label':t(label),title:t(label),onClick},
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
        icon('add','邀请好友',invite),
        icon('cart',review?'实时战绩':seat?'补充筹码':'直接入座',()=>review?open('ranking'):buy()),
        icon('history','牌局记录',()=>open('reviews'))),
      el('button',{className:'rf-shield','aria-label':t('安全卫士'),title:t('安全卫士'),
        onClick:()=>help('安全卫士','本桌由本地服务洗牌、发牌并校验行动。旁观者和对手只能查看公开的底牌。'+
          (room.rules.gps?'本桌已开启位置和 IP 限制。':''))},
        el('svg',{viewBox:'0 0 40 46',fill:'none'},
          el('path',{d:'M2 7Q12 7 20 2Q28 7 38 7V22Q38 38 20 44Q2 38 2 22Z',fill:'#38e2dc',stroke:'#63fff3'}),
          el('path',{d:'M5 10Q15 9 20 5V22H5ZM20 22H35Q35 35 20 41Z',fill:'#efffff'}))),
      live&&!room.hand.runout&&!player.folded&&player.stack>0&&el(LiveActions,{room,player,...controls}),
      el('footer',{className:'rf-bottom'+(showActions?' with-actions':'')},
        el('div',{className:'rf-row'},
          icon('rank','实时排名',()=>open('ranking')),
          icon('message','牌桌聊天',()=>open('chat')),
          el('div',{className:'rf-status'},returning?
            el('button',{className:'rf-return',type:'button',onClick:()=>api('away',{room:room.id})},t('回到牌桌')):
            vote?el('span',{className:'turn-hint lt-run-hint'},t(canChoose?'全下后发两次？':'等待全下玩家选择'),' · ',seconds,'s'):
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
  return {syncDelay,canReveal,seatPosition, Live, presetAmount, Center, Tools, Menu, TableChat, Reactions, Palette, Face,
    ...rebuyView({React,useRoom,useDialog,translate:t,format})}
}
