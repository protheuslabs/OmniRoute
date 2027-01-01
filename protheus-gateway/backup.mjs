import { DatabaseSync, backup } from 'node:sqlite';
import { closeSync, openSync, unlinkSync } from 'node:fs';

const [source,destination]=process.argv.slice(2);
if (!source || !destination) throw new Error('Usage: backup.mjs <existing-database> <new-backup-path>');
const db=new DatabaseSync(source,{readOnly:true});
let created=false;
try {
  const fd=openSync(destination,'wx',0o600); closeSync(fd); created=true;
  await backup(db,destination);
  const copy=new DatabaseSync(destination,{readOnly:true});
  try {
    const check=copy.prepare('PRAGMA integrity_check').all();
    if (check.length!==1 || check[0].integrity_check!=='ok') throw new Error('Backup integrity check failed');
    const count=copy.prepare('SELECT count(*) n FROM requests').get().n;
    console.log(JSON.stringify({status:'verified',requests:count}));
  } finally { copy.close(); }
} catch(error) {
  if(created) unlinkSync(destination);
  throw error;
} finally { db.close(); }
