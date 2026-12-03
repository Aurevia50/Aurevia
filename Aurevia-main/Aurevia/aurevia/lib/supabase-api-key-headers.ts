export function supabaseApiKeyHeaders(apiKey:string,initialHeaders?:HeadersInit){
	const headers=new Headers(initialHeaders);
	headers.set('apikey',apiKey);
	if(apiKey.startsWith('sb_'))headers.delete('Authorization');
	else headers.set('Authorization',`Bearer ${apiKey}`);
	return headers;
}
