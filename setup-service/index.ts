import {broker} from './broker.mjs';
Deno.serve((req:Request)=>broker(req,Deno.env.get('WD_APP_ID'),Deno.env.get('WD_APP_SECRET')));
