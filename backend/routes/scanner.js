import { Router, raw } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { requireAuth } from '../middlewares/requireAuth.js';
import { pool, poolConnect, sql } from '../db.js';

const router = Router();
const run = promisify(execFile);
const types = ['ARY Vales','Vales prepagados','Flotillas'];
const kinds = ['Ticket','Vale'];
const root = () => path.resolve(process.env.ARY_SCANNER_ROOT);
const manifest = () => path.join(root(),'registros');
const clean = v => String(v ?? '').trim().slice(0,160);
const segment = v => (clean(v).normalize('NFKC').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/^\.+|[. ]+$/g,'').slice(0,100) || 'Sin identificar') + '_' + createHash('sha256').update(clean(v)).digest('hex').slice(0,10);
const validDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;
const idOK = v => /^[a-f0-9-]{36}$/.test(v);
const hash = b => createHash('sha256').update(b).digest('hex');
const err = (status,message) => Object.assign(new Error(message),{status});
const wrap = f => (req,res,next) => Promise.resolve(f(req,res,next)).catch(next);
let serial = Promise.resolve();
const exclusive = f => { const p=serial.then(f,f); serial=p.catch(()=>{}); return p; };

router.use((req,res,next)=>{
  if (!process.env.ARY_SCANNER_ROOT || !process.env.JWT_SECRET || process.env.JWT_SECRET==='secret')
    return res.status(503).json({msg:'Scanner sin configurar en el servidor (almacenamiento o JWT).'});
  next();
},requireAuth,wrap(async(req,res,next)=>{
  await poolConnect;
  const q=await pool.request().input('id',sql.Int,req.user.id || null).query(
    'SELECT u.activo,u.correo,u.apps_permitidas,(SELECT TOP 1 r.nombre FROM usuario_rol ur JOIN roles r ON r.id=ur.rol_id WHERE ur.usuario_id=u.id ORDER BY ur.id DESC) rol FROM usuarios u WHERE u.id=@id');
  const u=q.recordset[0]; let apps=[];
  try { apps=JSON.parse(u?.apps_permitidas || '[]'); } catch {}
  if (!u?.activo || (u.rol!=='admin' && (!Array.isArray(apps)||!apps.includes('Scanner Tickets y Vales'))))
    return res.status(403).json({msg:'No tienes permiso para Scanner Tickets y Vales.'});
  req.scannerUser=u.correo; req.scannerAdmin=u.rol==='admin';
  await fs.mkdir(manifest(),{recursive:true});
  next();
}));

async function records() {
  const names=await fs.readdir(manifest());
  return Promise.all(names.filter(n=>/^[a-f0-9-]{36}\.json$/.test(n)).map(async n=>JSON.parse(await fs.readFile(path.join(manifest(),n),'utf8'))));
}
async function read(id) {
  if (!idOK(id)) throw err(404,'Documento no encontrado');
  try { return JSON.parse(await fs.readFile(path.join(manifest(),id+'.json'),'utf8')); }
  catch(e) { if(e.code==='ENOENT') throw err(404,'Documento no encontrado'); throw e; }
}
async function save(r) {
  const dest=path.join(manifest(),r.id+'.json'),tmp=dest+'.'+randomUUID()+'.tmp';
  await fs.writeFile(tmp,JSON.stringify(r,null,2),{flag:'wx'}); await fs.rename(tmp,dest);
}
function location(r) {
  const folder = [segment(r.type),segment(r.client||'Sin identificar'),segment(r.station||'Sin estación'),
    validDate(r.date)?r.date.slice(0,4):'Sin fecha',validDate(r.date)?r.date.slice(0,7):'Sin mes',
    validDate(r.date)?r.date:'Sin fecha',segment(r.folio||'Sin folio')];
  return path.join('documentos',...folder,r.id+'.'+r.ext);
}
function publicRecord(r) {
  const {file,original,sha256,...out}=r; return out;
}
let polaris;
async function lookup(folio,station) {
  if (!folio || !station || !process.env.POLARIS_CONNECTION_STRING || !process.env.POLARIS_TICKET_QUERY) return null;
  // Query administrada por ARY; solo cuenta SQL de lectura. Debe devolver los alias indicados en README.
  if (!polaris) {
    polaris=new sql.ConnectionPool(process.env.POLARIS_CONNECTION_STRING).connect().catch(e=>{polaris=null;throw e;});
  }
  const p=await polaris;
  const q=await p.request().input('folio',sql.NVarChar(160),folio).input('estacion',sql.NVarChar(160),station).query(process.env.POLARIS_TICKET_QUERY);
  if(q.recordset.length!==1) return null;
  const a=q.recordset[0];
  const date=a.fecha instanceof Date?a.fecha.toISOString().slice(0,10):clean(a.fecha).slice(0,10);
  if(clean(a.folio)!==folio || clean(a.estacion).toLowerCase()!==station.toLowerCase() || !clean(a.cliente) || !validDate(date)) return null;
  return {folio:clean(a.folio),station:clean(a.estacion),client:clean(a.cliente),date,amount:a.importe==null?null:Number(a.importe)};
}
async function recognize(file) {
  try {
    const {stdout}=await run(process.env.ARY_TESSERACT || 'tesseract',[file,'stdout','-l',process.env.ARY_OCR_LANG||'spa','--psm','6'],{timeout:60000,maxBuffer:1024*1024,windowsHide:true});
    return {text:stdout.slice(0,12000),warning:''};
  } catch { return {text:'',warning:'OCR no disponible o no se pudo leer; revisar manualmente.'}; }
}
function detect(text) {
  return clean(text.match(/\bfolio\s*[:#.-]?\s*(\d{2,20})\b/i)?.[1] || '');
}
function inputFields(q) {
  const type=clean(q.type),kind=clean(q.kind),date=clean(q.date);
  if(!types.includes(type)||!kinds.includes(kind)) throw err(400,'Tipo de escaneo o documento inválido.');
  if(date&&!validDate(date)) throw err(400,'Fecha inválida.');
  return {type,kind,station:clean(q.station),folio:clean(q.folio),client:clean(q.client),date};
}
async function validate(r) {
  r.status='Pendiente'; r.amount=null; r.warning='';
  if(r.folio&&r.station) {
    try {
      const found=await lookup(r.folio,r.station);
      if(found) { Object.assign(r,found,{status:'Validado'}); return; }
      r.warning=process.env.POLARIS_TICKET_QUERY?'Sin coincidencia única en Polaris.':'Consulta Polaris aún no configurada.';
    } catch { r.warning='Polaris no disponible; revisar o reintentar.'; }
  } else r.warning='Falta folio o estación.';
}
router.get('/',wrap(async(req,res)=>{
  const all=await records();
  res.json({records:all.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).map(publicRecord)});
}));
router.post('/',raw({type:['application/pdf','image/png','image/jpeg','application/octet-stream'],limit:'25mb'}),wrap(async(req,res)=>{
  const fields=inputFields(req.query),b=req.body;
  if(!Buffer.isBuffer(b)||!b.length) throw err(400,'Archivo vacío o formato no permitido.');
  const ext=b.subarray(0,5).toString()==='%PDF-'?'pdf':b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'png':b[0]===255&&b[1]===216&&b[2]===255?'jpg':'';
  if(!ext) throw err(400,'Solo se admiten PDF, PNG y JPG.');
  const batch=randomUUID(),work=path.join(root(),'temporales',batch),original=path.join('originales',batch+'.'+ext);
  await fs.mkdir(work,{recursive:true}); await fs.mkdir(path.join(root(),'originales'),{recursive:true});
  const source=path.join(work,'original.'+ext); await fs.writeFile(source,b,{flag:'wx'});
  try {
    let pages=[source];
    if(ext==='pdf') {
      try { await run(process.env.ARY_PDFTOPPM||'pdftoppm',['-f','1','-l','51','-r','300','-png',source,path.join(work,'pagina')],{timeout:120000,maxBuffer:1024*1024,windowsHide:true}); }
      catch { throw err(422,'No se pudo convertir el PDF. Comprueba Poppler/pdftoppm y que el PDF no esté protegido.'); }
      pages=(await fs.readdir(work)).filter(n=>/^pagina-\d+\.png$/.test(n)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).map(n=>path.join(work,n));
      if(!pages.length||pages.length>50) throw err(422,'El PDF debe contener de 1 a 50 páginas.');
    }
    const candidates=[];
    for(let i=0;i<pages.length;i++) {
      const p=pages[i],bytes=await fs.readFile(p),ocr=await recognize(p);
      const r={id:randomUUID(),...fields,folio:(pages.length===1?fields.folio:'')||detect(ocr.text),
        client:pages.length===1?fields.client:'',date:pages.length===1?fields.date:'',
        ext:ext==='pdf'?'png':ext,original,sha256:hash(bytes),page:i+1,pages:pages.length,
        originalName:clean(req.query.name),createdAt:new Date().toISOString(),createdBy:req.scannerUser,
        updatedAt:null,updatedBy:null,ocrText:ocr.text,ocrWarning:ocr.warning};
      await validate(r); r.file=location(r); candidates.push({r,p});
    }
    const result=await exclusive(async()=>{
      const existing=await records(),added=[],duplicates=[];
      for(const {r,p} of candidates) {
        const prev=existing.find(x=>x.sha256===r.sha256&&x.type===r.type&&x.kind===r.kind);
        if(prev){duplicates.push(publicRecord(prev));continue;}
        if(!added.length) await fs.copyFile(source,path.join(root(),original));
        const dest=path.join(root(),r.file); await fs.mkdir(path.dirname(dest),{recursive:true});
        await fs.copyFile(p,dest);
        try { await save(r); } catch(e) {await fs.unlink(dest).catch(()=>{});throw e;}
        existing.push(r); added.push(publicRecord(r));
      }
      return {added,duplicates};
    });
    res.status(201).json(result);
  } finally { await fs.rm(work,{recursive:true,force:true}); }
}));
router.patch('/:id',wrap(async(req,res)=>{
  const fields=inputFields(req.body||{});
  const updated=await exclusive(async()=>{
    const old=await read(req.params.id);
    const r={...old,...fields,updatedAt:new Date().toISOString(),updatedBy:req.scannerUser,
      history:[...(old.history||[]),{at:new Date().toISOString(),by:req.scannerUser,type:old.type,kind:old.kind,folio:old.folio,station:old.station,client:old.client,date:old.date,status:old.status}]};
    await validate(r); r.file=location(r);
    if(r.file!==old.file) {
      const dest=path.join(root(),r.file); await fs.mkdir(path.dirname(dest),{recursive:true});
      await fs.copyFile(path.join(root(),old.file),dest);
      try { await save(r); } catch(e){await fs.unlink(dest).catch(()=>{});throw e;}
      await fs.unlink(path.join(root(),old.file)).catch(()=>{});
    } else await save(r);
    return publicRecord(r);
  });
  res.json(updated);
}));
router.get('/:id/:format',wrap(async(req,res)=>{
  if(!['imagen','original'].includes(req.params.format)) throw err(404,'Formato inválido');
  const r=await read(req.params.id),original=req.params.format==='original';
  const f=path.join(root(),original?r.original:r.file);
  res.set('Cache-Control','no-store'); res.set('X-Content-Type-Options','nosniff');
  if(original) return res.download(f);
  res.type(r.ext==='jpg'?'image/jpeg':'image/png').sendFile(f);
}));
router.use((e,req,res,next)=>{
  if(res.headersSent)return next(e);
  const status=e.status===413?413:e.status||500;
  if(status>=500) console.error('Scanner:',e.code||e.name);
  res.status(status).json({msg:status===413?'Archivo mayor de 25 MB.':status<500?e.message:'Error de almacenamiento o procesamiento.'});
});
export default router;
