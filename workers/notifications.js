import { drainNotifications } from '../functions/lib/notification-outbox.js';
export default {
  async scheduled(_controller,env){
    const counts=await drainNotifications(env);
    console.log(JSON.stringify({event:'wallbox_notification_batch',counts}));
  },
  async fetch(){return new Response('Not found',{status:404});}
};
