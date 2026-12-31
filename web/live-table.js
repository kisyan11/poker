import {playActionVoice,playGameSound,preloadGameSounds} from './game-audio.js?v=8'
import {tableSettings,subscribeTableSettings,formatUnit,quickAmount,ratioLabel,BB_PRESETS} from './table-settings.js?v=1'

// Render the current hand using only the viewer's public table state.
export function liveTable({React, useRoom, translate:t, Avatar, Back, Plus, format, cardName, Center, seatPosition}) {
  const el=React.createElement
  const tags={check:'让牌',fold:'弃牌',timeout:'弃牌',call:'跟注',raise:'加注',allin:'全下',bet:'下注',time:'延时'}
  const suits={
    d:'M20 0L39 22 20 44 1 22Z',
    h:'M20 42C18 38 1 24 1 12C1 -1 16 -3 20 8C24 -3 39 -1 39 12C39 24 22 38 20 42Z',
    s:'M20 0C22 4 39 17 39 25C39 36 28 38 22 31L27 43H13L18 31C12 38 1 36 1 25C1 17 18 4 20 0Z',
    c:'M20 1A10 10 0 0 1 26 19A10 10 0 1 1 22 32L27 43H13L18 32A10 10 0 1 1 14 19A10 10 0 0 1 20 1Z'
  }
  function pip(suit,transform) {
    return el('path',{d:suits[suit],transform,fill:'currentColor'})
  }
  const FaceCard=React.memo(function FaceCard({rank}) {
    return el('g',{transform:'translate(24 20)',stroke:'#592d23',strokeWidth:1,strokeLinejoin:'round'},
      el('path',{d:'M0 68L3 47 12 40 14 29 9 10H36V68Z',fill:'currentColor'}),
      el('path',{d:'M16 12C29 7 40 21 36 38L28 48 23 39 17 42 17 35 10 34 9 29 6 29 10 21V14Z',fill:'#ffe2b2'}),
      el('path',{d:'M20 11Q19 21 30 28L26 35Q38 34 37 20L31 9Z',fill:'#e9ab31'}),
      el('path',{d:'M10 14L3 2 14 6 16 1 23 6 30 1 35 6 39 1 36 14Z',fill:'#ffd154'}),
      el('path',{d:'M10 10H36M11 19L17 20M11 31H15M4 51L23 70M8 46L31 70',fill:'none'}),
      el('circle',{cx:13,cy:23,r:1.4,fill:'#221916'}),
      rank==='K'&&el('path',{d:'M11 33Q21 35 25 30L27 42 17 49Z',fill:'#e8a53c'}),
      rank==='Q'&&el('path',{d:'M2 60L-6 39M-6 40C-18 40 -13 33 -10 34C-11 26 -3 26 -3 33C5 29 4 40 -6 40Z',fill:'#f3bd31'}),
      rank==='J'&&el('path',{d:'M3 60L-8 25 -2 30 7 59Z',fill:'#bbb'}))
  })
  // Card 只依赖 code/marked 与 prefs.back（牌背）/prefs.four（四色）；prefs 每次同步都是新对象，
  // 不能按引用比较。无关 prefs 变化时多渲染一次也无妨，宁可多渲染不可漏。
  const Card=React.memo(function Card({code,prefs,marked}) {
    if(!code) return el('span',{className:'lt-back'},el(Back,{c:'',mini:true,back:prefs.back}))
    const [rank,suit]=code
    return el('svg',{viewBox:'0 0 60 88',className:'lt-card lt-'+suit+(prefs.four?' four':'')+(marked?' marked':''),
      role:'img','aria-label':cardName(code)},
      el('text',{x:rank==='T'?1:5,y:27,textLength:rank==='T'?24:13,lengthAdjust:'spacingAndGlyphs',fill:'currentColor'},rank==='T'?'10':rank),
      pip(suit,'translate(6 29) scale(.41)'),
      'JQK'.includes(rank)?el(FaceCard,{rank}):pip(suit,'translate(20 42) scale(.94 1.02)'))
  },(a,b)=>a.code===b.code&&!!a.marked===!!b.marked&&
    a.prefs?.back===b.prefs?.back&&a.prefs?.four===b.prefs?.four)
  // Chip/Ring 无 props，memo 后首次渲染外永不重渲染。
  const Chip=React.memo(function Chip() {
    return el('svg',{viewBox:'0 0 24 24',className:'lt-chip','aria-hidden':true},
      el('circle',{cx:12,cy:12,r:11,fill:'#00b9ad',stroke:'#006d62'}),
      el('circle',{cx:12,cy:12,r:9,stroke:'white',strokeWidth:3.6,strokeDasharray:'5.3 4.125',fill:'none'}),
      el('circle',{cx:12,cy:12,r:6,stroke:'#efffff',fill:'none'}))
  })
  // ---- 操作乐观更新 ----
  // Live 与 LiveActions 在 bundle 里是兄弟组件（Live 直挂、LiveActions 经 Tools），
  // 没有共同的手写父组件可放 state；但两者都由本工厂创建、工厂只调用一次，
  // 故乐观状态放工厂闭包共享，订阅者用 forceUpdate 重渲染。Seat 不订阅，
  // 由 Live 以 opt prop 只传给 hero 座（其余座恒 null，不破坏 memo 命中）。
  // intent: {key,handId,street,moves,kind,tagKind,delta,bet,stack,generic}
  // key=hand.id|street|moves.length 是失效键：服务端快照只要 moves 增长（自己
  // 本次动作已被记录，或街/手变化），intent 在渲染期即判无效、以服务端为准，
  // 不依赖清理 effect 的时序。delta/bet/stack 为点击瞬间按 choices 语义算出的
  // 增量/本轮下注/剩余筹码（语义核对见 NOTES-table.md），与服务端 pay() 一致，
  // 故确认瞬间数字不变、无闪烁。generic=true 表示只知道"已行动"（确认弹窗确认、
  // 键盘、预行动自动触发、加注滑杆确认等绕过 LiveActions 点击的路径，见
  // LiveActions 的 busy 边沿检测），不猜 kind/金额，只隐藏按钮与倒计时。
  let optimistic=null, pendingIntent=null, optimisticTimer=0
  const optimisticListeners=new Set()
  function setOptimistic(next) {
    if(optimistic===next) return
    optimistic=next
    window.clearTimeout(optimisticTimer)
    // 3 秒无确认自动回滚：网络挂死/响应丢失时不把界面永久留在预测态。
    // 正常确认远快于此（act 响应本身带快照，sync 轮询 120-200ms 兜底）。
    if(next) optimisticTimer=window.setTimeout(()=>setOptimistic(null),3000)
    for(const listener of [...optimisticListeners]) listener()
  }
  function useOptimistic() {
    const [,force]=React.useReducer(n=>n+1,0)
    React.useEffect(()=>{
      optimisticListeners.add(force)
      return ()=>{optimisticListeners.delete(force)}
    },[])
    return optimistic
  }
  function optimisticKey(h) {return h.id+'|'+h.street+'|'+h.moves.length}
  function validOptimistic(room,meId) {
    const h=room.hand
    return optimistic&&optimistic.key===optimisticKey(h)&&h.turn===meId&&!h.end?optimistic:null
  }
  function timerVars(room,now) {
    const left=Math.max(0,room.hand.deadline-now)
    return {'--remaining':Math.min(1,left/(room.rules.turnTime*1000))*360+'deg',
      '--ring':left<=5000?'#ff4144':left<=12000?'#ffdb47':'#bde553'}
  }
  const Ring=React.memo(function Ring() {return el('i',{className:'lt-ring','aria-hidden':true},el('i'))})
  function canReveal(room,player,now,index) {
    const h=room.hand
    return !!(h?.end&&player&&!player.show&&!room.paused&&now<(h.revealUntil??room.next)&&
      (index===undefined||!player.revealedCards?.includes(index)))
  }
  // Seat 不能自己 useRoom()：bundle 里只有一个 context，Provider 的 value 是内联对象且
  // now 每秒更新，context 变化会绕过 React.memo 强制重渲染，memo 等于没加。所以 me/now
  // 改由 Live 以 props 传入，Seat 本体不再订阅 context，是否重渲染全由下面的比较函数决定。
  // 比较原则：宁可多渲染不可漏字段。seat/player 按全部自有字段逐项比较（数组逐元素，
  // 嵌套对象引用不同就重渲染），将来服务端给 seat/player 加字段也不会漏；room/hand 只挑
  // Seat 实际用到的字段，且尽量比较派生值（如是否轮到本座），避免 turn/deadline 这类
  // 每手多次变化的原始值让全部座位陪跑。amount/showPlayer/showCard 的函数引用每次都变，
  // 不比较引用，但它们闭包捕获的值必须纳入比较，否则跳过渲染会留下旧闭包：
  // amount 捕获 prefs.showBB 与 hand.bb，showCard 捕获 hand.id 与 room.id，
  // showPlayer 捕获 room.admin 与 me.id（bundle 里据此决定打开哪种资料页），
  // 另外 t() 的语言由 prefs.language 决定。详见 live-notes.md 的字段清单。
  function sameValue(a,b) {
    if(Object.is(a,b)) return true
    return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&
      a.every((value,i)=>Object.is(value,b[i]))
  }
  function sameFields(a,b) {
    if(a===b) return true
    if(!a||!b) return false
    const keys=new Set([...Object.keys(a),...Object.keys(b)])
    for(const key of keys) if(!sameValue(a[key],b[key])) return false
    return true
  }
  // 本座在本街最后一个带标签的动作 kind（Seat 里 tag 的来源），无 player 时不关心。
  function seatActionKind({room,seat,player}) {
    const h=room.hand
    return player?h.moves.findLast(m=>m.id===seat.id&&m.street===h.street&&tags[m.kind])?.kind||'':''
  }
  // now 只通过两个离散结果影响 Seat 的 React 渲染，逐项取桶后比较，now 本身
  // 每秒变化不会触发重渲染：亮牌窗口是否还开着（canReveal 的
  // now<revealUntil??next）；补码动画是否还在等结算飞筹码（waitTopUp，翻转时
  // 必须重渲染让对应 layout effect 执行）。
  // active 座位的秒数文字与倒计时环（角度+颜色档）不再进桶：Live 的 rAF
  // （50ms 节流）直接写 .lt-seconds 的 textContent 与环的 --remaining/--ring，
  // active 座位因此不再被每秒 tick 拖动重渲染。Seat 渲染时的 seconds/
  // timerVars 只是首帧初值，rAF 首帧即校正；标签页隐藏时 rAF 暂停、秒数停在
  // 旧值（不可见），恢复可见后 rAF 立即重画。deadline 变化（延时 +15s/换人）
  // 由 rAF effect 的依赖重启绘制，不靠 Seat 重渲染。
  function seatNowKey({room,player,motion,now}) {
    const h=room.hand
    return [
      now<(h.revealUntil??room.next)?1:0,
      h.end&&player?.won>0&&!motion&&now<h.end+1700?1:0
    ].join('|')
  }
  function seatPropsEqual(a,b) {
    const ha=a.room.hand, hb=b.room.hand
    return a.index===b.index&&a.point[0]===b.point[0]&&a.point[1]===b.point[1]&&
      // motion 引用变化（开始/结束飞筹码）必须重渲染：receiving 类、bet 锚点与
      // 补码 layout effect 的依赖都看它；同一引用期间 bets/payout 不会被原地修改。
      a.motion===b.motion&&
      // 乐观 intent 只传 hero 座、其余恒 null；intent 对象创建后不原地修改，
      // 身份变化（出现/回滚/确认清除）必须穿透 memo 刷新 hero 座，
      // 其他座位 null===null 不受影响。
      a.opt===b.opt&&
      sameFields(a.seat,b.seat)&&sameFields(a.player,b.player)&&
      a.room.id===b.room.id&&a.room.admin===b.room.admin&&
      a.room.paused===b.room.paused&&a.room.insurance===b.room.insurance&&
      a.room.rules.mode===b.room.rules.mode&&a.room.rules.turnTime===b.room.rules.turnTime&&
      (a.room.scores?.find(score=>score.id===a.seat.id)?.fish||0)===
        (b.room.scores?.find(score=>score.id===b.seat.id)?.fish||0)&&
      ha.id===hb.id&&ha.end===hb.end&&ha.street===hb.street&&
      ha.dealer===hb.dealer&&ha.bb===hb.bb&&
      // turn/choices 只比较与本座相关的派生布尔值：别人行动时无关座位不用陪跑，
      // deadline 只经 seatNowKey 的秒数桶进入比较（见上）。
      (ha.turn===a.seat.id)===(hb.turn===b.seat.id)&&
      (a.seat.id===a.me.id&&!!ha.choices)===(b.seat.id===b.me.id&&!!hb.choices)&&
      a.me.id===b.me.id&&
      (a.me.notes[a.seat.id]?.alias||'')===(b.me.notes[b.seat.id]?.alias||'')&&
      a.me.prefs.back===b.me.prefs.back&&a.me.prefs.four===b.me.prefs.four&&
      a.me.prefs.showBB===b.me.prefs.showBB&&a.me.prefs.language===b.me.prefs.language&&
      a.unit===b.unit&&
      seatNowKey(a)===seatNowKey(b)&&
      seatActionKind(a)===seatActionKind(b)
  }
  function SeatView({room,seat,player,index,point,amount,showPlayer,showCard,motion,me,now,opt}) {
    const h=room.hand, hero=seat.id===me.id, [x,y]=point
    const active=h.turn===seat.id&&!h.end&&!room.paused&&!room.insurance
    // 乐观已行动：hero 不再按 acting/active 显示（头像与动作标签立即出现、
    // 倒计时环与秒数消失），与服务端确认后的画面一致，确认时不闪烁。
    const acting=hero&&active&&!!h.choices&&!opt
    const shownActive=active&&!opt
    const folded=!!player?.folded||opt?.kind==='fold'
    const name=me.notes[seat.id]?.alias||seat.name
    const action=player&&h.moves.findLast(m=>m.id===seat.id&&m.street===h.street&&tags[m.kind])
    const win=!!h.end&&player?.won>0&&player.stack>player.start
    // 乐观标签与真实标签同样式同文案（fold 与真实一致：标签位显示名字、
    // 弃牌由 folded 遮罩呈现）；generic intent 不猜标签，显示名字。
    const tag=seat.leaving?'待离座':seat.out?'暂离':seat.away?'离线':folded?'':win&&!hero?'+'+amount(player.stack-player.start):
      opt?.tagKind?tags[opt.tagKind]:shownActive||h.end?'':player?.stack===0?'全下':action?tags[action.kind]:''
    const seconds=Math.max(0,Math.ceil((h.deadline-now)/1000))
    const cards=player?.hole||[]
    const revealed=!!(player?.show||player?.revealedCards?.length)
    const allRevealed=!!(player?.show||cards.length&&cards.every((_,i)=>player?.revealedCards?.includes(i)))
    const label=hero&&canReveal(room,player,now)&&!allRevealed?t('点击单张亮牌'):
      revealed&&h.end&&!player.nameOfHand?t('已亮牌'):null
    const rank=player?.currentRank||player?.nameOfHand
    const dealer=player&&seat.seat===h.dealer
    const bet=opt?opt.bet:player?.bet
    const side=x!==50
    const position={left:x+'%',top:y+'%'}
    const receiving=motion&&h.end&&player?.won>0
    const topUpSeq=seat.topUpSeq||0
    const topUpSeen=React.useRef(topUpSeq)
    const [topUpRoll,setTopUpRoll]=React.useState(null)
    const [topUpTick,setTopUpTick]=React.useState(0)
    const [topUpPending,setTopUpPending]=React.useState(null)
    React.useLayoutEffect(()=>{
      if(topUpSeq===topUpSeen.current) return
      const fresh=topUpSeq>topUpSeen.current
      topUpSeen.current=topUpSeq
      if(!fresh||window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const value=!h.end&&player?player.stack:seat.stack
      setTopUpTick(0)
      setTopUpPending({from:Math.max(0,value-(seat.topUpAmount||0)),to:value})
    },[topUpSeq])
    // 获奖玩家在结算飞筹码到达、余额即将显现时再开始滚动补码金额。
    const waitTopUp=!!(h.end&&player?.won>0&&!motion&&now<h.end+1700)
    React.useLayoutEffect(()=>{
      if(!topUpPending||waitTopUp) return
      if(h.end&&player?.won>0&&motion){
        const timer=window.setTimeout(()=>{
          setTopUpRoll({...topUpPending,start:performance.now()})
          setTopUpPending(null)
        },Math.max(0,(motion.payout||0)+660))
        return ()=>window.clearTimeout(timer)
      }
      setTopUpRoll({...topUpPending,start:performance.now()})
      setTopUpPending(null)
    },[topUpPending,waitTopUp,motion,h.end,player?.won])
    React.useEffect(()=>{
      if(!topUpRoll) return
      let frame=0
      const step=time=>{
        const p=Math.min(1,(time-topUpRoll.start)/650)
        setTopUpTick(p)
        if(p<1) frame=requestAnimationFrame(step)
        else setTopUpRoll(null)
      }
      frame=requestAnimationFrame(step)
      return ()=>cancelAnimationFrame(frame)
    },[topUpRoll])
    const stackValue=!h.end&&player?player.stack:seat.stack
    const shownStack=topUpRoll?Math.round(topUpRoll.from+(topUpRoll.to-topUpRoll.from)*(1-Math.pow(1-topUpTick,3))):opt?opt.stack:stackValue
    return el('div',{'data-seat':seat.seat,className:'lt-seat '+(hero?'hero ':index===0?'lt-bottom ':side?'lt-side ':'lt-top ')+
      (x>50?'right ':'')+(folded?'folded ':'')+(acting?'acting ':'')+(win?'won ':''),
      style:{...position,...(shownActive?timerVars(room,now):{})}},
      !acting&&el('button',{className:'lt-profile',onClick:()=>showPlayer(seat),'aria-label':name+' 的资料',title:name},
        el('span',{className:'lt-label'+(tag?' tagged':''),
          'data-action':tag==='弃牌'?'fold':tag==='加注'||tag==='下注'?'raise':tag==='全下'?'allin':win&&!hero?'win':''},tag?t(tag):name),
        el(Avatar,{p:seat,size:3.46}),
        folded&&el('span',{className:'lt-folded-mask'},t('弃牌')),
        shownActive&&el(React.Fragment,null,el(Ring),el('span',{className:'lt-seconds'},seconds+'s')),
        seat.bot&&el('span',{className:'lt-bot'},t('陪练')),
        room.rules.mode==='squid'&&el('span',{className:'lt-fish'},'🦑'+(room.scores.find(s=>s.id===seat.id)?.fish||0))),
      !hero&&((!h.end&&!player?.folded)||revealed)&&cards.length>0&&el('div',{className:'lt-pocket'+(cards.some(Boolean)?' open':'')},
        cards.map((code,i)=>el(Card,{key:i,code,prefs:me.prefs}))),
      hero&&cards.length>0&&el('div',{className:'lt-hole','data-count':cards.length},
        cards.map((code,i)=>{
          const available=!!code&&canReveal(room,player,now,i)
          const shown=!!(player?.show||player?.revealedCards?.includes(i))
          return el(available?'button':'span',{key:i,type:available?'button':undefined,
            className:'lt-reveal-card'+(shown?' shown':''),
            ...(available?{onClick:()=>showCard(i),title:t('点击亮牌'),
              'aria-label':t('亮出')+' '+cardName(code)}:{'aria-label':code?cardName(code):t('手牌未显示')})},
            el(Card,{code,prefs:me.prefs,marked:h.end&&player.bestCards?.includes(code)}))
        })),
      hero&&el('div',{className:'lt-rank'+(label?' lt-reveal-label':'')},label||(folded?t('弃牌'):rank?t(rank==='一对'?'对子':rank):'')),
      // perf19：摊牌后非 hero 亮牌玩家座位下显示牌型，结算时一眼看清大小。
      !hero&&h.end&&revealed&&player?.nameOfHand&&
        el('div',{className:'lt-rank lt-show-rank'},t(player.nameOfHand==='一对'?'对子':player.nameOfHand)),
      el('div',{className:'lt-stack'+(receiving?' lt-receiving':'')+(topUpRoll&&!receiving?' lt-topup-roll':'')},el('span',null,amount(shownStack)),
        hero&&seat.pendingBuy>0&&el('span',{key:seat.pendingBuy,className:'lt-pending-buy'},'+'+amount(seat.pendingBuy)+' '+t('待生效')),
        dealer&&(!h.end||!hero)&&el('b',{title:t('庄家')},'D')),
      dealer&&hero&&!!h.end&&el('b',{className:'lt-dealer',title:t('庄家')},'D'),
      !!bet&&!h.end?el('div',{className:'lt-bet'},el(Chip),amount(bet)):
        motion?.bets.has(seat.id)&&el('i',{className:'lt-bet lt-anchor','aria-hidden':true}))
  }
  // SeatView 内的 hooks（补码动画的 useRef/useState/useLayoutEffect/useEffect）不受 memo
  // 影响：内部 setState 照常重渲染；跳过渲染只发生在 props 经上面比较确认无变化时，
  // 而 topUpSeq/topUpAmount（seat 全字段）、waitTopUp 桶、motion 引用、hand.end、
  // player.won 都在比较内，触发动画的任何变化都会先引起一次重渲染，effect 不会被跳过。
  const Seat=React.memo(SeatView,seatPropsEqual)
  function roundResult(room,seat,player,now) {
    const h=room.hand
    if(room.paused||room.closed||now>=(h?.revealUntil??(room.next||h?.end+5500))) return null
    if(!h?.end||!seat||!player||player.folded||!player.won||player.seat!==seat.seat) return null
    const gain=player.stack-player.start
    if(gain<0) return null
    const pots=h.pots.filter(p=>!p.refund&&p.winners.includes(player.id))
    if(!pots.length) return null
    return {gain,win:gain>0&&pots.some(p=>p.winners.length===1)}
  }
  function Award({room,result,amount,showScore,peek,player}) {
    const {me}=useRoom()
    const h=room.hand
    const delta=(result.gain>0?'+':'')+amount(result.gain)
    return el(React.Fragment,null,
      el('button',{className:'lt-result lt-award',onClick:showScore,'aria-label':t('本手结算')},
        el('span',{role:'status'},
          result.win?el('img',{src:'./art/win-title.png',alt:'YOU WIN!',draggable:false}):
            el('strong',null,t('平分底池')),
          el('b',null,delta),
          // perf19：获奖横幅带上自己的牌型，不用猜靠什么赢的。
          player?.nameOfHand&&el('small',{className:'lt-award-hand'},
            t(player.nameOfHand==='一对'?'对子':player.nameOfHand)))),
      h.boards[0].length<5&&el('button',{className:'lt-after lt-peek',onClick:peek},
        el('span',null,t(room.peeked?'查看余牌':'偷偷看牌')),
        el('small',null,room.peeked?t('已查看'):me.wallet.peek?t('看牌卡 ×1'):t('模拟钻石 ×1'))),
      null)
  }
  // Animate a phase change once. Joining a table mid-result must not replay it.
  function useChipMotion(h) {
    const previous=React.useRef(null)
    const [motion,setMotion]=React.useState(null)
    const running=!!h.runout
    React.useLayoutEffect(()=>{
      const before=previous.current
      previous.current={id:h.id,street:h.street,cards:h.boards[0].length,running}
      const gathering=running&&!before?.running
      if(!before||before.id!==h.id||(!gathering&&before.street>=h.street)||window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setMotion(null)
        return
      }
      // roundBet includes the last call even when the server deals in the same update.
      const bets=new Map()
      for(const move of h.moves) {
        if(!before.running&&move.street===before.street&&move.roundBet>0) bets.set(move.id,move.roundBet)
        if(move.kind==='refund') {
          const left=(bets.get(move.id)||0)-move.value
          if(left>0) bets.set(move.id,left)
          else bets.delete(move.id)
        }
      }
      if(h.end) {
        for(const p of h.players) if(p.bet>0) bets.set(p.id,p.bet)
        // A final uncalled raise is returned before its chips reach the pot.
        for(const move of h.moves) if(move.kind==='refund') {
          const remaining=(bets.get(move.id)||0)-move.value
          if(remaining>0) bets.set(move.id,remaining)
          else bets.delete(move.id)
        }
      }
      if(!bets.size&&!h.end) {
        setMotion(null)
        return
      }
      const gather=bets.size?460:0
      const payout=gather+(h.boards[0].length>before.cards?245:80)
      setMotion({id:h.id,street:h.street,bets,gather,payout,cards:before.cards})
      const timer=setTimeout(()=>setMotion(null),h.end?payout+1100:gather+360)
      return ()=>clearTimeout(timer)
    },[h.id,h.street,running])
    return motion?.id===h.id&&motion.street===h.street?motion:null
  }
  function ChipFlights({room,motion,amount}) {
    const layer=React.useRef(null)
    const h=room.hand
    // Measure real anchors: seat offsets and the hero's balance differ in landscape.
    React.useLayoutEffect(()=>{
      const root=layer.current, stage=root.parentElement
      const place=()=>{
        const bounds=root.getBoundingClientRect()
        const pot=stage.querySelector('.lt-collected').getBoundingClientRect()
        const x=pot.left+pot.width/2, y=pot.top+pot.height/2
        for(const chip of root.children) {
          const seat=stage.querySelector('.lt-seat[data-seat="'+chip.dataset.seat+'"]')
          const winning=chip.classList.contains('to-winner')
          const anchor=seat?.querySelector(winning?'.lt-stack':'.lt-bet')
          if(!anchor) continue
          const box=anchor.getBoundingClientRect()
          const dx=box.left+box.width/2-x, dy=box.top+box.height/2-y
          chip.style.left=(x-bounds.left+(winning?0:dx))+'px'
          chip.style.top=(y-bounds.top+(winning?0:dy))+'px'
          const targetX=winning?dx:-dx, targetY=winning?dy:-dy
          const distance=Math.hypot(targetX,targetY)||1
          const curve=Math.min(distance*.17,bounds.width*.2)
          chip.style.setProperty('--dx',targetX+'px')
          chip.style.setProperty('--dy',targetY+'px')
          chip.style.setProperty('--mx',(targetX*.5-targetY/distance*curve)+'px')
          chip.style.setProperty('--my',(targetY*.5+targetX/distance*curve)+'px')
        }
      }
      place()
      const observer=new ResizeObserver(place)
      observer.observe(root)
      return ()=>observer.disconnect()
    },[motion])
    const flights=[]
    for(const p of h.players) {
      if(!room.seats.some(s=>s.id===p.id&&s.seat===p.seat)) continue
      const flight=(value,winning)=>el('div',{key:(winning?'win':'bet')+p.id,'data-seat':p.seat,
        className:'lt-chip-flight'+(winning?' to-winner':'')},el(Chip),el('span',null,amount(value)))
      if(motion.bets.has(p.id)) flights.push(flight(motion.bets.get(p.id),false))
      // won sums all awarded pot shares, excluding uncalled chips returned to the player.
      if(h.end&&p.won>0) flights.push(flight(p.won,true))
    }
    return el('div',{ref:layer,className:'lt-chip-layer','aria-hidden':true},flights)
  }
  function Live({room,invite,showScore,sit,showPlayer,peek,showCard}) {
    const {me,now,api}=useRoom()
    const [,forceSettings]=React.useReducer(n=>n+1,0)
    React.useEffect(()=>subscribeTableSettings(forceSettings),[])
    const optState=useOptimistic()
    const h=room.hand, rules=room.rules, mine=room.seats.find(s=>s.id===me.id)
    const opt=validOptimistic(room,me.id)
    // 快照已确认/失效（moves 增长、换街、换手、turn 离开）后清掉残留 intent，
    // 避免它在 3 秒超时前被误认；渲染期 validOptimistic 已先行判无效，
    // 这里只是回收状态。音效不提前播：仍由下方 moves 增长的 effect 在确认
    // 快照到达时播一次，避免与快照音效重复、也避免失败回滚时播错动作。
    React.useEffect(()=>{
      if(optState&&!opt) setOptimistic(null)
    },[optState,opt])
    const soundState=React.useRef(null)
    const timeWarned=React.useRef("")
    React.useEffect(()=>{
      const previous=soundState.current
      const current={hand:h.id,moves:h.moves.length,turn:h.turn,ended:!!h.end}
      soundState.current=current
      preloadGameSounds(me.prefs.sound)
      if(!previous||!me.prefs.sound) return
      if(previous.hand!==current.hand){
        playGameSound('deal-card')
        return
      }
      if(previous.moves<current.moves){
        const added=h.moves.slice(previous.moves)
        for(const move of added){
          if(move.kind==='deal'){
            playGameSound(move.board?.length===3?'flop-card':'street-card')
            continue
          }
          const player=h.players.find(p=>p.id===move.id)
          const seat=player?.seat??0
          if(move.kind==='check'){
            playGameSound('check')
            playActionVoice('check',seat,me.prefs.voice!==false)
          }else if(move.kind==='fold'){
            playGameSound('fold')
            playActionVoice('fold',seat,me.prefs.voice!==false)
          }else if(move.kind==='timeout'){
            playGameSound('time-warning')
          }else if(['bet','raise','call','allin'].includes(move.kind)){
            playGameSound('chips-to-table')
            playActionVoice(move.kind,seat,me.prefs.voice!==false)
          }
        }
      }
      if(previous.turn!==me.id&&current.turn===me.id) playGameSound('player-turn')
      if(!previous.ended&&current.ended){
        const won=h.players.some(p=>p.id===me.id&&p.won>0)
        if(h.pot>0) playGameSound('chips-to-pot')
        if(won) window.setTimeout(()=>playGameSound('win'),350)
        else playGameSound('loss')
      }
      // 只在手牌/动作数/轮次/结束状态变化时执行，不再每次渲染都跑。
    },[h.id,h.moves.length,h.turn,h.end,me.id,me.prefs.sound])
    // 倒计时还剩 5 秒的提示依赖 now，单独成 effect（now 每秒更新，5 秒窗口足够命中）。
    React.useEffect(()=>{
      if(!me.prefs.sound) return
      const timedDeadline=!h.end&&!room.paused&&(h.turn||h.runout?.voting)?h.deadline:0
      const timeLeft=timedDeadline-now
      if(timedDeadline&&timeLeft>0&&timeLeft<=5000){
        const warnKey=h.id+"|"+timedDeadline
        if(timeWarned.current!==warnKey){
          timeWarned.current=warnKey
          playGameSound('time-over')
        }
      }
    },[now,h.id,h.end,h.deadline,h.turn,room.paused,me.prefs.sound])
    const clockOffset=React.useRef(now-Date.now())
    React.useLayoutEffect(()=>{clockOffset.current=now-Date.now()},[now])
    // 行动倒计时环用 rAF 每帧更新（不触发 React 重渲染），避免 500ms 跳一下。
    React.useEffect(()=>{
      if(!h.turn||h.end||room.paused||room.insurance||room.closed) return
      const seatNo=room.seats.find(s=>s.id===h.turn)?.seat
      const total=Math.max(1,room.rules.turnTime*1000)
      const seat=seatNo===undefined?null:document.querySelector('.rf-live .lt-seat[data-seat="'+seatNo+'"]')
      // 容器一并纳入：弃牌按钮 ::before 的 conic 渐变用容器上的 --remaining，
      // 只写环元素时它每秒才跳一格（LiveActions 的 timerVars 按 now 更新）。
      const rings=Array.from(document.querySelectorAll('.rf-live .lt-ring, .lt-controls .lt-ring, .lt-controls.my-turn'))
      const secNode=seat?.querySelector('.lt-seconds')
      let frame=0,lastPaint=0
      const paint=(ts)=>{
        if(ts-lastPaint<50){frame=requestAnimationFrame(paint);return}
        lastPaint=ts
        const left=Math.max(0,h.deadline-(Date.now()+clockOffset.current))
        const tint=left<=5000?'#ff4144':left<=12000?'#ffdb47':'#bde553'
        for(const el of rings){
          if(!el) continue
          el.style.setProperty('--remaining',Math.min(1,left/total)*360+'deg')
          el.style.setProperty('--ring',tint)
        }
        if(secNode){const text=Math.max(0,Math.ceil(left/1000))+'s';if(secNode.textContent!==text)secNode.textContent=text}
        if(left>0) frame=requestAnimationFrame(paint)
      }
      frame=requestAnimationFrame(paint)
      return ()=>cancelAnimationFrame(frame)
    },[h.id,h.turn,h.deadline,h.end,room.paused,room.insurance,room.closed,room.rules.turnTime])
    const motion=useChipMotion(h)
    const ts=tableSettings()
    const amount=n=>formatUnit(n,me.prefs.showBB?2:ts.unit,h.bb,format)
    const collected=h.pot-h.players.reduce((sum,p)=>sum+p.bet,0)
    const count=rules.seats
    const boards=h.boards.filter(b=>b.length)
    const double=h.boards.length===2
    const player=h.players.find(p=>p.id===me.id)
    const result=roundResult(room,mine,player,now)
    const award=!!result
    const active=mine&&h.players.some(p=>p.id===me.id)&&!h.end&&!room.closed&&!room.paused&&!room.insurance
    const note=room.paused?'房主暂停中':room.closed?'已结算':h.end&&room.next?'下一手 '+Math.max(0,Math.ceil((room.next-now)/1000))+'s':
      h.end?room.note||'等待入座':rules.mode==='mushroom'?'🍄 蘑菇池 '+amount(room.pool):rules.mode==='squid'?'🦑 本轮 '+room.scores.reduce((n,s)=>n+s.fish,0)+' 只':''
    return el('section',{className:'board-stage playing rf-live size-'+count+(active||award?'':' aux')+(double?' double':'')+
      (h.runout?.voting&&!room.paused?' lt-voting':'')+(award?' lt-won':''),
      style:motion?{'--gather-time':motion.gather+'ms','--payout-start':motion.payout+'ms'}:undefined},
      award&&el(Award,{key:h.id,room,result,amount,showScore,peek,player}),
      motion&&el(ChipFlights,{key:h.id+'-'+h.street,room,motion,amount}),
      el('div',{className:'table-center'},
        // 底池预增 delta；lt-collected 不变（服务端 pot 与 hero bet 同增 delta，
        // collected=pot-Σbet 恒定），确认时数字与服务端一致、不跳变。
        el(Center,{room,invite,showScore,pot:award?null:amount(h.pot+(opt?.delta||0))}),
        !h.end&&collected>0?el('div',{className:'lt-collected'},el(Chip),amount(collected)):
          motion&&el('i',{className:'lt-collected lt-anchor','aria-hidden':true}),
        el('div',{className:'lt-board'},boards.map((b,i)=>el('div',{className:'lt-cards',key:i},
          double&&el('span',{className:'lt-run-number','aria-label':t(i?'第二次':'第一次')},i+1),
          b.map((code,j)=>el('span',{key:h.id+code,className:'dealt'+(motion?.gather&&j>=motion.cards?' lt-pending':'')},
            el(Card,{code,prefs:me.prefs})))))),
        !award&&el('div',{className:'lt-notes'},
          !!h.end&&el('button',{className:'lt-result',onClick:showScore},
            h.players.filter(p=>p.won).map(p=>p.name+(p.nameOfHand?'（'+t(p.nameOfHand==='一对'?'对子':p.nameOfHand)+'）':'')+' +'+amount(p.won)).join(' · ')),
          note&&el('span',null,t(note)),
          // perf19：结算展示停留更久（摊牌 5.5s），看清了可点「下一手」跳过；
          // 服务端 end+1.2s 前不受理，保飞筹码动画。旧服务端无此命令时 api
          // 会 toast 报错，展示照常走完，不影响牌局。
          !!h.end&&room.next&&mine&&!room.paused&&!room.closed&&
            el('button',{className:'lt-skip',onClick:()=>api('skipReveal',{room:room.id})},t('下一手')+' ▸'))),
      Array.from({length:count},(_,index)=>{
        const key=(index+(mine?.seat??0))%count
        const point=seatPosition(count,index,false)
        const seat=room.seats.find(p=>p.seat===key)
        if(!seat) return rules.mode==='sng'&&room.started?null:el('button',{key,className:'free-seat',disabled:!!room.closed,
          style:{left:point[0]+'%',top:point[1]+'%'},'aria-label':'空位'+(mine?' · 邀请好友':''),
          onClick:()=>mine?invite():sit(key)},el(Plus))
        return el(Seat,{key,index,room,seat,point,amount,unit:me.prefs.showBB?2:ts.unit,showPlayer,showCard,motion,me,now,
          opt:seat.id===me.id?opt:null,player:h.players.find(p=>p.id===seat.id&&p.seat===key)})
      }))
  }

  function presetAmount(hand,choices,ratio) {
    const pot=hand.pot+choices.call
    const increment=Math.floor(pot*ratio)
    return Math.max(choices.min,Math.min(choices.max,choices.target+increment))
  }
  function LiveActions({room,player,act,openRaise,queued,setQueued,busy,extend}) {
    const {me,now}=useRoom()
    const [,forceSettings]=React.useReducer(n=>n+1,0)
    React.useEffect(()=>subscribeTableSettings(forceSettings),[])
    const optState=useOptimistic()
    const h=room.hand,c=h.choices
    const opt=c?validOptimistic(room,player.id):null
    // bundle 的 act() 不返回 Promise（同步函数，内部 async 发送、失败由 api
    // 统一 toast、finally 复位 busy），无法 .catch 感知失败；改用 busy 边沿：
    // busy 上升=一次 act 真正发出（覆盖确认弹窗确认、键盘 f/c、预行动自动
    // 触发、加注滑杆确认这些绕过本组件点击的路径），此时若还没有乐观状态，
    // 用待确认 intent（见 fire）或 generic"已行动"补上；busy 下降且快照仍
    // 是同一失效键（moves 未增长、choices 还在）=服务端拒绝/网络失败，
    // 立即回滚恢复按钮。成功时 act 响应快照在 busy 复位前已应用（api 先
    // setState 再返回），失效键必然已变，不会误回滚；响应被乱序守卫丢弃时，
    // 已应用的更新快照同样包含本次动作，结论不变。
    const busySeen=React.useRef(busy)
    React.useEffect(()=>{
      const was=busySeen.current
      busySeen.current=busy
      if(!was&&busy){
        if(c&&!opt){
          const pending=pendingIntent&&pendingIntent.key===optimisticKey(h)&&
            Date.now()-pendingIntent.at<30000?pendingIntent:null
          setOptimistic(pending||{key:optimisticKey(h),handId:h.id,street:h.street,
            moves:h.moves.length,kind:'acted',tagKind:'',delta:0,
            bet:player.bet,stack:player.stack,generic:true})
        }
        pendingIntent=null
      }else if(was&&!busy){
        if(c&&optState&&optState.key===optimisticKey(h)) setOptimistic(null)
        pendingIntent=null
      }
    },[busy])
    // 点击即乐观呈现，金额语义与服务端 choices/action/pay 一致：
    // call 的增量=choices.call（=min(stack,price-bet)，短跟时服务端记 allin）；
    // raise 的 amount 是本轮下注总额（含已投），增量=amount-player.bet，
    // price 为 0 时服务端记 bet（下注）否则 raise（加注），投空记 allin；
    // allin 增量=player.stack。fold/check 增量 0。
    // 开了 prefs.confirm 时 allin、以及可过牌时的 fold 会先弹确认框、act
    // 尚未发出，此时只登记 pendingIntent 不乐观呈现，用户确认后由上面的
    // busy 上升边沿补上；取消则 pendingIntent 在下次点击/开滑杆/失效键
    // 变化/30 秒后被丢弃（极端情况：取消后 30 秒内用键盘行动会误用该
    // intent 的标签，确认快照到达即纠正，金额只影响预测显示不影响发牌）。
    const fire=(kind,amount)=>{
      if(busy||opt) return
      const delta=kind==='call'?c.call:kind==='raise'?amount-player.bet:
        kind==='allin'?player.stack:0
      const intent={key:optimisticKey(h),handId:h.id,street:h.street,
        moves:h.moves.length,kind,delta,bet:player.bet+delta,
        stack:player.stack-delta,at:Date.now(),
        tagKind:kind==='fold'||kind==='check'?kind:
          delta>=player.stack&&delta>0?'allin':kind==='call'?'call':c.target?'raise':'bet'}
      if(me.prefs.confirm&&(kind==='allin'||kind==='fold'&&!c.call)) pendingIntent=intent
      else setOptimistic(intent)
      act(kind,amount)
    }
    if(opt) {
      return el('div',{className:'lt-controls my-turn lt-acted',style:timerVars(room,now),'aria-live':'polite'},
        el('button',{className:'lt-round table-action acted',disabled:true},
          opt.tagKind?el('b',null,t(tags[opt.tagKind])):null,t('已行动')))
    }
    if(!c) {
      const facing=h.players.some(p=>p.bet>player.bet)
      const choices=[['fold','让或弃'],facing?['call','跟任何注']:['check','自动让牌']]
      return el('div',{className:'lt-controls waiting-turn'},choices.map(([key,label])=>
        el('button',{className:'lt-round pre-action '+key,key,'aria-pressed':queued===key,
          onClick:()=>setQueued(queued===key?'':key)},t(label))))
    }
    const all=player.stack+player.bet
    const shortCall=c.call===player.stack
    const raiseLabel=c.canRaise&&c.min===all?'全下':c.target?'加注':'下注'
    const extended=h.moves.some(m=>m.id===player.id&&m.kind==='time')
    const callLabel=shortCall?'全下':c.call?'跟注':'让牌'
    return el('div',{className:'lt-controls my-turn',style:timerVars(room,now)},
      c.canRaise&&c.min<all&&el('div',{className:'lt-presets'},
        (()=>{const ts=tableSettings()
          const xbb=ts.quickXbb&&h.street===0&&c.target<=h.bb
          const items=xbb?BB_PRESETS.slice(0,ts.quickCount).map(m=>({label:m+'BB',small:'加注',
            n:Math.max(c.min,Math.min(c.max,Math.round(h.bb*m)))}))
            :ts.quickRatios[ts.quickCount].map(ratio=>({label:ratioLabel(ratio),small:t('底池'),
              n:quickAmount(h,c,ratio,ts.quickPotCall)}))
          return items.map((item,i)=>el('button',{key:i,disabled:busy,
            'aria-label':item.small+' '+item.label+' · '+format(item.n),
            onClick:()=>fire(item.n===all?'allin':'raise',item.n)},
            el('span',null,el('small',null,item.small),item.label),el('b',null,format(item.n))))})()),
      el('button',{className:'lt-round table-action fold',disabled:busy,onClick:()=>fire('fold'),title:'F'},
        el(Ring),t('弃牌')),
      el('button',{className:'lt-round table-action raise',disabled:busy||!c.canRaise,
        onClick:()=>c.min===all?fire('allin'):(pendingIntent=null,openRaise(c.min)),title:c.canRaise?'R':t('已封注')},t(raiseLabel)),
      el('button',{className:'lt-round table-action call',disabled:busy,title:'C',
        onClick:()=>fire(shortCall?'allin':c.call?'call':'check')},
        c.call>0&&el('b',null,format(c.call)),t(callLabel)),
      !extended&&el('button',{className:'lt-extend',disabled:busy,'aria-label':t('延长 15 秒'),onClick:extend},
        el('span',null,'+15s'),el('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:2},
          el('circle',{cx:12,cy:14,r:9}),el('path',{d:'M12 8v6h6M2 6l4-4m12 0 4 4'}))))
  }
  return {Live,LiveActions,presetAmount,roundResult,canReveal}
}
