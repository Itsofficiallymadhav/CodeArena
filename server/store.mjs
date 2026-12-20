import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {elo,score} from './rules.mjs';
export const token=()=>randomBytes(24).toString('hex');
export const digest=s=>createHash('sha256').update(s).digest('hex');
export const matches=(hash,secret)=>typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash)&&typeof secret==='string'&&/^[a-f0-9]{48}$/.test(secret)&&timingSafeEqual(Buffer.from(hash,'hex'),Buffer.from(digest(secret),'hex'));
export const unix=()=>Math.floor(Date.now()/1000);
export class PublicFault extends Error {}
export const fault=(message,status=400)=>Object.assign(new PublicFault(message),{status});
export function openStore(file,{now=unix}={}){
 if(file!==':memory:')mkdirSync(dirname(file),{recursive:true});
 const db=new DatabaseSync(file);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS submissions(room_code TEXT NOT NULL REFERENCES rooms(code),submission_id INTEGER NOT NULL,handle TEXT NOT NULL,problem TEXT NOT NULL,submitted_at INTEGER NOT NULL,verdict TEXT, PRIMARY KEY(room_code,submission_id));
 CREATE INDEX IF NOT EXISTS submission_order ON submissions(room_code,submitted_at,submission_id);
 CREATE TABLE IF NOT EXISTS room_events(id INTEGER PRIMARY KEY,room_code TEXT NOT NULL REFERENCES rooms(code),revision INTEGER NOT NULL,kind TEXT NOT NULL,occurred_at INTEGER NOT NULL,details TEXT NOT NULL, UNIQUE(room_code,revision));
 CREATE TABLE IF NOT EXISTS accounts(handle_key TEXT PRIMARY KEY,handle TEXT NOT NULL,verified_at INTEGER NOT NULL,rating INTEGER NOT NULL DEFAULT 1200,games INTEGER NOT NULL DEFAULT 0,wins INTEGER NOT NULL DEFAULT 0,draws INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS oidc_identities(subject TEXT PRIMARY KEY,handle_key TEXT NOT NULL UNIQUE REFERENCES accounts(handle_key));
 CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,handle_key TEXT NOT NULL REFERENCES accounts(handle_key),expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS challenges(id_hash TEXT PRIMARY KEY,handle TEXT NOT NULL,proof TEXT NOT NULL,expires INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS memberships(room_code TEXT NOT NULL REFERENCES rooms(code),handle_key TEXT NOT NULL REFERENCES accounts(handle_key),PRIMARY KEY(room_code,handle_key));
 CREATE INDEX IF NOT EXISTS account_matches ON memberships(handle_key,room_code);
 CREATE TABLE IF NOT EXISTS rating_changes(room_code TEXT NOT NULL REFERENCES rooms(code),handle_key TEXT NOT NULL REFERENCES accounts(handle_key),before_rating INTEGER NOT NULL,after_rating INTEGER NOT NULL,outcome REAL NOT NULL,PRIMARY KEY(room_code,handle_key));`);
 const cols=new Set(db.prepare('PRAGMA table_info(rooms)').all().map(r=>r.name));
 if(!cols.has('revision'))db.exec("ALTER TABLE rooms ADD COLUMN revision INTEGER NOT NULL DEFAULT 0");
 if(!cols.has('status'))db.exec("ALTER TABLE rooms ADD COLUMN status TEXT NOT NULL DEFAULT 'lobby'");
 if(!cols.has('next_sync'))db.exec("ALTER TABLE rooms ADD COLUMN next_sync INTEGER NOT NULL DEFAULT 0");
 if(!cols.has('updated_at'))db.exec("ALTER TABLE rooms ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0");
 db.exec("CREATE INDEX IF NOT EXISTS due_rooms ON rooms(status,next_sync)");
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}};
 const putSubmission=db.prepare('INSERT INTO submissions VALUES(?,?,?,?,?,?) ON CONFLICT(room_code,submission_id) DO UPDATE SET verdict=excluded.verdict WHERE submissions.verdict IS NOT excluded.verdict AND submissions.handle=excluded.handle AND submissions.problem=excluded.problem AND submissions.submitted_at=excluded.submitted_at');
 const readSubmissions=db.prepare('SELECT submission_id AS id, handle,problem,submitted_at AS time,verdict FROM submissions WHERE room_code=? ORDER BY submitted_at,submission_id');
 const normalize=r=>{
   r.players=r.players.map(p=>{const {token:old,...rest}=p;return {...rest,tokenHash:p.tokenHash||(old?digest(old):null)}});
   r.ranked=!!r.ranked;r.revision=r.revision||0;r.nextSync=r.nextSync||0;r.failures=r.failures||0;r.stable=r.stable||0;
   r.focusTags=r.focusTags||[];return r;
 };
 const writeMeta=r=>{const {history,...meta}=r;return JSON.stringify(meta);};
 // Upgrade pre-v2 locally stored rooms without losing scores or access.
 for(const row of db.prepare('SELECT * FROM rooms WHERE revision=0').all()){
   const old=JSON.parse(row.data),r=normalize(old);r.revision=1;
   tx(()=>{db.prepare('UPDATE rooms SET data=?,revision=?,status=?,next_sync=?,updated_at=? WHERE code=?').run(writeMeta(r),1,r.status,r.nextSync,now(),r.code);
     for(const s of old.history||[])putSubmission.run(r.code,s.id,s.handle,s.problem,s.time,s.verdict??null);
     db.prepare('INSERT OR IGNORE INTO room_events(room_code,revision,kind,occurred_at,details) VALUES(?,?,?,?,?)').run(r.code,1,'migrated',now(),'{}');});
 }
 function get(code){
   const row=db.prepare('SELECT data,revision FROM rooms WHERE code=?').get(code);
   if(!row)throw fault('Room not found',404);
   return {...normalize(JSON.parse(row.data)),revision:row.revision,history:readSubmissions.all(code)};
 }
 function applyRating(r){
   if(!r.ranked||r.demo||r.status!=='finished'||r.players.length!==2||!r.players.every(p=>p.account))return;
   if(db.prepare('SELECT 1 FROM rating_changes WHERE room_code=?').get(r.code))return;
   const players=r.players.map(p=>db.prepare('SELECT * FROM accounts WHERE handle_key=?').get(p.account));
   if(players.some(p=>!p))return;
   let outcome;
   if(r.resigned)outcome=r.players[0].handle===r.resigned?0:1;
   else{
     const board=score(r,r.history).rows,first=board.find(p=>p.handle===r.players[0].handle),second=board.find(p=>p.handle===r.players[1].handle);
     outcome=first.rank===second.rank ? 0.5 : first.rank===1 ? 1 : 0;
   }
   const next=elo(players[0].rating,players[1].rating,outcome);
   players.forEach((p,i)=>{
     const result=i?1-outcome:outcome;
     db.prepare('UPDATE accounts SET rating=?,games=games+1,wins=wins+?,draws=draws+? WHERE handle_key=?').run(next[i],Number(result===1),Number(result===.5),p.handle_key);
     db.prepare('INSERT INTO rating_changes VALUES(?,?,?,?,?)').run(r.code,p.handle_key,p.rating,next[i],result);
   });
 }
 function save(r,kind='updated',details={},submissions=[]){
   return tx(()=>{
     const old=db.prepare('SELECT revision FROM rooms WHERE code=?').get(r.code);
     const previous=r.revision||0;
     if(old&&old.revision!==previous||!old&&previous!==0)throw fault('Room changed. Reconnect and retry.',409);
     const next=previous+1;const state={...r,revision:next};
     if(!old)db.prepare('INSERT INTO rooms(code,data,revision,status,next_sync,updated_at) VALUES(?,?,?,?,?,?)').run(r.code,writeMeta(state),next,r.status,r.nextSync||0,now());
     else db.prepare('UPDATE rooms SET data=?,revision=?,status=?,next_sync=?,updated_at=? WHERE code=?').run(writeMeta(state),next,r.status,r.nextSync||0,now(),r.code);
     for(const s of submissions)putSubmission.run(r.code,s.id,s.handle,s.problem,s.time,s.verdict??null);
     for(const p of r.players)if(p.account)db.prepare('INSERT OR IGNORE INTO memberships VALUES(?,?)').run(r.code,p.account);
     db.prepare('INSERT INTO room_events(room_code,revision,kind,occurred_at,details) VALUES(?,?,?,?,?)').run(r.code,next,kind,now(),JSON.stringify(details));
     r.revision=next;r.history=readSubmissions.all(r.code);applyRating(r);return r;
   });
 }
 const accountView=r=>({handle:r.handle,verifiedAt:r.verified_at,rating:r.rating,games:r.games,wins:r.wins,draws:r.draws});
 function session(secret){
   if(typeof secret!=='string'||!/^[0-9a-f]{48}$/.test(secret))return null;
   const a=db.prepare('SELECT a.* FROM sessions s JOIN accounts a ON s.handle_key=a.handle_key WHERE s.token_hash=? AND s.expires>?').get(digest(secret),now());
   return a?{...accountView(a),key:a.handle_key}:null;
 }
 function beginChallenge(handle){
   const challenge=token(),proof='arena-'+randomBytes(8).toString('hex'),expires=now()+900;
   db.prepare('DELETE FROM challenges WHERE expires<=?').run(now());
   db.prepare('INSERT INTO challenges(id_hash,handle,proof,expires) VALUES(?,?,?,?)').run(digest(challenge),handle,proof,expires);
   return {challenge,proof,expires,handle};
 }
 function useChallenge(challenge){
   if(typeof challenge!=='string'||!/^[0-9a-f]{48}$/.test(challenge))throw fault('Invalid verification challenge',400);
   const id=digest(challenge),c=db.prepare('SELECT * FROM challenges WHERE id_hash=?').get(id);
   if(!c||c.expires<=now()||c.attempts>=5)throw fault('Challenge expired or attempts exhausted. Create a new one.',410);
   db.prepare('UPDATE challenges SET attempts=attempts+1 WHERE id_hash=?').run(id);
   return c;
 }
 function newSession(handleKey){
   const secret=token(),expires=now()+86400*7;
   db.prepare('DELETE FROM sessions WHERE expires<=?').run(now());
   db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(secret),handleKey,expires);
   return {token:secret,expires,account:accountView(db.prepare('SELECT * FROM accounts WHERE handle_key=?').get(handleKey))};
 }
 function signInOidc({subject,handle}){
   if(typeof subject!=='string'||!subject||subject.length>255||typeof handle!=='string'||!/^[A-Za-z0-9_.-]{3,24}$/.test(handle))throw fault('Invalid verified Codeforces identity.',400);
   const handleKey=handle.toLowerCase();
   return tx(()=>{
     const bySubject=db.prepare('SELECT handle_key FROM oidc_identities WHERE subject=?').get(subject);
     const byHandle=db.prepare('SELECT subject FROM oidc_identities WHERE handle_key=?').get(handleKey);
     // Never silently merge or reassign an already-linked identity, including
     // after a handle rename. Existing legacy accounts can be linked once.
     if(bySubject&&bySubject.handle_key!==handleKey||byHandle&&byHandle.subject!==subject)throw fault('This Codeforces identity conflicts with an existing account. Contact the CodeArena operator.',409);
     db.prepare('INSERT INTO accounts(handle_key,handle,verified_at) VALUES(?,?,?) ON CONFLICT(handle_key) DO UPDATE SET handle=excluded.handle,verified_at=excluded.verified_at').run(handleKey,handle,now());
     if(!bySubject)db.prepare('INSERT INTO oidc_identities(subject,handle_key) VALUES(?,?)').run(subject,handleKey);
     return newSession(handleKey);
   });
 }
 function completeChallenge(c,profile){
   if(profile.handle.toLowerCase()!==c.handle.toLowerCase()||String(profile.organization??'').trim()!==c.proof)throw fault('Verification text was not found. Check the public Organization field and retry.',409);
   return tx(()=>{
     const consumed=db.prepare('DELETE FROM challenges WHERE id_hash=? AND expires>?').run(c.id_hash,now());
     if(!consumed.changes)throw fault('Challenge expired or was already used.',410);
     const handle=profile.handle,handleKey=handle.toLowerCase();
     if(db.prepare('SELECT 1 FROM oidc_identities WHERE handle_key=?').get(handleKey))throw fault('Sign in with Codeforces to access this account.',409);
     db.prepare('INSERT INTO accounts(handle_key,handle,verified_at) VALUES(?,?,?) ON CONFLICT(handle_key) DO UPDATE SET handle=excluded.handle,verified_at=excluded.verified_at').run(handleKey,handle,now());
     return newSession(handleKey);
   });
 }
 return {db,get,save,exists:code=>!!db.prepare('SELECT 1 FROM rooms WHERE code=?').get(code),due:()=>db.prepare("SELECT code FROM rooms WHERE status='active' AND next_sync<=? ORDER BY next_sync LIMIT 20").all(now()).map(r=>r.code),
  session,beginChallenge,useChallenge,completeChallenge,signInOidc,signOut:secret=>{if(typeof secret==='string')db.prepare('DELETE FROM sessions WHERE token_hash=?').run(digest(secret));},
  ratingChanges:code=>db.prepare('SELECT a.handle, before_rating AS before, after_rating AS after, outcome FROM rating_changes c JOIN accounts a ON a.handle_key=c.handle_key WHERE room_code=?').all(code),
  events:code=>db.prepare('SELECT revision,kind,occurred_at AS at,details FROM room_events WHERE room_code=? ORDER BY revision DESC LIMIT 100').all(code).reverse().map(r=>({...r,details:JSON.parse(r.details)})),
  matches:account=>db.prepare('SELECT r.code,r.status,r.updated_at AS updatedAt,r.data FROM memberships m JOIN rooms r ON m.room_code=r.code WHERE m.handle_key=? ORDER BY r.updated_at DESC LIMIT 50').all(account).map(({data,...row})=>{const r=JSON.parse(data);return {...row,mode:r.mode,ranked:r.ranked,demo:r.demo,players:r.players.map(p=>p.handle),start:r.start,end:r.end,count:r.count};}),
  leaderboard:()=>db.prepare('SELECT handle,rating,games,wins,draws FROM accounts WHERE games>0 ORDER BY rating DESC,games DESC,handle LIMIT 50').all(),
  close:()=>db.close()};
}
