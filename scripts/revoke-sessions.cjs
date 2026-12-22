'use strict';

const path=require('node:path');
const {openDB,audit}=require('../model.cjs');

const db=openDB(path.resolve(process.env.DATA_DIR||path.join(__dirname,'../data')));
try{
 db.exec('BEGIN IMMEDIATE; DELETE FROM mfa_sessions; DELETE FROM google_flows; DELETE FROM totp_flows;');
 audit(db,'All owner sessions revoked locally');
 db.exec('COMMIT');
 console.log('Owner sessions and pending sign-ins revoked.');
}catch(error){
 db.exec('ROLLBACK');
 console.error(error.message);
 process.exitCode=1;
}finally{db.close()}
