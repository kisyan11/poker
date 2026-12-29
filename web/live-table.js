import {playActionVoice,playGameSound,preloadGameSounds} from './game-audio.js?v=7'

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
  function FaceCard({rank}) {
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
  }
  function Card({code,prefs,marked}) {
    if(!code) return el('span',{className:'lt-back'},el(Back,{c:'',mini:true,back:prefs.back}))
    const [rank,suit]=code
    return el('svg',{viewBox:'0 0 60 88',className:'lt-card lt-'+suit+(prefs.four?' four':'')+(marked?' marked':''),
      role:'img','aria-label':cardName(code)},
      el('text',{x:rank==='T'?1:5,y:27,textLength:rank==='T'?24:13,lengthAdjust:'spacingAndGlyphs',fill:'currentColor'},rank==='T'?'10':rank),
      pip(suit,'translate(6 29) scale(.41)'),
      'JQK'.includes(rank)?el(FaceCard,{rank}):pip(suit,'translate(20 42) scale(.94 1.02)'))
  }
  function Chip() {
    return el('svg',{viewBox:'0 0 24 24',className:'lt-chip','aria-hidden':true},
      el('circle',{cx:12,cy:12,r:11,fill:'#00b9ad',stroke:'#006d62'}),
      el('circle',{cx:12,cy:12,r:9,stroke:'white',strokeWidth:3.6,strokeDasharray:'5.3 4.125',fill:'none'}),
      el('circle',{cx:12,cy:12,r:6,stroke:'#efffff',fill:'none'}))
  }
  function timerVars(room,now) {
    const left=Math.max(0,room.hand.deadline-now)
    return {'--remaining':Math.min(1,left/(room.rules.turnTime*1000))*360+'deg',
      '--ring':left<=5000?'#ff4144':left<=12000?'#ffdb47':'#bde553'}
  }
  function Ring() {return el('i',{className:'lt-ring','aria-hidden':true},el('i'))}
  function canReveal(room,player,now,index) {
    const h=room.hand
    return !!(h?.end&&player&&!player.show&&!room.paused&&now<(h.revealUntil??room.next)&&
      (index===undefined||!player.revealedCards?.includes(index)))
  }
  function Seat({room,seat,player,index,point,amount,showPlayer,showCard,motion}) {
    const {me,now}=useRoom()
    const h=room.hand, hero=seat.id===me.id, [x,y]=point
    const active=h.turn===seat.id&&!h.end&&!room.paused&&!room.insurance
    const acting=hero&&active&&!!h.choices
    const name=me.notes[seat.id]?.alias||seat.name
    const action=player&&h.moves.findLast(m=>m.id===seat.id&&m.street===h.street&&tags[m.kind])
    const win=!!h.end&&player?.won>0&&player.stack>player.start
    const tag=seat.leaving?'待离座':seat.out?'暂离':seat.away?'离线':player?.folded?'':win&&!hero?'+'+amount(player.stack-player.start):
      active||h.end?'':player?.stack===0?'全下':action?tags[action.kind]:''
    const seconds=Math.max(0,Math.ceil((h.deadline-now)/1000))
    const cards=player?.hole||[]
    const revealed=!!(player?.show||player?.revealedCards?.length)
    const allRevealed=!!(player?.show||cards.length&&cards.every((_,i)=>player?.revealedCards?.includes(i)))
    const label=hero&&canReveal(room,player,now)&&!allRevealed?t('点击单张亮牌'):
      revealed&&h.end&&!player.nameOfHand?t('已亮牌'):null
    const rank=player?.currentRank||player?.nameOfHand
    const dealer=player&&seat.seat===h.dealer
    const bet=player?.bet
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
    const shownStack=topUpRoll?Math.round(topUpRoll.from+(topUpRoll.to-topUpRoll.from)*(1-Math.pow(1-topUpTick,3))):stackValue
    return el('div',{'data-seat':seat.seat,className:'lt-seat '+(hero?'hero ':index===0?'lt-bottom ':side?'lt-side ':'lt-top ')+
      (x>50?'right ':'')+(player?.folded?'folded ':'')+(acting?'acting ':'')+(win?'won ':''),
      style:{...position,...(active?timerVars(room,now):{})}},
      !acting&&el('button',{className:'lt-profile',onClick:()=>showPlayer(seat),'aria-label':name+' 的资料',title:name},
        el('span',{className:'lt-label'+(tag?' tagged':''),
          'data-action':tag==='弃牌'?'fold':tag==='加注'||tag==='下注'?'raise':tag==='全下'?'allin':win&&!hero?'win':''},tag?t(tag):name),
        el(Avatar,{p:seat,size:3.46}),
        player?.folded&&el('span',{className:'lt-folded-mask'},t('弃牌')),
        active&&el(React.Fragment,null,el(Ring),el('span',{className:'lt-seconds'},seconds+'s')),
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
      hero&&el('div',{className:'lt-rank'+(label?' lt-reveal-label':'')},label||(player?.folded?t('弃牌'):rank?t(rank==='一对'?'对子':rank):'')),
      el('div',{className:'lt-stack'+(receiving?' lt-receiving':'')+(topUpRoll&&!receiving?' lt-topup-roll':'')},el('span',null,amount(shownStack)),
        hero&&seat.pendingBuy>0&&el('span',{key:seat.pendingBuy,className:'lt-pending-buy'},'+'+amount(seat.pendingBuy)+' '+t('待生效')),
        dealer&&(!h.end||!hero)&&el('b',{title:t('庄家')},'D')),
      dealer&&hero&&!!h.end&&el('b',{className:'lt-dealer',title:t('庄家')},'D'),
      !!bet&&!h.end?el('div',{className:'lt-bet'},el(Chip),amount(bet)):
        motion?.bets.has(seat.id)&&el('i',{className:'lt-bet lt-anchor','aria-hidden':true}))
  }
  function roundResult(room,seat,player,now) {
    const h=room.hand
    if(room.paused||room.closed||now>=(h?.revealUntil??(room.next||h?.end+3000))) return null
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
          el('b',null,delta))),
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
    const {me,now}=useRoom()
    const h=room.hand, rules=room.rules, mine=room.seats.find(s=>s.id===me.id)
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
            playActionVoice('check',seat)
          }else if(move.kind==='fold'){
            playGameSound('fold')
            playActionVoice('fold',seat)
          }else if(move.kind==='timeout'){
            playGameSound('time-warning')
          }else if(['bet','raise','call','allin'].includes(move.kind)){
            playGameSound('chips-to-table')
            playActionVoice(move.kind,seat)
          }
        }
      }
      if(previous.turn!==me.id&&current.turn===me.id) playGameSound('player-turn')
      // 轮到玩家操作/保险/全下投票的倒计时还剩 5 秒时提示一次。
      const timedDeadline=!h.end&&!room.paused&&(h.turn||h.runout?.voting)?h.deadline:0
      const timeLeft=timedDeadline-now
      if(timedDeadline&&timeLeft>0&&timeLeft<=5000){
        const warnKey=h.id+"|"+timedDeadline
        if(timeWarned.current!==warnKey){
          timeWarned.current=warnKey
          playGameSound('time-over')
        }
      }
      if(!previous.ended&&current.ended){
        const won=h.players.some(p=>p.id===me.id&&p.won>0)
        if(h.pot>0) playGameSound('chips-to-pot')
        if(won) window.setTimeout(()=>playGameSound('win'),350)
        else playGameSound('loss')
      }
    })
    const clockOffset=React.useRef(now-Date.now())
    React.useLayoutEffect(()=>{clockOffset.current=now-Date.now()},[now])
    // 行动倒计时环用 rAF 每帧更新（不触发 React 重渲染），避免 500ms 跳一下。
    React.useEffect(()=>{
      if(!h.turn||h.end||room.paused||room.insurance||room.closed) return
      const seatNo=room.seats.find(s=>s.id===h.turn)?.seat
      const total=Math.max(1,room.rules.turnTime*1000)
      const seat=seatNo===undefined?null:document.querySelector('.rf-live .lt-seat[data-seat="'+seatNo+'"]')
      const rings=Array.from(document.querySelectorAll('.rf-live .lt-ring, .lt-controls .lt-ring'))
      const secNode=seat?.querySelector('.lt-seconds')
      let frame=0,lastPaint=0
      const paint=(ts)=>{
        if(ts-lastPaint<33){frame=requestAnimationFrame(paint);return}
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
    const amount=n=>me.prefs.showBB?format(n/h.bb)+' BB':format(n)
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
        el(Center,{room,invite,showScore,pot:award?null:amount(h.pot)}),
        !h.end&&collected>0?el('div',{className:'lt-collected'},el(Chip),amount(collected)):
          motion&&el('i',{className:'lt-collected lt-anchor','aria-hidden':true}),
        el('div',{className:'lt-board'},boards.map((b,i)=>el('div',{className:'lt-cards',key:i},
          double&&el('span',{className:'lt-run-number','aria-label':t(i?'第二次':'第一次')},i+1),
          b.map((code,j)=>el('span',{key:h.id+code,className:'dealt'+(motion?.gather&&j>=motion.cards?' lt-pending':'')},
            el(Card,{code,prefs:me.prefs})))))),
        !award&&el('div',{className:'lt-notes'},
          !!h.end&&el('button',{className:'lt-result',onClick:showScore},
            h.players.filter(p=>p.won).map(p=>p.name+' +'+amount(p.won)).join(' · ')),
          note&&el('span',null,t(note)))),
      Array.from({length:count},(_,index)=>{
        const key=(index+(mine?.seat??0))%count
        const point=seatPosition(count,index,false)
        const seat=room.seats.find(p=>p.seat===key)
        if(!seat) return rules.mode==='sng'&&room.started?null:el('button',{key,className:'free-seat',disabled:!!room.closed,
          style:{left:point[0]+'%',top:point[1]+'%'},'aria-label':'空位'+(mine?' · 邀请好友':''),
          onClick:()=>mine?invite():sit(key)},el(Plus))
        return el(Seat,{key,index,room,seat,point,amount,showPlayer,showCard,motion,player:h.players.find(p=>p.id===seat.id&&p.seat===key)})
      }))
  }

  function presetAmount(hand,choices,ratio) {
    const pot=hand.pot+choices.call
    const increment=Math.floor(pot*ratio)
    return Math.max(choices.min,Math.min(choices.max,choices.target+increment))
  }
  function LiveActions({room,player,act,openRaise,queued,setQueued,busy,extend}) {
    const {now}=useRoom()
    const h=room.hand,c=h.choices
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
        [[1,3],[1,2],[2,3],[1,1]].map(([a,b],i)=>{
          const fraction=b===1?'1':a+'/'+b
          const n=presetAmount(h,c,a/b)
          return el('button',{key:i,disabled:busy,'aria-label':t('底池')+' '+fraction+' · '+format(n),
            onClick:()=>act(n===all?'allin':'raise',n)},el('span',null,el('small',null,t('底池')),fraction),el('b',null,format(n)))
        })),
      el('button',{className:'lt-round table-action fold',disabled:busy,onClick:()=>act('fold'),title:'F'},
        el(Ring),t('弃牌')),
      el('button',{className:'lt-round table-action raise',disabled:busy||!c.canRaise,
        onClick:()=>c.min===all?act('allin'):openRaise(c.min),title:c.canRaise?'R':t('已封注')},t(raiseLabel)),
      el('button',{className:'lt-round table-action call',disabled:busy,title:'C',
        onClick:()=>act(shortCall?'allin':c.call?'call':'check')},
        c.call>0&&el('b',null,format(c.call)),t(callLabel)),
      !extended&&el('button',{className:'lt-extend',disabled:busy,'aria-label':t('延长 15 秒'),onClick:extend},
        el('span',null,'+15s'),el('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:2},
          el('circle',{cx:12,cy:14,r:9}),el('path',{d:'M12 8v6h6M2 6l4-4m12 0 4 4'}))))
  }
  return {Live,LiveActions,presetAmount,roundResult,canReveal}
}
