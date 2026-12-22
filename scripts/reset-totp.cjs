'use strict';

const path = require('node:path');
const { audit, openDB } = require('../model.cjs');

if (process.argv.length !== 3 || process.argv[2] !== '--confirm') {
  console.error('This revokes owner sessions and clears authenticator enrollment. Stop the server, then run npm run reset:totp -- --confirm.');
  process.exit(1);
}

const db = openDB(path.resolve(process.env.DATA_DIR || path.join(__dirname, '../data')));
try {
  db.exec('BEGIN IMMEDIATE');
  const owner = db.prepare('UPDATE google_owner SET seed=NULL,last_step=-1 WHERE id=1').run();
  db.exec("DELETE FROM mfa_sessions; DELETE FROM google_flows; DELETE FROM totp_flows; DELETE FROM failures WHERE bucket LIKE 'totp-%';");
  audit(db, 'Owner authenticator reset locally');
  db.exec('COMMIT');
  console.log(owner.changes ? 'Restart the server and sign in with the same Google account to enroll again.' : 'No Google owner was enrolled.');
} catch (error) {
  db.exec('ROLLBACK');
  console.error('Could not reset authenticator enrollment:', error.code || error.name);
  process.exitCode = 1;
} finally {
  db.close();
}
