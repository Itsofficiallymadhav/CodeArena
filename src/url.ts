// Remove ChatGPT referral attribution without altering application routing or OAuth state.
export function cleanReferral(href:string):string {
 const url=new URL(href);
 const sources=url.searchParams.getAll('utm_source');
 if(!sources.some(value=>/^chatgpt(?:\.com)?$/i.test(value)))return href;
 url.searchParams.delete('utm_source');
 for(const source of sources)if(!/^chatgpt(?:\.com)?$/i.test(source))url.searchParams.append('utm_source',source);
 return url.href;
}
