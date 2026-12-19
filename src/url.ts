// Remove referral tracking parameters while preserving application routing.

export function cleanReferral(href:string):string {
 const url=new URL(href);
 if(!url.searchParams.has('utm_source'))return href;
 url.searchParams.delete('utm_source');
 return url.href;
}
