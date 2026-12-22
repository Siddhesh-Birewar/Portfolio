'use strict';

const {backup,DatabaseSync}=require('node:sqlite');
const {openDB}=require('../model.cjs');
const fs=require('node:fs');
const path=require('node:path');

(async()=>{
 const db=openDB(path.resolve(process.env.DATA_DIR||path.join(__dirname,'../data')));
 const dir=path.resolve(process.env.BACKUP_DIR||path.join(__dirname,'../backups'));
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const target=path.join(dir,'portfolio-'+new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite');
 let copy;
 try{
  // Restrict access before SQLite starts writing sensitive bytes.
  fs.closeSync(fs.openSync(target,'wx',0o600));
  await backup(db,target);
  copy=new DatabaseSync(target);
  copy.exec("PRAGMA journal_mode=DELETE; BEGIN IMMEDIATE; DELETE FROM mfa_sessions; DELETE FROM google_flows; DELETE FROM totp_flows; DELETE FROM failures;");
  copy.prepare('INSERT OR REPLACE INTO app_metadata VALUES (?,?)').run('restore_requires_enrollment','1');
  copy.exec('COMMIT');
  console.log('Created private backup. Restoring requires local authenticator enrollment:',target);
 }catch(error){
  copy?.close();
  copy=null;
  fs.rmSync(target,{force:true});
  throw error;
 }finally{
  copy?.close();
  db.close();
 }
})().catch(error=>{console.error(error.message);process.exitCode=1});
