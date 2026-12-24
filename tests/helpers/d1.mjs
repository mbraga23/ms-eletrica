import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
export function database(){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');
 sqlite.exec(readFileSync(new URL('../../db/wallbox-leads.sql',import.meta.url),'utf8'));
 sqlite.exec(readFileSync(new URL('../../db/migrations/003_wallbox_notification_outbox.sql',import.meta.url),'utf8'));
 const adapter={prepare(sql){let args=[];return {sql,bind(...values){args=values;return this;},execute(){const s=sqlite.prepare(sql);return s.columns().length?{results:s.all(...args)}:{results:[],meta:s.run(...args)};},async first(){return sqlite.prepare(sql).get(...args)||null;},async run(){return {meta:sqlite.prepare(sql).run(...args)};},async all(){return {results:sqlite.prepare(sql).all(...args)};}};},async batch(statements){sqlite.exec('BEGIN');try{const result=statements.map(s=>s.execute());sqlite.exec('COMMIT');return result;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
 return {sqlite,adapter};
}
