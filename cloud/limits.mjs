import {createHash} from 'node:crypto';
const MAX_OUTPUT=30*1024*1024;
const BUDGET=800*1024*1024;
export async function reserve(db,uid,now=new Date()){
  const month=now.toISOString().slice(0,7);
  const key=createHash('sha256').update(uid).digest('hex');
  const total=db.doc('renderMonths/'+month);
  const user=total.collection('users').doc(key);
  return db.runTransaction(async tx=>{
    const [account,usage]=await tx.getAll(user,total);
    const count=usage.get('count')||0;
    const bytes=usage.get('bytes')||0;
    if(account.exists || count>=500 || bytes+MAX_OUTPUT>BUDGET) return null;
    tx.create(user,{reservedAt:now});
    tx.set(total,{count:count+1,bytes:bytes+MAX_OUTPUT});
    return month;
  });
}

export async function settle(db,month,bytes){
  if(bytes>MAX_OUTPUT) throw Error('Output too large');
  const ref=db.doc('renderMonths/'+month);
  await db.runTransaction(async tx=>{
    const usage=await tx.get(ref);
    tx.update(ref,{bytes:usage.get('bytes')-MAX_OUTPUT+bytes});
  });
}
