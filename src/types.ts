export type Player={handle:string,verified:boolean};
export type Claim={handle:string,time:number,id:number};
export type Problem={id:string,name:string,rating:number,points:number,url:string,claims:Claim[],pending:boolean,attempts:number,tags?:string[]};
export type ScoreRow={handle:string,points:number,solves:number,last:number|null,rank:number,attempts:number,accepted:number};
export type RatingChange={handle:string,before:number,after:number,outcome:number};
export type Room={code:string,spectatorActive:boolean,revision:number,mode:'lockout'|'classic',demo:boolean,ranked:boolean,min:number,max:number,count:number,duration:number,status:'lobby'|'active'|'review'|'finished',start:number|null,end:number|null,completedAt:number|null,resignedBy:string|null,players:Player[],host:string,problems:Problem[],leaderboard:ScoreRow[],lastSync:number|null,nextSync:number,error:string|null,serverTime:number,syncing:boolean,focusTags:string[],ratings:RatingChange[]};
export type Session={token:string,handle:string,room:Room,spectator?:boolean};
export type Account={handle:string,verifiedAt:number,rating:number,games:number,wins:number,draws:number};
export type AccountSession={token:string,expires:number,account:Account};
export type Match={code:string,status:string,updatedAt:number,mode:string,ranked:boolean,demo:boolean,players:string[],start:number|null,end:number|null,count:number};
export type Frame={at:number,elapsed:number,points:Record<string,number>,event:null|{handle:string,problem:string,name:string,points:number,id:number,time:number}};
export type Replay={frames:Frame[],players:(ScoreRow&{accuracy:number|null,firstSolve:number|null})[],totalAttempts:number,totalClaims:number,ratings:RatingChange[],events:{revision:number,kind:string,at:number,details:Record<string,unknown>}[],submissions:{id:number,handle:string,problem:string,time:number,verdict:string|null}[]};
export type Plan={handle:string,rank:string|null,actualRating:number|null,profileRating:number,windowDays:number,attempts:number,attempted:number,solved:number,topics:{tag:string,attempted:number,solved:number,attempts:number,solveRate?:number,mastery:number}[],recommendations:{id:string,name:string,rating:number,tags:string[],url:string,level:string,reason:string}[],generatedAt:number,stale?:boolean,cacheWarning?:string};
export type Page='arena'|'training'|'history'|'rankings'|'account';

export type FocusPreset={handle:string,min:number,max:number,tags:string[],count:number};
export type SearchProblem={id:string,name:string,rating:number|null,tags:string[],url:string};
export type RangeSet={recommendations:(SearchProblem&{rating:number,source:'all'|'tle'})[]};
