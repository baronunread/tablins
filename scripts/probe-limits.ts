import {boat,log} from "./boat.ts";
const l=await boat("GET","/limits"); log("limits",l.status,l.data);
const s=await boat("GET","/sandboxes?limit=50"); log("list",s.status,(s.data.sandboxes??[]).map((x:any)=>x.id+":"+x.state+":"+JSON.stringify(x.labels)));
