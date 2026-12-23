'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { paidWorkspacePlanIds, type PlanChangeQuote, type PlanChangeResult, type WorkspacePlanId } from '@salesmora/contracts';
import { getWorkspacePlan } from '@salesmora/domain';
import { CloseOutlined } from '@salesmora/ui';
import { planChangeData as copy } from './plan-change.data';
export interface PlanChangeProps {
 mode?:'plan'|'cancel';onUndo?:()=>void;
 currentPlan:WorkspacePlanId;quote?:PlanChangeQuote;result?:PlanChangeResult;pending?:boolean;error?:string;paymentContent?:ReactNode;
 onPreview:(plan:WorkspacePlanId)=>void;onConfirm:(acknowledgeAiDisconnect?:true)=>void;onRefresh:()=>void;onClose:()=>void;onBack:()=>void;
}
export function PlanChange({mode='plan',onUndo,currentPlan,quote,result,pending=false,error,paymentContent,onPreview,onConfirm,onRefresh,onClose,onBack}:PlanChangeProps){
 const [acknowledgedQuote,setAcknowledgedQuote]=useState<string>();
 const downgrade=quote?.kind==='downgrade';
 const acknowledged=downgrade && acknowledgedQuote===quote.id;
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus();},[quote?.id,result?.status]);
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
 const id=useId();const money=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
 const button='inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-line bg-paper px-4 py-3 text-sm font-semibold text-primary hover:bg-canvas disabled:cursor-not-allowed disabled:text-muted focus-visible:focus-ring';
 const primary=`${button} seafoam-action enabled:hover:bg-none enabled:hover:bg-seafoam-dark disabled:bg-none disabled:border-line disabled:bg-line disabled:text-muted`;
 const expired=quote&&!result&&new Date(quote.expiresAt).getTime()<=now;
 return <section aria-labelledby={`${id}-title`} className="grid min-w-0 gap-6 rounded-2xl border border-primary bg-paper p-6 sm:p-8">
  <header className="flex flex-wrap items-start justify-between gap-4"><div><h2 ref={heading} id={`${id}-title`} tabIndex={-1} className="m-0 text-2xl font-semibold text-ink focus-visible:focus-ring">{mode==='cancel'?copy.cancelTitle:copy.title}</h2><p className="mb-0 mt-3 text-sm leading-6 text-muted">{mode==='cancel'?copy.cancelDescription:copy.description}</p></div><button type="button" aria-label={mode==='cancel'?copy.cancelClose:copy.close} className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-line text-primary hover:bg-canvas focus-visible:focus-ring disabled:cursor-not-allowed disabled:opacity-50" disabled={pending} onClick={onClose}><CloseOutlined aria-hidden="true" /></button></header>
  {error&&<p role="alert" className="m-0 rounded-xl border border-error bg-error/5 p-4 text-error">{error}</p>}
  {error&&quote&&!result&&<button type="button" disabled={pending} className={button} onClick={onRefresh}>{copy.check}</button>}
  {mode==='cancel'&&!quote&&!result&&!error&&<p role="status" className="m-0 text-muted">{copy.cancelLoading}</p>}
  {mode==='plan'&&!quote&&!result&&<div className="grid gap-4 lg:grid-cols-3">{paidWorkspacePlanIds.map(plan=>{const definition=getWorkspacePlan(plan),limits=definition.limits;return <article key={plan} className="rounded-xl border border-line bg-canvas p-5"><h3 className="m-0 text-xl font-semibold text-ink">{copy.names[plan]}</h3><p className="text-primary"><strong className="text-2xl">{money(definition.monthlyPriceCents)}</strong> {copy.monthly}</p><dl className="grid gap-3 text-sm">{[[copy.seats,limits.teammates],["Workflows",limits.workflows],[copy.leads,limits.newLeadsPerMonth.toLocaleString('en-US')],[copy.tokens,limits.aiTokensPerMonth.toLocaleString('en-US')],[copy.campaigns,limits.publishedCaptureSources??copy.unlimited],[copy.storage,`${limits.storageBytes/1e9} GB`]].map(([label,value])=><div key={label} className="flex justify-between gap-4"><dt className="text-muted">{label}</dt><dd className="m-0 font-semibold text-ink">{value}</dd></div>)}</dl><button type="button" className={`${plan===currentPlan?button:primary} mt-4 w-full`} disabled={pending||plan===currentPlan} onClick={()=>onPreview(plan)}>{plan===currentPlan?copy.current:pending?copy.busy:copy.select}</button></article>;})}</div>}
  {quote&&!result&&<div className="grid gap-5"><h3 className="m-0 text-xl font-semibold text-ink">{copy.review} · {copy.names[quote.plan]}</h3><dl className="grid gap-4 sm:grid-cols-2"><div><dt className="text-sm text-muted">{quote.kind==='checkout'?copy.checkoutPrice:copy.due}</dt><dd className="m-0 mt-2 text-2xl font-semibold text-primary">{money(quote.amountDue)}</dd></div><div><dt className="text-sm text-muted">{copy.effective}</dt><dd className="m-0 mt-2 font-semibold text-ink">{new Intl.DateTimeFormat('en-US',{dateStyle:'long',timeZone:'UTC'}).format(new Date(quote.effectiveAt))}</dd></div></dl><p className="m-0 text-sm leading-6 text-muted">{quote.kind==='upgrade'?`${copy.upgrade} ${copy.renewal}`:quote.kind==='checkout'?copy.checkout:quote.kind==='free'?copy.cancelNote:copy.downgrade}</p><p className="m-0 text-sm leading-6 text-muted">{copy.noRollover}</p>
  {downgrade&&<label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm leading-6 text-ink">
    <input type="checkbox" required checked={acknowledged} disabled={pending} className="mt-1 size-4 shrink-0 accent-primary" onChange={event=>setAcknowledgedQuote(event.target.checked?quote.id:undefined)}/>
    {copy.disconnectAI}
  </label>}
  {expired&&<p role="alert" className="text-error">{copy.expired}</p>}<div className="flex flex-wrap gap-3"><button type="button" disabled={pending||expired||(downgrade&&!acknowledged)} className={primary} onClick={()=>onConfirm(acknowledged?true:undefined)}>{pending?copy.busy:quote.kind==='free'?copy.cancelConfirm:quote.kind==='checkout'?copy.subscribe:quote.kind==='upgrade'?copy.confirm:copy.schedule}</button><button type="button" disabled={pending} className={button} onClick={mode==='cancel'?onClose:onBack}>{mode==='cancel'?copy.cancelBack:copy.back}</button></div></div>}
  {result&&<div className="grid gap-4"><p role="status" className="m-0 font-semibold text-ink">{result.status==='expired'?copy.expired:result.status==='payment'?copy.payment:result.status==='scheduled'?(quote?.plan==='free'?copy.cancelScheduled:copy.scheduled):copy.complete}</p>{result.status==='scheduled'&&quote&&<p className="m-0 text-sm leading-6 text-muted">{copy.effective}: {new Intl.DateTimeFormat('en-US',{dateStyle:'long',timeZone:'UTC'}).format(new Date(quote.effectiveAt))}</p>}{result.status==='scheduled'&&onUndo&&<button type="button" className={button} disabled={pending} onClick={onUndo}>{pending?copy.busy:copy.undo}</button>}{paymentContent}{result.status==='expired'&&<button type="button" className={button} onClick={mode==='cancel'?onClose:onBack}>{mode==='cancel'?copy.cancelBack:copy.back}</button>}{result.status==='payment'&&<button type="button" disabled={pending} className={button} onClick={onRefresh}>{pending?copy.busy:copy.check}</button>}</div>}
 </section>;
}
