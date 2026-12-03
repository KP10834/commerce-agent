import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const execute=promisify(execFile);
// Windows CurrentUser DPAPI binds the demo session to the server's OS account.
async function crypt(value:string,protect:boolean){
  const method=protect?'Protect':'Unprotect';
  const cmd=" $ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::"+method+"($b,$null,'CurrentUser')))";
  const child=execute('powershell.exe',['-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,timeout:10000});
  child.child.stdin?.end(value);
  try{return (await child).stdout.trim();}catch{throw Error('Windows 자격 증명 저장소를 열 수 없습니다.');}
}
export const sealToken=(token:string)=>crypt(Buffer.from(token).toString('base64'),true);
export const unsealToken=async(value:string)=>Buffer.from(await crypt(value,false),'base64').toString();
