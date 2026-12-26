import React,{useEffect,useRef} from 'react';
import {LogOut,X} from 'lucide-react';
import { t } from '@/lib/i18n';
export function LogoutDialog({onCancel,onConfirm}:{onCancel:()=>void;onConfirm:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const previous=document.activeElement as HTMLElement;ref.current?.showModal();return()=>{ref.current?.close();previous?.focus()}},[]);
 return <dialog ref={ref} className="logout-dialog" aria-labelledby="logout-title" aria-describedby="logout-description" onCancel={e=>{e.preventDefault();onCancel()}} onClick={e=>{if(e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onCancel()}}}>
 <div className="logout-dialog-heading"><span className="report-card-icon"><LogOut size={22}/></span><button type="button" className="icon-button" aria-label={t('Close logout dialog')} onClick={onCancel}><X size={20}/></button></div>
 <h2 id="logout-title">{t('Log out of PPMS?')}</h2><p id="logout-description">{t('Your records stay saved.')}</p>
 <div className="logout-dialog-actions"><button type="button" className="button" autoFocus onClick={onCancel}>{t('Cancel')}</button><button type="button" className="button primary" onClick={onConfirm}>{t('Log out')}</button></div>
 </dialog>;
}
