import {styles,limit} from './styles.mjs';
import express from 'express';
import multer from 'multer';
import {initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {render} from './render.mjs';
import {reserve,settle} from './limits.mjs';
import {z} from 'zod';
import {DirectorSchema,ScenePlanSchema} from '../src/shared/sceneSchema.ts';

const authProjectId = process.env.AUTH_PROJECT || process.env.QUOTA_PROJECT || 'motionfly-render';
const auth=getAuth(initializeApp({projectId: authProjectId},'identity'));
const db=getFirestore(initializeApp({projectId:process.env.QUOTA_PROJECT}));
const origins=(process.env.APP_ORIGINS||'https://motionflyai.com,https://www.motionflyai.com,https://motionfly-ten.vercel.app')
  .split(',')
  .map((o)=>o.trim())
  .filter(Boolean);
const api=express();
const picture=z.string().max(5000000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/).nullish();
const schema=z.object({plan:ScenePlanSchema,logoUrl:picture,productImageUrl:picture,
  brandName:z.string().max(40).optional(),musicEnabled:z.boolean(),
  showCaptions:z.boolean().optional(),framing:z.enum(['cover','blur_fit']).optional()});
const read=multer({limits:{fileSize:30*1024*1024,fieldSize:11*1024*1024,files:2,fields:1,parts:4}})
  .fields([{name:'video',maxCount:1},{name:'voice',maxCount:1}]);
api.get('/health',(_,res)=>res.send('ready'));
api.use(['/render','/director'],(req,res,next)=>{
  if(!origins.includes(req.headers.origin)) return res.sendStatus(403);
  res.set({'Access-Control-Allow-Origin':req.headers.origin,'Vary':'Origin',
    'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type',
    'Access-Control-Max-Age':'3600','Cache-Control':'no-store'});
  if(req.method==='OPTIONS') return res.sendStatus(204);
  next();
});
// Persist bounded, declarative profiles only. Never store uploaded samples or prompts.
const settings=db.doc('directorSettings/live');
api.use('/director',async(req,res,next)=>{
  let user;
  try{
    user=await auth.verifyIdToken((req.headers.authorization||'').replace(/^Bearer /,''));
    if(!user.email_verified)return res.sendStatus(403);
  }catch{return res.sendStatus(401);}
  try{
    res.locals.uid=user.uid;
    if(!(req.method==='GET'&&req.path==='/') && req.path!=='/metric' && user.email!=='motionflyai@gmail.com' &&
       (authProjectId!==(process.env.QUOTA_PROJECT||'motionfly-render') || !(await db.collection('admins').doc(user.uid).get()).exists))return res.sendStatus(403);
    next();
  }catch{return res.sendStatus(503);}
});
styles(api,db,settings);
api.get('/director',async(req,res)=>{
  const [doc,index]=await db.getAll(settings,db.doc("directorSettings/published"));
  res.json({limit,published:index.get('items')||{},rules:DirectorSchema.parse(doc.get('rules')??[]),version:doc.get('version')??0});
});
api.post('/director',express.json({limit:'950kb'}),async(req,res)=>{
  const input=z.object({rules:DirectorSchema,version:z.number().int().nonnegative()}).strict().safeParse(req.body);
  if(!input.success)return res.sendStatus(400);
  const {rules,version}=input.data;
  const saved=await db.runTransaction(async tx=>{
    const [doc,index]=await tx.getAll(settings,db.doc("directorSettings/published"));
    if(rules.length+Object.keys(index.get('items')||{}).length>limit||Buffer.byteLength(JSON.stringify(rules))>940000)return false;
    if((doc.get('version')??0)!==version)return false;
    tx.set(settings,{rules,version:version+1,updatedAt:new Date()});
    return true;
  });
  if(!saved)return res.sendStatus(409);
  res.json({rules,version:version+1});
});
api.post('/render',async(req,res,next)=>{
  try{
    const token=await auth.verifyIdToken((req.headers.authorization||'').replace(/^Bearer /,''));
    if(!token.email_verified || token.firebase.sign_in_provider!=='google.com') return res.sendStatus(403);
    res.locals.uid=token.uid;
    next();
  }catch{return res.sendStatus(401);}
},read,async(req,res)=>{
  let meta;
  try{meta=schema.parse(JSON.parse(req.body.meta));}catch{return res.sendStatus(400);}
  const video=req.files?.video?.[0]?.buffer,voice=req.files?.voice?.[0]?.buffer;
  if(!video && !voice || voice && (voice.length>4000000 || voice.toString('ascii',0,4)!=='RIFF')) return res.sendStatus(400);
  const control=new AbortController();
  const timer=setTimeout(()=>control.abort(),155000);
  res.once('close',()=>control.abort());
  try {
    const month=await reserve(db,res.locals.uid);
    if(!month) return res.sendStatus(429);
    const bytes=await render({meta,voice:voice?.toString('base64'),video:video?.toString('base64')},control.signal);
    await settle(db,month,bytes.length);
    if(!res.destroyed) res.type('video/mp4').send(bytes);
  }catch(error){
    console.error('Render failed',error.name,error.code);
    if(!res.destroyed) res.sendStatus(503);
  }finally{clearTimeout(timer);}
});
api.use((err,req,res,next)=>res.sendStatus(400));
api.listen(Number(process.env.PORT||8080),'0.0.0.0');
