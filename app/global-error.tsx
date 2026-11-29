'use client';

import {useEffect} from 'react';

export default function GlobalError({error,reset}:{error:Error&{digest?:string};reset:()=>void}){
	useEffect(()=>{
		console.error(JSON.stringify({
			event:'GLOBAL_RENDER_ERROR',
			errorName:error.name,
			digest:error.digest,
		}));
	},[error]);
	return <html lang="en"><body style={{margin:0,background:'#07110D',color:'#F7F8F5',fontFamily:'system-ui,sans-serif'}}>
		<main style={{minHeight:'100vh',display:'grid',placeItems:'center',padding:'24px',boxSizing:'border-box'}}>
			<section role="alert" style={{maxWidth:'560px',width:'100%',border:'1px solid rgba(255,255,255,.12)',borderRadius:'18px',padding:'28px',background:'#0B1A14'}}>
				<p style={{color:'#D7B46A',fontSize:'12px',letterSpacing:'0.22em',fontWeight:800}}>AUREVIA EXCHANGE</p>
				<h1 style={{margin:'12px 0 8px',fontSize:'28px'}}>Aurevia could not render this page</h1>
				<p style={{margin:'0 0 20px',color:'#C7D1CC'}}>Your account data is not affected. Try reloading the application.</p>
				<button type="button" onClick={()=>reset()} style={{border:0,borderRadius:'999px',padding:'12px 18px',background:'#D7B46A',color:'#07110D',fontWeight:800,cursor:'pointer'}}>Try again</button>
			</section>
		</main>
	</body></html>;
}
