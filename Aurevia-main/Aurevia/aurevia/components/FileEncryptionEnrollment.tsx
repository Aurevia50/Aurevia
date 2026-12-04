'use client';

import {useCallback,useEffect,useState} from 'react';
import {createEncryptionIdentity,recoverEncryptionPrivateKey,type EncryptionIdentityRecord} from '@/lib/file-encryption';
import {getEncryptionPrivateKey,storeEncryptionPrivateKey} from '@/lib/browser-encryption-key-store';

type StoredIdentity=EncryptionIdentityRecord&{id:string};
type Stage='loading'|'unregistered'|'recovery-required'|'ready'|'confirm-recovery';

export default function FileEncryptionEnrollment({userId,onReadyChange}:{userId:string;onReadyChange?:(ready:boolean)=>void}){
	const [stage,setStage]=useState<Stage>('loading');
	const [identity,setIdentity]=useState<StoredIdentity|null>(null);
	const [pendingIdentity,setPendingIdentity]=useState<Awaited<ReturnType<typeof createEncryptionIdentity>>|null>(null);
	const [confirmation,setConfirmation]=useState('');
	const [recoveryInput,setRecoveryInput]=useState('');
	const [error,setError]=useState('');
	const [busy,setBusy]=useState(false);
	const [notice,setNotice]=useState('');

	const loadIdentity=useCallback(async()=>{
		setStage('loading');setError('');
		try{
			const response=await fetch('/api/encryption/identity',{cache:'no-store'});
			const result=await response.json();
			if(!response.ok)throw new Error(result.error||'Unable to check encryption setup.');
			if(!result.identity){setIdentity(null);setStage('unregistered');return}
			const stored=result.identity as StoredIdentity;
			setIdentity(stored);
			const localKey=await getEncryptionPrivateKey(userId,stored.version);
			setStage(localKey?'ready':'recovery-required');
		}catch(exception){
			setError(exception instanceof Error?exception.message:'Unable to check encryption setup.');
			setStage('unregistered');
		}
	},[userId]);

	useEffect(()=>{void loadIdentity()},[loadIdentity]);
	useEffect(()=>{onReadyChange?.(stage==='ready')},[onReadyChange,stage]);

	async function beginEnrollment(){
		if(busy)return;
		setBusy(true);setError('');setNotice('');
		try{
			const generated=await createEncryptionIdentity(userId);
			await storeEncryptionPrivateKey(userId,generated.identity.version,generated.privateKey);
			setPendingIdentity(generated);setConfirmation('');setStage('confirm-recovery');
		}catch(exception){setError(exception instanceof Error?exception.message:'Unable to create secure file encryption keys.')}
		finally{setBusy(false)}
	}

	async function confirmEnrollment(){
		if(!pendingIdentity||confirmation!==pendingIdentity.recoveryCode||busy)return;
		setBusy(true);setError('');
		try{
			const response=await fetch('/api/encryption/identity',{
				method:'POST',
				headers:{'content-type':'application/json'},
				body:JSON.stringify(pendingIdentity.identity),
			});
			const result=await response.json();
			if(!response.ok)throw new Error(result.error||'Unable to register this encryption identity.');
			setIdentity({...pendingIdentity.identity,id:result.identity.id});
			setPendingIdentity(null);setConfirmation('');setStage('ready');
			setNotice('File encryption is ready on this device. Keep your recovery code in a safe place.');
		}catch(exception){setError(exception instanceof Error?exception.message:'Unable to register this encryption identity.')}
		finally{setBusy(false)}
	}

	async function recoverIdentity(){
		if(!identity||busy)return;
		setBusy(true);setError('');setNotice('');
		try{
			const privateKey=await recoverEncryptionPrivateKey(userId,identity,recoveryInput.trim());
			await storeEncryptionPrivateKey(userId,identity.version,privateKey);
			setRecoveryInput('');setStage('ready');
			setNotice('This device can now decrypt your encrypted profile photo.');
		}catch(exception){setError(exception instanceof Error?exception.message:'Recovery failed. Check the recovery code and try again.')}
		finally{setBusy(false)}
	}

	if(stage==='loading')return <section className="account-callout" aria-label="Private file encryption"><span role="status">Checking private file encryption…</span></section>;
	return <section className="account-panel card p-5" aria-labelledby="file-encryption-heading">
		<div className="account-panel-title"><div><h2 id="file-encryption-heading">Private file encryption</h2><p className="account-panel-subtitle">New profile photos are encrypted in your browser. The server stores ciphertext and cannot decrypt it.</p></div></div>
		{stage==='unregistered'&&<div className="grid gap-3">
			<p className="text-sm muted">Set up a browser encryption identity before uploading a photo. Your recovery code is generated locally and never sent to Aurevia.</p>
			<button className="btn w-fit bg-gold text-black" type="button" disabled={busy} onClick={()=>void beginEnrollment()}>{busy?'Preparing keys…':'Set up file encryption'}</button>
		</div>}
		{stage==='confirm-recovery'&&pendingIdentity&&<div className="grid gap-3">
			<p className="text-sm muted">Save this recovery code somewhere secure. It is the only way to recover encrypted files on a new device. Aurevia cannot recover it for you.</p>
			<code className="block break-all rounded-lg border border-white/10 bg-black/20 p-3 select-all" aria-label="File encryption recovery code">{pendingIdentity.recoveryCode}</code>
			<label className="account-label">Enter the recovery code to confirm you saved it
				<input className="input mt-1" autoComplete="off" spellCheck={false} value={confirmation} onChange={event=>setConfirmation(event.target.value)}/>
			</label>
			<button className="btn w-fit bg-gold text-black" type="button" disabled={busy||confirmation!==pendingIdentity.recoveryCode} onClick={()=>void confirmEnrollment()}>{busy?'Registering…':'Confirm and enable encryption'}</button>
		</div>}
		{stage==='recovery-required'&&identity&&<form className="grid gap-3" onSubmit={event=>{event.preventDefault();void recoverIdentity()}}>
			<p className="text-sm muted">This device does not have your private key. Enter the recovery code you saved during setup. The code is used locally and is never sent to the server.</p>
			<label className="account-label">Recovery code
				<input className="input mt-1" autoComplete="off" spellCheck={false} value={recoveryInput} onChange={event=>setRecoveryInput(event.target.value)}/>
			</label>
			<button className="btn w-fit bg-gold text-black" type="submit" disabled={busy||!recoveryInput.trim()}>{busy?'Recovering…':'Recover encryption access on this device'}</button>
		</form>}
		{stage==='ready'&&<p className="text-sm text-profit" role="status">{notice||'Encryption identity is active on this device. Your private key is stored locally and is not shared with the server.'}</p>}
		{error&&<p className="text-sm text-loss" role="alert">{error}</p>}
		{stage==='unregistered'&&error&&<button type="button" className="text-link w-fit" onClick={()=>void loadIdentity()}>Retry setup check</button>}
	</section>;
}
