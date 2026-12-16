export const counter = `const { app, ui, act, t } = PatchSDK
publish(app("local.counter.view").title("Counter").version("1.0.0")
 .window("main", { title:"Counter", width:360, height:260 })
 .ui("main", ui.model("main")
   .state({ count:t.u32 }, { count:0 })
   .on("up",act.event(t.unit).run(b =>
     b.set("count",b.get("count").add(1))))
   .view(v => v.column("root", {}, [
     v.text("count", v.get("count").formatInt()),
     v.button("plus","Increment").on("click","up")
   ])))
 .build())`
export const inventory = `const { app,ui,act,t }=PatchSDK
const row=t.record({id:t.u32,name:t.string(80)})
const rows=t.list(row,100)
const form=ui.model("inventory")
 .state({changes:t.u32,text:t.string(80),rows,doc:t.string(64),rev:t.u32,next:t.u32,filter:t.string(80),status:t.string(256)},
  {changes:0,text:"",doc:"",rev:0,next:3,filter:"",rows:[{id:1,name:"Synth cable"},{id:2,name:"Headphones"}],status:"Ready"})
for(const key of ["text","filter"]) form.on(key,act.event(t.record({value:t.string(80)}))
 .run(b=>b.set(key,b.event.field("value"))))
form.on("mount",act.event(t.unit).run(b=>b.request(b.cap("storage"),"watch",{}, {ok:"watching",error:"error"})))
.on("watching",act.reply("directory/1","watch",t.unit).run(b=>b.subscribe(b.result,{key:"directory",handler:"changed"})))
.on("changed",act.signal(t.unit).run(b=>b.set("changes",b.get("changes").add(1))))
form.on("add",act.event(t.unit).run(b=>{
 b.if(b.get("text").length().gt(0), c=>{
   c.set("rows",c.get("rows").append({name:c.get("text"),id:c.get("next")}))
   c.set("next",c.get("next").add(1))
   c.set("text","")
 })
})).on("delete",act.event(row).run(b=>{
 b.request(b.cap("dialog"),"confirm",{message:"Remove item?"},
   {ok:"confirmed",error:"error",capture:b.event})
})).on("confirmed",act.reply("dialogs/1","confirm",row).run(b=>{
 b.if(b.result.field("confirmed"),c=>{
   const all=c.get("rows")
   c.each(all,100,(d,item,i)=>d.if(item.field("id").eq(d.capture.field("id")),
     e=>e.set("rows",e.get("rows").remove(i))))
 })
})).on("error",act.failure(t.unit).run(b=>b.set("status",b.event.field("message"))))
form.on("save",act.event(t.unit).run(b=>{
 const opts={ok:"saved",error:"error"}
 const text=b.get("rows").json()
 b.if(b.get("doc").eq(""),c=>c.request(c.cap("storage"),"createFile",{name:"Inventory.json",text},opts),
 c=>c.request(c.cap("storage"),"write",{id:c.get("doc"),expectedRev:c.get("rev"),text},opts))
})).on("saved",act.reply("directory/1","createFile",t.unit).run(b=>{
 b.set("doc",b.result.field("id"));b.set("rev",b.result.field("contentRev"));b.set("status","Saved")
})).on("load",act.event(t.unit).run(b=>b.request(b.cap("storage"),"resolve",{base:"root",path:"Inventory.json"},{ok:"listed",error:"error"})))
.on("listed",act.reply("directory/1","list",t.unit).run(b=>{
 b.request(b.cap("storage"),"readText",{id:b.result.field("id")},{ok:"loaded",error:"error"})
})).on("loaded",act.reply("directory/1","readText",t.unit).run(b=>{
 b.set("rows",b.result.field("text").parse())
 b.set("doc",b.result.field("id"));b.set("rev",b.result.field("contentRev"));b.set("status","Loaded")
 b.each(b.get("rows"),100,(c,r)=>c.if(r.field("id").gte(c.get("next")),d=>d.set("next",r.field("id").add(1))))
}))
form.view(v=>v.column("content",{},[
 v.text("heading","Inventory"),v.text("updates",v.get("changes").formatInt().concat(" · directory updates")),
 v.row("entry",{},[v.input("item",v.get("text"),{label:"New item",max:80}).on("change","text").on("submit","add"),
   v.button("add","Add").on("click","add")]),
 v.input("filter",v.get("filter"),{label:"Filter",max:80}).on("change","filter"),
 v.list("items",v.get("rows"),{keyBy:"id",max:100,item:r=>
   v.when(r.field("name").lower().contains(v.get("filter").lower()),v.row("item",{},[
     v.text("label",r.field("name")),v.button("remove","Remove").on("click","delete",r)
   ]))}),
 v.row("actions",{},[v.button("save","Save").on("click","save"),v.button("load","Load").on("click","load"),v.text("status",v.get("status"))])
]))
publish(app("local.inventory.view").title("Inventory")
 .window("main",{title:"Inventory"})
 .require("storage",{iface:"directory/1",source:"builtin:files",rights:["watch","resolve","readText","createFile","write"]})
 .require("dialog",{iface:"dialogs/1",source:"builtin:dialogs",rights:["confirm"]})
 .ui("main",form).build())`
export const instrumentPrograms = `const {app,ui,act,t,score}=PatchSDK
const step=t.record({id:t.u32,midi:t.u32,on:t.bool})
const line=[36,43,48,39,36,51,43,46,41,48,53,44,39,46,51,43]
const notes=line.map((midi,i)=>({id:i+1,midi,on:i%4!==3}))
const display=PatchSDK.frame.program("Scope")
 .input("samples",t.list(t.f32,128)).limits({maxWork:4000,maxCommands:130})
 .draw(b=>b.pairs(b.input.field("samples"),128,({a,next,i,count})=>{
  const x=k=>k.toF32().mul(b.width).div(count.sub(1).toF32())
  const y=k=>b.height.mul(k.clamp(-1,1).mul(-.45).add(.5))
  b.line(x(i),y(a),x(i.add(1)),y(next),{color:"#85e3ca",width:1.6})
 }))
const pattern=score.program("Pulse line").ticksPerBeat(480)
 .param("notes",t.array(step,16),notes)
 .limits({maxTicks:3840,maxNotes:16,maxWork:2000})
 .generate(b=>b.repeat(16,16,(c,i)=>{
   const row=c.params.notes.atProven(i)
   c.if(row.field("on"),d=>d.emitNote({tick:i.mul(240),duration:210,
    midi:row.field("midi"),velocity:c.choose(i.and(3).eq(0),.85,.58),wave:c.params.wave}))
 }))
`
export const synth = `${instrumentPrograms}const m=ui.model("instrument").state({
 notes:t.array(step,16),wave:t.string(12),tone:t.f32,bpm:t.u32,status:t.string(512)
},{notes,wave:"saw",tone:.22,bpm:112,status:"Ready"})
const reply={ok:"ready",error:"error",latest:"transport"}
m.on("play",act.event(t.unit).run(b=>{
 b.set("status","Preparing…")
 b.request(b.cap("audio"),"play",{score:b.program("line"),params:{notes:b.get("notes"),wave:b.get("wave")},tone:b.get("tone"),bpm:b.get("bpm")},reply)
})).on("stop",act.event(t.unit).run(b=>b.request(b.cap("audio"),"stop",{},reply)))
.on("ready",act.reply("synth/1","play",t.unit).run(b=>b.set("status",b.result.field("status"))))
.on("error",act.failure(t.unit).run(b=>b.set("status",b.event.field("message"))))
for(const [key,type] of Object.entries({tone:t.f32,bpm:t.u32,wave:t.string(12)}))
 m.on(key,act.event(t.record({value:type})).run(b=>{
 b.set(key,b.event.field("value"))
 if(key==="tone")b.send(b.cap("audio"),"setParam",{value:b.get(key)})
 else b.set("status","Press Play to apply")
 }))
m.on("edit",act.event(step).run(b=>{
 b.set("notes",b.get("notes").replace(b.event.field("id").sub(1),b.event))
 b.set("status","Press Play to apply")
}))
m.view(v=>v.column("panel",{},[
 v.row("transport",{},[v.text("status",v.get("status")),
 v.button("play","▶ Play",{active:true}).on("click","play"),v.button("stop","Stop").on("click","stop")]),
 v.surface("waveform",v.program("display")),
 v.row("settings",{},[
 v.select("wave",v.get("wave"),["saw","square","triangle","sine"],{label:"Wave"}).on("change","wave"),
 v.slider("tempo",v.get("bpm"),{label:"BPM",min:60,max:190}).on("change","bpm"),
 v.slider("tone",v.get("tone"),{label:"Tone",min:.01,max:1,step:.01}).on("change","tone")]),
 v.text("help","STEP   /   Toggle the gate above each MIDI pitch"),
 v.list("notes",v.get("notes"),{columns:8,keyBy:"id",max:16,item:r=>{
 const id=r.field("id"),midi=r.field("midi"),on=r.field("on")
 return v.column("step",{},[
 v.button("gate",id.formatInt(),{active:on}).on("click","edit",{id,midi,on:on.not()}),
 v.input("pitch",midi,{type:"number",min:0,max:127,ariaLabel:"Pitch"}).on("change","edit",{id,midi:v.event("value"),on})
 ])
 }})
]))
publish(app("local.studio.view").title("Synth Studio").window("main",{title:"Synth Studio",width:880,height:564})
 .require("audio",{iface:"synth/1",source:"builtin:synth",rights:["scope","play","stop","setParam"]})
 .program("display",display).program("line",pattern).ui("main",m).build())`
const toolkit = `const {app,ui,brush,pipe,t}=PatchSDK
const cross=brush.program("Cross").footprint({maxRadius:64})
 .pixel(({dx,dy,math,params})=>{
 const a=math.min(math.abs(dx),math.abs(dy)).lte(params.radius.div(4))
 return math.rgba(...["r","g","b"].map(k=>params.color.field(k)),a)
 })
const images=pipe.program("Pictures").import("dir",t.cap("directory/1"),["list"])
 .from(b=>b.pages("dir","list",{all:true,limit:100}))
 .filter(r=>r.field("mime").startsWith("image/"))
 .map(r=>({name:r.field("name"),bytes:r.field("size")}))
 .take(20).collect({max:20}).limits({maxRows:10000,maxRequests:100,maxBytes:65536})
publish(app("local.art").title("Art Tools").window("main",{title:"Art Tools",width:410,height:215})
 .program("Cross",cross).program("Pictures",images)
 .ui("main",ui.model("info").state({},{}).view(v=>v.column("info",{},[
 v.text("title","Art Tools"),v.text("usage","Launch Paint for the Cross brush or open Terminal and choose Pictures.")
 ]))).build())`
export const viewExamples = {
  'Art Tools': toolkit,
  Counter: counter,
  Inventory: inventory,
  'Synth Studio': synth,
}
