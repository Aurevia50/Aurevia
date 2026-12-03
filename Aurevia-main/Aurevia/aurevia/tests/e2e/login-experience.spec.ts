import {expect,test} from '@playwright/test';

test('sign-in experience remains responsive and exposes the existing account controls',async({page})=>{
	await page.emulateMedia({reducedMotion:'reduce'});
	await page.goto('/login');
	const card=page.locator('.auth-signin-card');
	await expect(card.getByRole('heading',{name:'Welcome back'})).toBeVisible();
	await expect(page.getByRole('dialog',{name:'Install Aurevia App'})).toHaveCount(0);
	await expect(card.getByLabel('Email address')).toBeVisible();
	await expect(card.getByLabel('Password',{exact:true})).toBeVisible();
	await expect(card.getByRole('checkbox',{name:'Remember my email on this device'})).toBeVisible();
	await expect(card).toContainText('restored across browser restarts');
	await expect(page.getByRole('link',{name:'Aurevia home'}).first()).toHaveAttribute('href','/');
	await expect(card.getByRole('link',{name:'Forgot password?'})).toHaveAttribute('href','/forgot-password');
	await expect(card.getByRole('link',{name:'Create an account'})).toHaveAttribute('href','/register');

	for(const width of [320,375,390,412,430,768,1024,1440,1920]){
		await page.setViewportSize({width,height:width<600?844:900});
		expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),`horizontal overflow at ${width}px`).toBe(true);
		await expect(card.getByLabel('Password',{exact:true})).toBeVisible();
		const cardBounds=await card.boundingBox();
		const submitBounds=await card.getByRole('button',{name:'Sign in'}).boundingBox();
		expect(cardBounds,`sign-in card is rendered at ${width}px`).not.toBeNull();
		expect(submitBounds,`sign-in button is rendered at ${width}px`).not.toBeNull();
		if(cardBounds&&submitBounds){
			expect(cardBounds.x,`sign-in card is clipped at ${width}px`).toBeGreaterThanOrEqual(0);
			expect(cardBounds.x+cardBounds.width,`sign-in card is clipped at ${width}px`).toBeLessThanOrEqual(width);
			expect(submitBounds.x,`sign-in button is clipped at ${width}px`).toBeGreaterThanOrEqual(cardBounds.x);
			expect(submitBounds.x+submitBounds.width,`sign-in button is clipped at ${width}px`).toBeLessThanOrEqual(cardBounds.x+cardBounds.width);
		}
	}
	await page.getByRole('link',{name:'Aurevia home'}).first().click();
	await expect(page).toHaveURL('/');
});

test('successful sign-in submits once and navigates to the dashboard once',async({page})=>{
	const userEmail=process.env.AUREVIA_E2E_USER_EMAIL;
	const userPassword=process.env.AUREVIA_E2E_USER_PASSWORD;
	if(!userEmail||!userPassword)throw new Error('The isolated E2E user fixture is unavailable.');

	let credentialSubmissions=0;
	let sessionLookups=0;
	const dashboardNavigations:string[]=[];
	page.on('request',request=>{
		const url=new URL(request.url());
		if(request.method()==='POST'&&url.pathname.endsWith('/api/auth/callback/credentials'))credentialSubmissions++;
		if(url.pathname.endsWith('/api/auth/session'))sessionLookups++;
	});
	page.on('framenavigated',frame=>{
		if(frame===page.mainFrame()&&new URL(frame.url()).pathname==='/dashboard')dashboardNavigations.push(frame.url());
	});

	await page.goto('/login');
	const sessionLookupsBeforeSubmit=sessionLookups;
	await page.getByLabel('Email address').fill(userEmail);
	await page.getByLabel('Password',{exact:true}).fill(userPassword);
	await page.getByRole('button',{name:'Sign in'}).click();
	await expect(page).toHaveURL(/\/dashboard(?:[/?#]|$)/);
	await expect.poll(()=>credentialSubmissions).toBe(1);
	await expect.poll(()=>sessionLookups).toBe(sessionLookupsBeforeSubmit+1);
	await page.waitForTimeout(1100);

	expect(dashboardNavigations).toHaveLength(1);
	expect(credentialSubmissions).toBe(1);
	expect(sessionLookups).toBe(sessionLookupsBeforeSubmit+1);
});
