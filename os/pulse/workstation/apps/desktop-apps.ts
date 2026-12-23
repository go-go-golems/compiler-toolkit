// The desktop and App Studio receive the same editable PatchSDK program.
// The JSX files are input to the compiler worker, never native React imports.
import draft from './Draft.jsx' with { type: 'text' }
import proof from './Proof.jsx' with { type: 'text' }
import serviceLab from './ServiceLab.jsx' with { type: 'text' }
import debugSource from './Debug.jsx' with { type: 'text' }
import codingAgent from './CodingAgent.jsx' with { type: 'text' }
import performanceSource from './Performance.jsx' with { type: 'text' }
import inspector from './Inspect.jsx' with { type: 'text' }
// @ts-expect-error Text loader supplies the module source.
import live from './Live.jsx' with { type: 'text' }
import ir from './IR.jsx' with { type: 'text' }
import studio from './Studio.jsx' with { type: 'text' }
// @ts-expect-error esbuild loads the entire module as text.
import labels from './studio-labels.js' with { type: 'text' }
import terminal from './Terminal.jsx' with { type: 'text' }
import settings from './Settings.jsx' with { type: 'text' }
import paint from './Paint.jsx' with { type: 'text' }
import viewer from './Viewer.jsx' with { type: 'text' }
import music from './Music.jsx' with { type: 'text' }
import browser from './Browser.jsx' with { type: 'text' }
import files from './Files.jsx' with { type: 'text' }
import documentSource from './Document.jsx' with { type: 'text' }

function documentApp(id: string, title: string) {
  return `const { app } = PatchSDK
publish(app("${id}").title("${title}")
  .window("main", { title:"${title}", width:940, height:570 })
  .require("files", { iface:"directory/1", source:"builtin:files",
    rights:["watch","list","read","resolve","createFile","write"] })
  .require("launcher", { iface:"launcher/1", source:"builtin:launcher", rights:["open"] })
  .require("journal", { iface:"journal/1", source:"builtin:journal", rights:["draft"] })
  .require("documents", { iface:"documents/1", source:"builtin:documents", rights:["transform"] })
  .require("clipboard", { iface:"clipboard/1", source:"builtin:clipboard", rights:["readText","writeText"] })
  .require("dialogs", { iface:"dialogs/1", source:"builtin:dialogs", rights:["confirm"] })
  .react("main", { entry:"Document.jsx", files}).build())`
}

export const desktopFiles = {
  Draft: { 'Draft.jsx': draft },
  Proof: { 'Proof.jsx': proof },
  'Service Lab': { 'ServiceLab.jsx': serviceLab },
  'Coding Agent': { 'CodingAgent.jsx': codingAgent },
  'System Inspector': {
    'Inspect.jsx': inspector,
    'Performance.jsx': performanceSource,
    'Debug.jsx': debugSource,
    'Live.jsx': live,
  },
  'IR Studio': { 'IR.jsx': ir },
  'App Studio': { 'Studio.jsx': studio, 'labels.js': labels },
  Paint: { 'Paint.jsx': paint },
  'Image Viewer': { 'Viewer.jsx': viewer },
  Terminal: { 'Terminal.jsx': terminal },
  Settings: { 'Settings.jsx': settings },
  Files: { 'Files.jsx': files },
  Markdown: { 'Document.jsx': 'const mode = "md"\n' + documentSource },
  'Code Editor': { 'Document.jsx': 'const mode = "code"\n' + documentSource },
  'Music Player': { 'Music.jsx': music },
  Browser: { 'Browser.jsx': browser },
} as unknown as Record<string, Record<string, string>>
export const desktopApps = {
  Draft: `const { app } = PatchSDK
publish(app("local.draft").title("Draft")
  .window("main",{title:"Draft",width:580,height:440})
  .require("review",{iface:"review/1",source:"builtin:review",rights:["save","readers","share","revoke"]})
  .react("main",{entry:"Draft.jsx",files}).build())`,
  Proof: `const { app } = PatchSDK
publish(app("local.proof").title("Proof")
  .window("main",{title:"Proof",width:490,height:390})
  .require("review",{iface:"review/1",source:"builtin:review",rights:["join","refresh"]})
  .react("main",{entry:"Proof.jsx",files}).build())`,
  'Service Lab': `const { app } = PatchSDK
publish(app("local.services").title("Service Lab")
  .window("main",{title:"Service Lab",width:1130,height:688})
  .use(PatchSDK.serviceAccess)
  .require("schedulerEvents",{iface:"scheduler/1",source:"builtin:scheduler",rights:["scheduled"]})
  .react("main",{entry:"ServiceLab.jsx",files}).build())`,
  'Coding Agent': `const { app } = PatchSDK
publish(app("local.coder").title("Coding Agent")
  .use(PatchSDK.serviceAccess)
  .window("main", { title:"Coding Agent", width:1140, height:690 })
  .require("trace",{iface:"trace/1",source:"builtin:trace",rights:["built"]})
  .require("chat", { iface:"agent/1", source:"builtin:agent",
    rights:["limits","signIn","list","open","watch","send","decide","stop","close"] })
  .require("builder", { iface:"builder/1", source:"builtin:builder",
    rights:["list","project","build","preview","install"] })
  .require("launcher", { iface:"launcher/1", source:"builtin:launcher", rights:["tool"] })
  .require("process", { iface:"process/1", source:"builtin:process", rights:["list"] })
  .require("telemetry", { iface:"telemetry/1", source:"builtin:telemetry", rights:["requests"] })
  .react("main", { entry:"CodingAgent.jsx", files }).build())`,
  'System Inspector': `const { app } = PatchSDK
publish(app("local.inspector").title("System Inspector")
  .window("main",{title:"System Inspector",width:1080,height:680})
  .require("telemetry",{iface:"telemetry/1",source:"builtin:telemetry",rights:["watch","sources","clear","toggle","mounted"]})
  .require("trace",{iface:"trace/1",source:"builtin:trace",rights:["live","profile"]})
  .require("debug",{iface:"debug/1",source:"builtin:debug",rights:["attach","step","resume","pause","detach"]})
  .require("process",{iface:"process/1",source:"builtin:process",rights:["start","stop","restart","revoke","list"]})
  .require("ui",{iface:"ui/1",source:"builtin:ui",rights:["list","inspect"]})
  .require("dialogs",{iface:"dialogs/1",source:"builtin:dialogs",rights:["confirm"]})
  .require("launcher",{iface:"launcher/1",source:"builtin:launcher",rights:["tool"]})
  .react("main",{entry:"Inspect.jsx",files}).build())`,
  'IR Studio': `const { app } = PatchSDK
publish(app("local.ir").title("IR Studio")
  .window("main",{title:"IR Studio",width:1000,height:640})
  .require("compiler",{iface:"compiler/1",source:"builtin:compiler",rights:["compile"]})
  .react("main",{entry:"IR.jsx",files}).build())`,
  'App Studio': `const { app } = PatchSDK
publish(app("local.builder").title("App Studio")
  .window("main",{title:"App Studio",width:1020,height:654})
  .require("trace",{iface:"trace/1",source:"builtin:trace",rights:["built"]})
  .require("builder",{iface:"builder/1",source:"builtin:builder",
    rights:["list","project","build","verify","preview","install","draft"]})
  .require("launcher",{iface:"launcher/1",source:"builtin:launcher",rights:["download"]})
  .require("dialogs",{iface:"dialogs/1",source:"builtin:dialogs",rights:["confirm"]})
  .react("main",{entry:"Studio.jsx",files}).build())`,
  Paint: `const { app } = PatchSDK
publish(app("local.paint").title("Paint")
  .window("main", {title:"Paint",width:940,height:675})
  .require("registry", {iface:"registry/1",source:"builtin:registry",rights:["programs"]})
  .require("graphics", {iface:"graphics/1", source:"builtin:graphics",
    rights:["open","start","points","finish","undo","redo","png"]})
  .require("files", {iface:"directory/1",source:"builtin:files",rights:["read","write","createFile"]})
  .require("launcher", {iface:"launcher/1",source:"builtin:launcher",rights:["download"]})
  .react("main", {entry:"Paint.jsx",files}).build())`,
  'Image Viewer': `const { app } = PatchSDK
publish(app("local.viewer").title("Image Viewer")
  .window("main", {title:"Image Viewer",width:830,height:570})
  .require("files", {iface:"directory/1",source:"builtin:files",
    rights:["watch","list","read","resolve"]})
  .require("launcher", {iface:"launcher/1",source:"builtin:launcher",rights:["open"]})
  .react("main", {entry:"Viewer.jsx",files}).build())`,
  Terminal: `const { app } = PatchSDK
publish(app("local.terminal").debug().title("Terminal")
  .window("main", {title:"Terminal",width:830,height:570})
  .require("registry",{iface:"registry/1",source:"builtin:registry",rights:["programs"]})
  .require("pictures",{iface:"pictures/1",source:"service:pictures",rights:["summarize"]})
  .require("workflow",{iface:"workflow/1",source:"builtin:workflow",rights:["run","cancel"]})
  .require("files",{iface:"directory/1",source:"builtin:files",
    rights:["list","resolve","readText","mkdir"]})
  .require("ui",{iface:"ui/1",source:"builtin:ui",rights:["list","inspect"]})
  .require("launcher",{iface:"launcher/1",source:"builtin:launcher",rights:["open","download"]})
  .react("main",{entry:"Terminal.jsx",files}).build())`,
  Settings: `const { app } = PatchSDK
publish(app("local.settings").title("Settings")
  .window("main",{title:"Settings",width:650,height:455})
  .require("workspace",{iface:"workspace/1",source:"builtin:workspace",rights:["theme","export","restore","clearCache"]})
  .require("files",{iface:"directory/1",source:"builtin:files",rights:["watch","list"]})
  .require("launcher",{iface:"launcher/1",source:"builtin:launcher",rights:["download"]})
  .react("main",{entry:"Settings.jsx",files}).build())`,
  Files: `const { app } = PatchSDK
publish(app("local.files").title("Files")
  .window("main", { title:"Files", width:760, height:505 })
  .require("files", { iface:"directory/1", source:"builtin:files",
    rights:["watch","list","read","resolve","mkdir","createFile","rename","move","trash","restore"] })
  .require("launcher", { iface:"launcher/1", source:"builtin:launcher", rights:["open","export"] })
  .react("main", { entry:"Files.jsx", files}).build())`,
  Markdown: documentApp('local.markdown', 'Markdown'),
  'Code Editor': documentApp('local.code', 'Code Editor'),
  'Music Player': `const { app } = PatchSDK
publish(app("local.music").title("Music Player")
  .window("main", { title:"Music Player", width:830, height:355 })
  .require("files", { iface:"directory/1", source:"builtin:files",
    rights:["watch","list","read"] })
  .require("player", { iface:"player/1", source:"builtin:player",
    rights:["scope","play","setParam","stop"] })
  .react("main", { entry:"Music.jsx", files}).build())`,
  Browser: `const { app } = PatchSDK
publish(app("local.browser").title("Browser")
  .window("main", { title:"Browser", width:830, height:570 })
  .require("files", { iface:"directory/1", source:"builtin:files",
    rights:["watch","resolve","readText","read"] })
  .require("journal", { iface:"journal/1", source:"builtin:journal", rights:["bookmarks"] })
  .require("hypertext", { iface:"hypertext/1", source:"builtin:hypertext", rights:["open"] })
  .require("launcher", { iface:"launcher/1", source:"builtin:launcher", rights:["open"] })
  .react("main", { entry:"Browser.jsx", files}).build())`,
}
