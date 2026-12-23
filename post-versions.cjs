'use strict';
// One post, one folder; inside it one folder per platform with its video and its caption together
// (docs/FILE_ORGANIZATION.md). Where the disk allows it the video takes its space only once.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {clipFolder,folderIn,isFile,text,json,duplicate}=require('./package-files.cjs');
const parseTweet=require('./vendor/x-caption.cjs');

// The tall video goes to the phone feeds, the wide one to X and LinkedIn.
const PLATFORMS={
 instagram:{name:'Instagram',shape:'9x16',max:2200},
 tiktok:{name:'TikTok',shape:'9x16',max:2200},
 youtube:{name:'YouTube',shape:'9x16',max:5000},
 facebook:{name:'Facebook',shape:'9x16',max:5000},
 threads:{name:'Threads',shape:'9x16',max:500},
 x:{name:'X',shape:'16x9',max:280},
 linkedin:{name:'LinkedIn',shape:'16x9',max:3000}
};
const NAMES=Object.keys(PLATFORMS);
/** What an AI needs to know to write them, in one line each. */
const RULES={
 instagram:'up to 2,200 characters; the first line is the hook',
 tiktok:'up to 2,200 characters; short and direct, a few fitting hashtags',
 youtube:'description up to 5,000 characters, plus youtubeTitle up to 100 characters without < or >; it goes out as a Short',
 facebook:'up to 5,000 characters; conversational',
 threads:'up to 500 characters; one thought, opens a conversation',
 x:'up to 280 characters as X counts them (links count 23, emoji 2)',
 linkedin:'up to 3,000 characters; the lesson and why it matters at work'
};

/** null when fine, else what is wrong in plain words. */
function captionProblem(platform,text){
 const rule=PLATFORMS[platform];if(!rule)return 'Unknown platform: '+platform;
 if(typeof text!=='string'||!text.trim())return 'The '+rule.name+' caption is missing.';
 if(platform==='x'){const x=parseTweet(text);return !x.valid||x.weightedLength>280?'The X caption is too long: '+x.weightedLength+' of 280 characters as X counts them.':null;}
 const length=platform==='threads'?[...text].length:platform==='youtube'?Buffer.byteLength(text):text.length;
 return length>rule.max?'The '+rule.name+' caption is too long: '+length+' of '+rule.max+' characters.':null;
}
function titleProblem(title){return typeof title!=='string'||!title.trim()||title.length>100||/[<>\r\n]/.test(title)?'YouTube needs youtubeTitle: one line of up to 100 characters without < or >.':null;}
const cut=(text,max)=>{const letters=[...String(text)];return letters.length<=max?String(text):letters.slice(0,max-1).join('').replace(/\s+\S*$/,'')+'…';};
const plainTitle=title=>cut(String(title||'').replace(/[<>\r\n]+/g,' ').replace(/\s+/g,' ').trim()||'Clip',100);

/** Shortens at a word until the platform takes it. */
function fit(platform,text){let out=String(text),n=Math.min([...out].length,PLATFORMS[platform].max);while(captionProblem(platform,out)&&n>1){n=Math.floor(n*.9);out=cut(text,n);}return out;}
/** Every platform has a caption from the start. Missing ones are first drafts from the ones that exist. */
function completeCaptions(clip){
 const own=clip.captions||{},base=['instagram','facebook','linkedin','tiktok','youtube','threads','x'].map(p=>own[p]).find(Boolean)||clip.title||'Clip',short=own.x||own.threads||base;
 return {captions:Object.fromEntries(NAMES.map(p=>[p,own[p]||fit(p,['x','threads'].includes(p)?short:base)])),youtubeTitle:titleProblem(clip.youtubeTitle)?plainTitle(clip.title):clip.youtubeTitle.trim()};
}
/** Which cut and shape a platform gets: a short cut, when there is one, goes to the phone feeds. */
function versionOf(platform,clip,short){const shape=PLATFORMS[platform].shape,source=short&&shape==='9x16'?short:clip;return {clip:source,shape,file:source.files[shape],caption:source.captions[platform]};}

/** All captions of one clip in one text file. */
function captionText(clip){return clip.number+' · '+clip.title+'\n'+NAMES.filter(p=>clip.captions[p]).map(p=>'\n'+PLATFORMS[p].name.toUpperCase()+'\n'+(p==='youtube'?'Title: '+clip.youtubeTitle+'\n\n':'')+clip.captions[p]+'\n').join('');}

// Every version is a file of its own: saving over the TikTok video never touches the others or the original.
function place(source,destination){
 // A finished package never changes its videos, so a file that is already there stays, also one the person edited.
 let found=null;try{found=fs.lstatSync(destination);}catch{}
 if(found&&!found.isFile())throw Error('A version file must be a real file.');
 if(found?.size)return;
 // A full disk costs the extra copy, never the clip: its videos are one folder up.
 try{duplicate(source,destination);}catch(error){if(error.code!=='ENOSPC')throw error;}
}
const plain=body=>String(body??'').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
/** The words in a text file, also as Windows sometimes saves them (UTF-16). `false` when they can't be read for sure. */
function onDisk(file){
 try{
  const f=fs.lstatSync(file);if(!f.isFile()||f.size>=60000)return null;
  const bytes=fs.readFileSync(file),utf16=bytes[0]===0xff&&bytes[1]===0xfe?'utf-16le':bytes[0]===0xfe&&bytes[1]===0xff?'utf-16be':null,said=plain(new TextDecoder(utf16||'utf-8').decode(bytes));
  return /[\uFFFD\0]/.test(said)?false:said;
 }catch{return null;}
}
// Every text itsends writes is noted first, so after a stop halfway a draft is never taken for the person's own words.
const mark=words=>crypto.createHash('sha256').update(plain(words)).digest('hex').slice(0,20);
function writtenHere(root){try{const list=isFile(root,'WORK/texts.json')?JSON.parse(fs.readFileSync(path.join(root,'WORK','texts.json'),'utf8')):[];return new Set(Array.isArray(list)?list:[]);}catch{return new Set();}}
function noteTexts(root,texts){const list=writtenHere(root),next=texts.map(mark).filter(m=>!list.has(m));if(next.length)json(path.join(folderIn(root,'WORK'),'texts.json'),[...list,...next].slice(-4000));}
/** What the person wrote into Caption.txt or Title.txt after itsends did. Their words come before a draft. */
function editsOf(root,clip,short){
 const own={captions:{},unreadable:[]};
 if(!clip.versions)return own;
 const ours=writtenHere(root),theirs=(now,last)=>now&&now!==plain(last)&&!ours.has(mark(now));
 const said=(platform,name)=>{const relative=clipFolder(clip)+'/'+PLATFORMS[platform].name+'/'+name;return isFile(root,relative)?onDisk(path.join(root,relative)):null;};
 for(const platform of NAMES){const now=said(platform,'Caption.txt');if(now===false)own.unreadable.push(platform);else if(theirs(now,versionOf(platform,clip,short).caption))own.captions[platform]=now;}
 const title=said('youtube','Title.txt');if(title===false)own.unreadable.push('youtube');else if(theirs(title,versionOf('youtube',clip,short).clip.youtubeTitle))own.youtubeTitle=title;
 return own;
}
/** Writes a text; what somebody else wrote there in the meantime stays next to it as "… (earlier).txt". */
function replaceText(file,next,last){
 const now=onDisk(file);
 if(now===false||now&&now!==plain(next)&&(last===undefined||now!==plain(last))){
  const base=file.replace(/\.txt$/,'');let copy=base+' (earlier).txt';for(let n=2;fs.existsSync(copy)&&n<50;n++)copy=base+' (earlier '+n+').txt';
  if(now===false)fs.renameSync(file,copy);else text(copy,now+'\n');
 }
 text(file,next);
}
/**
 * Writes <clip folder>/Instagram, /TikTok, … each with its video and Caption.txt. Returns the folders, relative to root.
 * `before` is the clip as it was last written; `keep` names texts of the person that stay as they are.
 */
function writeVersions(root,directory,clip,short,{before,beforeShort,keep=[]}={}){
 const folders={};
 noteTexts(root,NAMES.map(p=>versionOf(p,clip,short).caption).concat(versionOf('youtube',clip,short).clip.youtubeTitle));
 for(const platform of NAMES){
  const version=versionOf(platform,clip,short),relative=directory+'/'+PLATFORMS[platform].name,folder=folderIn(root,relative),last=before?.versions?versionOf(platform,before,beforeShort):null;
  place(path.join(root,version.file),path.join(folder,clip.number+'_'+clip.slug+'.mp4'));
  if(!keep.includes(platform))replaceText(path.join(folder,'Caption.txt'),version.caption+'\n',last?.caption);
  if(platform==='youtube'&&!keep.includes('title'))replaceText(path.join(folder,'Title.txt'),version.clip.youtubeTitle+'\n',last?.clip.youtubeTitle);
  folders[platform]=relative;
 }
 return folders;
}
module.exports={PLATFORMS,NAMES,RULES,captionProblem,titleProblem,plainTitle,completeCaptions,versionOf,captionText,editsOf,replaceText,writeVersions};
