// Remove referral tracking parameters while preserving application routing.

export function cleanReferral(href:string):string {
 const url=new URL(href);
 if(!url.searchParams.has('utm_source'))return href;
 url.searchParams.delete('utm_source');
 return url.href;
}

export function problemLinks(id:string){
 if(typeof id!=='string'||!/^([1-9][0-9]{0,15})\/[A-Za-z][A-Za-z0-9]{0,3}$/.test(id)||!Number.isSafeInteger(Number(id.split('/')[0])))return null;
 return {open:'https://codeforces.com/problemset/problem/'+id,submit:'https://codeforces.com/problemset/submit'};
}
