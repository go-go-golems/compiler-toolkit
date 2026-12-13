// Run from the CTK root with node --conditions=ctk-source <script> /path/to/workbench/package.json
import { compileSource, HostRuntime, translate } from '@go-go-golems/ctk-js/browser';
import {createRequire} from 'node:module';
const require=createRequire(process.argv[2]);
const React=require('react'), {renderToStaticMarkup}=require('react-dom/server')
const p=compileSource('class Label extends React.Component { render(){return React.createElement("strong", null, this.props.name)} } return Label');
const rt=new HostRuntime(translate(p.program).module,{React});const f=rt.main();console.log(React.version,renderToStaticMarkup(React.createElement(f,{name:"row7"})), [...rt.calls])
