'use strict';
// Internet through a cloud computer's proxy (21 Dec 2026, docs/CUSTOMER_CLOUD.md).
//
// Claude Code, Codex and Grok cloud computers may only reach the internet through the provider's own HTTP proxy
// (HTTPS_PROXY). Node ignores that variable by default, so API calls, uploads and model downloads would simply fail.
// install() makes https requests and fetch use it. Without a proxy variable nothing changes, so a normal computer
// behaves exactly as before.
//
// - Only https is tunnelled (HTTP CONNECT); localhost and NO_PROXY hosts stay direct.
// - The provider's proxy may open the connection itself to add a customer's stored key, with its own certificate. Its
//   certificate authority is in the computer's own trust store, so that store is trusted next to Node's built-in list.
//   Certificate checks are never turned off.
// - A blocked address becomes one plain sentence that names the address to allow (code HOST_BLOCKED, never retried).
const http=require('node:http'),https=require('node:https'),tls=require('node:tls'),fs=require('node:fs');
const {Readable}=require('node:stream');

const SYSTEM_BUNDLES=['/etc/ssl/certs/ca-certificates.crt','/etc/pki/tls/certs/ca-bundle.crt','/etc/ssl/cert.pem'];
const LOCAL=new Set(['localhost','127.0.0.1','::1','[::1]']);
const MAX_REDIRECTS=10,CONNECT_TIMEOUT_MS=30000;

function proxyUrl(env=process.env){
 const value=env.HTTPS_PROXY||env.https_proxy||env.ALL_PROXY||env.all_proxy||'';if(!value)return null;
 let url;try{url=new URL(value.includes('://')?value:'http://'+value);}catch{return null;}
 return ['http:','https:'].includes(url.protocol)?url:null;
}
// NO_PROXY: exact hosts, .suffix, *.suffix, host:port and *. Address ranges are left to the provider's proxy.
function direct(hostname,port,env=process.env){
 const host=String(hostname).toLowerCase();if(LOCAL.has(host))return true;
 return String(env.NO_PROXY||env.no_proxy||'').toLowerCase().split(/[\s,]+/).filter(Boolean).some(rule=>{
  if(rule==='*')return true;
  const match=/^(.*?)(?::(\d+))?$/.exec(rule);if(match[2]&&match[2]!==String(port||443))return false;
  const name=match[1].replace(/^\*?\./,'');
  return host===name||(/^\*?\./.test(match[1])||!/^[\d.]+$/.test(name))&&host.endsWith('.'+name);
 });
}
function blockedError(host){
 const error=Error('This cloud computer is not allowed to reach '+host+'. Add '+host+' to the allowed domains in its network settings, then try again.');
 error.code='HOST_BLOCKED';error.host=host;return error;
}
// Claude Code's proxy answers for a blocked address itself, with this header.
function deniedBy(headers){return /host_not_allowed/i.test(String(headers?.['x-deny-reason']||''));}

function trustedCertificates(env=process.env,read=fs.readFileSync){
 const lists=[tls.rootCertificates];
 try{if(typeof tls.getCACertificates==='function')lists.push(tls.getCACertificates('default'));}catch{}
 for(const file of new Set([env.NODE_EXTRA_CA_CERTS,env.SSL_CERT_FILE,...SYSTEM_BUNDLES].filter(Boolean))){
  try{lists.push(String(read(file,'utf8')).match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)||[]);}catch{}
 }
 return [...new Set(lists.flat())];
}

// Gives a new secure connection to its request once the greeting (TLS handshake) is done. Newer Node versions (22.24)
// drop a connection that already has something to read when a request takes it over. That protects idle connections that
// are used again. Ours are new and used once, but the network's greeting can arrive while a slow or busy computer is
// still handing the connection over, and every request then failed with "socket hang up" (seen on 21 Dec 2026).
function handOver(secure,done){
 const timer=setTimeout(()=>secure.destroy(Object.assign(Error('The secure connection was not answered in time.'),{code:'ETIMEDOUT'})),CONNECT_TIMEOUT_MS);
 const failed=error=>{clearTimeout(timer);done(error);},closed=()=>failed(Object.assign(Error('The connection was closed before it was ready.'),{code:'ECONNRESET'}));
 secure.once('error',failed);secure.once('close',closed);
 secure.once('secureConnect',()=>{
  clearTimeout(timer);secure.removeListener('error',failed);secure.removeListener('close',closed);
  try{if(typeof secure._handle?.hasPendingRead==='function')secure._handle.hasPendingRead=()=>false;}catch{}
  done(null,secure);
 });
}

class TunnelAgent extends https.Agent{
 constructor(options={}){super({keepAlive:false,...options});this.env=options.env||process.env;this.ca=options.ca;}
 createConnection(options,callback){
  const host=options.host||options.hostname,port=options.port||443,proxy=proxyUrl(this.env);
  const secure=socket=>tls.connect({...options,...(this.ca?{ca:this.ca}:{}),...(socket?{socket,host:undefined,port:undefined}:{}),servername:options.servername||(/^[\d.]+$|:/.test(host)?undefined:host)});
  if(!proxy||direct(host,port,this.env))return secure(null);
  const target=(host.includes(':')?'['+host+']':host)+':'+port;
  const auth=proxy.username?{'Proxy-Authorization':'Basic '+Buffer.from(decodeURIComponent(proxy.username)+':'+decodeURIComponent(proxy.password)).toString('base64')}:{};
  let settled=false;const done=(error,socket)=>{if(settled)return;settled=true;callback(error,socket);};
  const request=(proxy.protocol==='https:'?https:http).request({host:proxy.hostname.replace(/^\[|\]$/g,''),port:proxy.port||(proxy.protocol==='https:'?443:80),method:'CONNECT',path:target,agent:false,headers:{Host:target,...auth},...(proxy.protocol==='https:'&&this.ca?{ca:this.ca}:{})});
  request.setTimeout(CONNECT_TIMEOUT_MS,()=>request.destroy(Object.assign(Error('The cloud computer\'s network proxy did not answer in time.'),{code:'ETIMEDOUT'})));
  request.once('connect',(response,socket,head)=>{
   request.setTimeout(0);socket.setTimeout(0);
   if(response.statusCode!==200){socket.destroy();return done([403,407].includes(response.statusCode)||deniedBy(response.headers)?blockedError(host):Object.assign(Error('The cloud computer\'s network proxy refused the connection ('+response.statusCode+').'),{code:'ECONNRESET'}));}
   if(head?.length)socket.unshift(head);
   handOver(secure(socket),done);
  });
  request.once('error',error=>done(error));request.end();
  return undefined;
 }
}

// fetch for https addresses behind the proxy. It covers what the companion uses: any body FormData/Blob/Buffer/string,
// redirect error|follow|manual, abort signals and streamed responses. A redirect to another origin drops the sign-in.
function tunnelFetch({agent,nativeFetch,env=process.env}){
 return async function fetch(input,init={}){
  const first=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  if(first.protocol!=='https:'||direct(first.hostname,first.port,env)||(typeof Request!=='undefined'&&input instanceof Request))return nativeFetch(input,init);
  const prepared=new Request(first,{method:init.method,headers:init.headers,...(init.body!=null?{body:init.body,duplex:'half'}:{})});
  let method=prepared.method,url=first,headers=Object.fromEntries(prepared.headers),body=init.body!=null?Buffer.from(await prepared.arrayBuffer()):null;
  for(let hop=0;;hop++){
   const response=await new Promise((resolve,reject)=>{
    if(init.signal?.aborted)return reject(init.signal.reason);
    const request=https.request(url,{method,agent,headers:{accept:'*/*','user-agent':'node',...headers,...(body?{'content-length':String(body.length)}:{})}},resolve);
    const abort=()=>request.destroy(init.signal.reason);init.signal?.addEventListener('abort',abort,{once:true});
    request.once('close',()=>init.signal?.removeEventListener('abort',abort));
    request.once('error',error=>reject(init.signal?.aborted?init.signal.reason:error));request.end(body||undefined);
   });
   if(deniedBy(response.headers)){response.resume();throw blockedError(url.hostname);}
   const location=response.headers.location,redirect=[301,302,303,307,308].includes(response.statusCode)&&location;
   if(redirect&&init.redirect!=='manual'){
    response.resume();if(init.redirect==='error')throw new TypeError('fetch failed: unexpected redirect');
    if(hop>=MAX_REDIRECTS)throw new TypeError('fetch failed: too many redirects');
    const next=new URL(location,url);if(next.protocol!=='https:')throw new TypeError('fetch failed: redirect to an insecure address');
    if(next.origin!==url.origin)for(const name of ['authorization','cookie','proxy-authorization'])delete headers[name];
    if(response.statusCode===303&&method!=='HEAD'||[301,302].includes(response.statusCode)&&method==='POST'){method='GET';body=null;for(const name of ['content-type','content-length'])delete headers[name];}
    url=next;continue;
   }
   const plain=new Headers();for(let i=0;i<response.rawHeaders.length;i+=2)plain.append(response.rawHeaders[i],response.rawHeaders[i+1]);
   const empty=method==='HEAD'||[204,205,304].includes(response.statusCode);if(empty)response.resume();
   return new Response(empty?null:Readable.toWeb(response),{status:response.statusCode,statusText:response.statusMessage,headers:plain});
  }
 };
}

let installed=null;
/** Uses the provider's proxy for this process and the tools it starts. Returns {active, proxy} without credentials. */
function install({env=process.env,force=false}={}){
 if(installed&&!force)return installed;
 const proxy=proxyUrl(env);if(!proxy)return installed={active:false};
 const ca=trustedCertificates(env),agent=new TunnelAgent({env,ca});
 https.globalAgent=agent;globalThis.fetch=tunnelFetch({agent,nativeFetch:globalThis.fetch,env});
 // pip and the Python model download check certificates against their own lists unless they are pointed here.
 const bundle=SYSTEM_BUNDLES.find(file=>fs.existsSync(file));
 if(bundle)for(const name of ['SSL_CERT_FILE','REQUESTS_CA_BUNDLE','PIP_CERT'])if(!env[name])env[name]=bundle;
 return installed={active:true,proxy:proxy.protocol+'//'+proxy.host};
}
module.exports={install,proxyUrl,direct,deniedBy,blockedError,trustedCertificates,TunnelAgent,tunnelFetch};
