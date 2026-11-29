'use client';

import {useEffect,useState} from 'react';
import {Smartphone} from 'lucide-react';

function isInstalled(){
	return window.matchMedia('(display-mode: standalone), (display-mode: minimal-ui)').matches
		||Boolean((window.navigator as Navigator&{standalone?:boolean}).standalone);
}

export default function InstallAureviaSettings(){
	const [installed,setInstalled]=useState(false);
	const [instructionsOpen,setInstructionsOpen]=useState(false);
	const [isIOS,setIsIOS]=useState(false);
	const [isFirefox,setIsFirefox]=useState(false);

	useEffect(()=>{
		setInstalled(isInstalled());
		setIsIOS(/iphone|ipad|ipod/i.test(navigator.userAgent)
			||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1));
		setIsFirefox(/firefox/i.test(navigator.userAgent));
		const handleInstalled=()=>setInstalled(true);
		window.addEventListener('appinstalled',handleInstalled);
		return()=>{
			window.removeEventListener('appinstalled',handleInstalled);
		};
	},[]);

	return <section className="account-panel card settings-install-panel" aria-labelledby="settings-install-heading">
		<div className="account-panel-title"><div><h2 id="settings-install-heading">Install Aurevia</h2><p className="account-panel-subtitle">Add a secure app shortcut to your home screen or desktop. Installation support depends on your browser.</p></div><Smartphone size={18} className="gold" aria-hidden="true"/></div>
		<div className="settings-install-actions">
			{installed?<span className="settings-install-status" role="status">Aurevia is running as an installed app.</span>:<button type="button" className="btn bg-white/5" aria-expanded={instructionsOpen} aria-controls="settings-install-instructions" onClick={()=>setInstructionsOpen(open=>!open)}>{instructionsOpen?'Hide installation steps':'Show installation steps'}</button>}
		</div>
		{!installed&&instructionsOpen&&<div id="settings-install-instructions" className="settings-install-instructions">
			{isIOS?<p><b>iPhone and iPad:</b> Open this page in Safari, tap Share, choose <b>Add to Home Screen</b>, then tap Add.</p>
				:isFirefox?<p><b>Firefox:</b> This browser does not currently offer standard PWA installation on this device. Bookmark Aurevia, or open it in a supported browser such as Chrome, Edge, or Safari on iPhone/iPad.</p>
					:<p><b>Android:</b> In Chrome or Edge, open the browser menu and choose <b>Install app</b> or <b>Add to Home screen</b>. <b>Desktop:</b> In a supported browser such as Chrome or Edge, use the install icon in the address bar or choose <b>Install Aurevia</b> from its menu. On macOS Sonoma or newer, Safari can add compatible websites to the Dock using <b>File → Add to Dock</b>.</p>}
			<p>Once installed, launch Aurevia from its home-screen or application-menu icon. Market prices and account actions still require a network connection.</p>
		</div>}
	</section>;
}
