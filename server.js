#!/usr/bin/env node
// Kworld multiplayer server — sem dependências (Node 18+). Uso: node server.js [porta]
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),zlib=require('zlib');
const PORT=+process.env.PORT||+process.argv[2]||3000;
const GAME=process.env.GAME_FILE||path.join(__dirname,'index.html');
const MAX_ROOMS=200,MAX_PEERS=12,MAX_MSG=64*1024,MAX_EDITS=20000;
const rooms=new Map(); // name -> {peers:Map(id->client), edits:Map(key->item)}
let gz=null,gzT=0;
function page(){try{const st=fs.statSync(GAME);if(!gz||st.mtimeMs!==gzT){gz=zlib.gzipSync(fs.readFileSync(GAME),{level:9});gzT=st.mtimeMs}return gz}catch(e){return null}}
const srv=http.createServer((req,res)=>{
  const u=req.url.split('?')[0];
  if(u==='/health'){res.writeHead(200,{'content-type':'text/plain'});return res.end('ok '+rooms.size+' salas')}
  if(u==='/'||u==='/index.html'){const b=page();if(!b){res.writeHead(404);return res.end('index.html não encontrado ao lado do server.js')}
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','content-encoding':'gzip','cache-control':'no-cache'});return res.end(b)}
  res.writeHead(404);res.end('404');
});
// ---- WebSocket mínimo (RFC 6455) ----
const GUID='258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
function frame(op,buf){const n=buf.length;let h;if(n<126)h=Buffer.from([0x80|op,n]);else if(n<65536){h=Buffer.alloc(4);h[0]=0x80|op;h[1]=126;h.writeUInt16BE(n,2)}else{h=Buffer.alloc(10);h[0]=0x80|op;h[1]=127;h.writeBigUInt64BE(BigInt(n),2)}return Buffer.concat([h,buf])}
srv.on('upgrade',(req,sock)=>{
  if((req.url.split('?')[0])!=='/ws'||!req.headers['sec-websocket-key']){sock.destroy();return}
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+crypto.createHash('sha1').update(req.headers['sec-websocket-key']+GUID).digest('base64')+'\r\n\r\n');
  sock.setNoDelay(true);
  const c={id:crypto.randomBytes(5).toString('hex'),sock,room:null,pres:{},tokens:60,last:Date.now(),
    send(o){if(sock.destroyed)return;try{sock.write(frame(1,Buffer.from(JSON.stringify(o))))}catch(e){}}};
  let buf=Buffer.alloc(0),frag=[];
  sock.on('data',d=>{buf=Buffer.concat([buf,d]);if(buf.length>MAX_MSG*2){sock.destroy();return}
    for(;;){if(buf.length<2)break;const op=buf[0]&15,fin=buf[0]&0x80,masked=buf[1]&0x80;let len=buf[1]&127,off=2;
      if(len===126){if(buf.length<4)break;len=buf.readUInt16BE(2);off=4}else if(len===127){if(buf.length<10)break;len=Number(buf.readBigUInt64BE(2));off=10}
      if(len>MAX_MSG){sock.destroy();return}
      if(!masked){sock.destroy();return}
      if(buf.length<off+4+len)break;
      const mk=buf.slice(off,off+4),pl=Buffer.from(buf.slice(off+4,off+4+len));for(let i=0;i<len;i++)pl[i]^=mk[i&3];
      buf=buf.slice(off+4+len);
      if(op===8){sock.end(frame(8,Buffer.alloc(0)));return}
      if(op===9){sock.write(frame(10,pl));continue}
      if(op===10)continue;
      if(op===1||op===0){frag.push(pl);if(fin){const s=Buffer.concat(frag).toString();frag=[];onMsg(c,s)}}
    }});
  const bye=()=>{leave(c)};sock.on('close',bye);sock.on('error',bye);
});
function leave(c){const r=c.room;if(!r)return;c.room=null;r.peers.delete(c.id);
  for(const p of r.peers.values())p.send({t:'left',peer:c.id});
  if(!r.peers.size)setTimeout(()=>{const x=rooms.get(r.name);if(x===r&&!r.peers.size)rooms.delete(r.name)},10*60*1000)}
function onMsg(c,s){
  let m;try{m=JSON.parse(s)}catch(e){return}if(!m||typeof m!=='object')return;
  const now=Date.now();c.tokens=Math.min(60,c.tokens+(now-c.last)/1000*40);c.last=now;
  if(--c.tokens<0)return; // limite ~40 msg/s
  if(m.t==='join'){
    if(c.room)return;const name=String(m.room||'').toLowerCase().replace(/[^a-z0-9-]/g,'').slice(0,24);if(!name){c.sock.destroy();return}
    let r=rooms.get(name);if(!r){if(rooms.size>=MAX_ROOMS){c.send({t:'err',e:'full'});return}r={name,peers:new Map(),edits:new Map()};rooms.set(name,r)}
    if(r.peers.size>=MAX_PEERS){c.send({t:'err',e:'full'});return}
    c.room=r;r.peers.set(c.id,c);
    c.send({t:'welcome',id:c.id,peers:[...r.peers.values()].filter(p=>p!==c).map(p=>({peer:p.id,presence:p.pres}))});
    const all=[...r.edits.values()];for(let i=0;i<all.length;i+=40)c.send({t:'ev',ev:'w',from:'server',data:all.slice(i,i+40)});
    return}
  const r=c.room;if(!r)return;
  if(m.t==='pres'){if(!m.data||typeof m.data!=='object')return;c.pres=m.data;for(const p of r.peers.values())if(p!==c)p.send({t:'pres',peer:c.id,presence:c.pres})}
  else if(m.t==='emit'){const ev=String(m.ev||'').slice(0,8);if(!ev)return;
    if(ev==='w'&&Array.isArray(m.data)){for(const i of m.data.slice(0,40)){if(i&&typeof i.k==='string'&&/^-?\d+,-?\d+$/.test(i.k)){r.edits.delete(i.k);r.edits.set(i.k,i);if(r.edits.size>MAX_EDITS)r.edits.delete(r.edits.keys().next().value)}}}
    for(const p of r.peers.values())if(p!==c)p.send({t:'ev',ev,from:c.id,data:m.data})}
}
srv.listen(PORT,()=>console.log('Kworld server rodando em http://localhost:'+PORT+'  (jogo em / e WebSocket em /ws)'));
