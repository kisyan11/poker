export function rebuyView({React,useRoom,useDialog,translate:t,format}) {
  const el=React.createElement
  function useSeatAction(room,seat,player,pending,open,cmd,locate) {
    const {tell}=useRoom()
    const joining=React.useRef(false)
    return async index=>{
      if(joining.current) return
      const {rules}=room
      if(room.closed||room.stop) return tell('牌局已结束')
      if(rules.mode==='sng'&&room.started) return tell('比赛已开始，不能再次入座')
      if(pending) return open('requests')
      if(seat) {
        return open('buy')
      }
      const target=index??Array.from({length:rules.seats},(_,i)=>i).find(i=>!room.seats.some(s=>s.seat===i))
      if(target==null) return tell('当前已满桌')
      joining.current=true
      try {
        const gps=rules.gps?await locate():undefined
        const accepted=await cmd('buy',{seat:target,amount:rules.minBuy,seatOnly:true,gps})
        tell(accepted?'已入座':'申请已提交，等待审核')
      } catch(error) {
        tell(error.message||'入座失败，请重试')
      } finally {
        joining.current=false
      }
    }
  }
  // The seat is settled by the server. An all-in player's live stack can still recover.
  function useAutoRebuy(room,seat,player,pending,panel,busy,open) {
    const shown=React.useRef(false)
    const score=seat&&room.scores.find(s=>s.id===seat.id)
    const capped=room.rules.cap>0&&(score?.buy||0)>=room.rules.cap
    const eligible=seat?.stack===0&&!seat.leaving&&!room.closed&&!room.stop&&!pending&&!capped&&
      room.rules.mode!=='sng'&&!(room.opened&&player)
    React.useEffect(()=>{
      if(!seat||seat.stack>0) {shown.current=false;return}
      if(!eligible||shown.current||busy) return
      if(panel==='buy') {shown.current=true;return}
      if(panel||document.querySelector('[role="dialog"]')) return
      shown.current=true
      open(seat.seat)
    })
  }
  function Rebuy({room,close,value,change,max,busy,submit,valid}) {
    const {me}=useRoom()
    const UNIT=200
    const [wallet,setWallet]=React.useState(false)
    const ref=useDialog(close)
    const {rules}=room
    const low=Math.min(Math.max(UNIT,Math.floor(rules.minBuy/UNIT)*UNIT),max)
    const amount=Number(value)
    const limit=max<1
    const big=Number((amount/(room.hand?.bb||rules.bb||1)).toFixed(2))
    const pct=max>low?Math.min(100,Math.max(0,(amount-low)*100/(max-low))):0
    const approval=rules.approval&&!room.admin
    const handPlayer=room.hand?.players.find(p=>p.id===me.id)
    const live=!!room.hand&&!room.hand.end&&!!handPlayer&&!handPlayer.folded
    const folded=!!room.hand&&!room.hand.end&&!!handPlayer&&handPlayer.folded
    const info=limit?'累计带入已达到上限':approval?'提交后等待房主审核':rules.gps?'确认带入时需验证位置':folded?'已弃牌，补码立即生效':live?'本手进行中登记的补码，将在下一手发牌时生效':'确认后带入记分牌，下手生效'
    return el('div',{className:'rf-rebuy-mask',onClick:e=>{if(e.target===e.currentTarget&&!busy)close()}},
      el('section',{className:'rf-rebuy',ref,role:'dialog','aria-modal':true,'aria-label':t('补充记分牌'),tabIndex:-1},
        el('div',{className:'rb-tabs'},['钻石','记分牌'].map((text,i)=>el('button',{key:text,'aria-pressed':wallet===(i===0),onClick:()=>setWallet(i===0)},t(text)))),
        wallet?el(React.Fragment,null,
          el('strong',{className:'rb-amount'},format(me.wallet.diamond)),
          el('span',{className:'rb-title'},t('模拟钻石余额')),
          el('p',{className:'rb-tip'},t('本桌使用记分牌，带入时不扣除钻石')),
          el('button',{className:'rb-submit',onClick:()=>setWallet(false)},t('返回记分牌'))):
        el(React.Fragment,null,
          el('input',{className:'rb-amount',type:'number',inputMode:'numeric','aria-label':t('带入记分牌'),min:low,max,step:UNIT,
            value:limit?0:value,disabled:limit||busy,onFocus:e=>e.target.select(),onChange:e=>change(e.target.value)}),
          el('span',{className:'rb-bb'},'('+big,el('small',null,' BB'),')'),
          el('span',{className:'rb-title'},t('带入记分牌')),
          el('input',{className:'rb-slider',type:'range',min:low,max,step:UNIT,value:Math.max(low,Math.min(max,Math.round(amount/UNIT)*UNIT)),
            'aria-label':t('选择带入金额'),disabled:busy||low>=max,style:{'--filled':pct+'%'},onChange:e=>change(Number(e.target.value))}),
          el('div',{className:'rb-limits'},el('button',{disabled:limit||busy,onClick:()=>change(low)},t('最小')),el('button',{disabled:limit||busy,onClick:()=>change(max)},t('最大'))),
          el('p',{className:'rb-tip'},t(valid||limit?info:'请输入 '+low+' 到 '+max+' 之间 200 的倍数（每次增加 200）')),
          el('button',{className:'rb-submit',disabled:!valid||busy||limit,onClick:submit},t(busy?'正在提交…':approval?'申请带入':'带入')))))
  }
  return {Rebuy,useAutoRebuy,useSeatAction}
}
