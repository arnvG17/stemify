import { mkdir, readdir, copyFile, readFile, writeFile, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
const target = resolve(root, 'public/runtime');
await mkdir(target, { recursive: true });
await copyFile(resolve(root, 'node_modules/browser-id3-writer/LICENSE.md'), resolve(root, 'public/licenses/browser-id3-writer.txt'));
const ort = resolve(root, 'node_modules/onnxruntime-web/dist');
for (const file of await readdir(target)) if (/^ort-wasm-simd-threaded(?:\.(?:asyncify|jsep|jspi))?(?:\.\d+)?\.(?:wasm|mjs)(?:\.br)?$/.test(file)) await unlink(resolve(target, file));
const runtimeName = 'ort-wasm-simd-threaded.asyncify';
let ortLoader = await readFile(resolve(ort, `${runtimeName}.mjs`), 'utf8');
const methodCaller = /function Pb\(a,b,c\)\{.*?\}function Rb/s;
if (!methodCaller.test(ortLoader)) throw new Error('ORT binding changed; review the CSP adapter.');
ortLoader = ortLoader.replace(methodCaller, 'function Pb(a,b,c){const[d,...e]=Xg(a,b>>>0),toReturnWire=d.kd.bind(d),readers=e.map(t=>t.jd.bind(t));const caller=function(handle,methodName,destructorsRef,args){const values=readers.map((read,i)=>read(args+8*i));let value;if(c===0)value=R(handle)(...values);else if(c===1){const receiver=R(handle);value=receiver[$g(methodName)](...values)}else if(c===2)value=Reflect.construct(R(handle),values);else value=values[values.length-1];if(!d.Ee)return Yg(toReturnWire,destructorsRef,value)};return Wg(Object.defineProperty(caller,"name",{value:"methodCaller"}))}function Rb');
if (ortLoader.includes('new Function')) throw new Error('ORT loader still requires unsafe-eval.');
await writeFile(resolve(target, `${runtimeName}.mjs`), ortLoader);
// Keep each static asset below Cloudflare's per-file limit. Reassemble the
// unchanged binary in the browser; let the host handle transfer compression.
const wasm = await readFile(resolve(ort, `${runtimeName}.wasm`));
if (createHash('sha256').update(wasm).digest('hex') !== 'ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec') throw new Error('ORT binary changed; review the runtime manifest.');
const split = Math.ceil(wasm.length / 2);
await writeFile(resolve(target, `${runtimeName}.0.wasm`), wasm.subarray(0, split));
await writeFile(resolve(target, `${runtimeName}.1.wasm`), wasm.subarray(split));
// Vocal separation on CPU uses the smaller runtime without GPU setup.
const cpuRuntime = 'ort-wasm-simd-threaded';
const cpuLoader = await readFile(resolve(ort, `${cpuRuntime}.mjs`), 'utf8');
if (/\bnew\s+Function\b/.test(cpuLoader)) throw new Error('The CPU ORT loader requires a CSP review.');
const cpuBinary = await readFile(resolve(ort, `${cpuRuntime}.wasm`));
if (createHash('sha256').update(cpuBinary).digest('hex') !== '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d') throw new Error('CPU ORT binary changed; review the runtime manifest.');
await writeFile(resolve(target, `${cpuRuntime}.mjs`), cpuLoader);
await writeFile(resolve(target, `${cpuRuntime}.wasm`), cpuBinary);
const essentia = resolve(root, 'node_modules/essentia.js/dist');
for (const file of ['essentia-wasm.es.js', 'essentia.js-core.es.js', 'essentia-wasm.web.wasm']) {
  try {
    if (file === 'essentia-wasm.es.js') {
      let source = await readFile(resolve(essentia, file), 'utf8');
      const patches = [
        [/function createNamedFunction\(name,body\)\{.*?\}function extendError/s, 'function createNamedFunction(name,body){function named(){return body.apply(this,arguments)}Object.defineProperty(named,"name",{value:makeLegalFunctionName(name)});return named}function extendError'],
        [/function makeDynCaller\(dynCall\)\{.*?\}var dc=/s, 'function makeDynCaller(dynCall){const caller=function(...args){return dynCall(rawFunction,...args)};Object.defineProperty(caller,"length",{value:signature.length-1});return caller}var dc='],
        [/function craftEmvalAllocator\(argCount\)\{.*?\}var emval_newers/s, 'function craftEmvalAllocator(argCount){return function(constructor,argTypes,args){const values=[];for(let i=0;i<argCount;i++){const type=requireRegisteredType(Module["HEAP32"][(argTypes>>>2)+i],"parameter "+i);values.push(type.readValueFromPointer(args));args+=type.argPackAdvance}return __emval_register(Reflect.construct(constructor,values))}}var emval_newers'],
        [/function craftInvokerFunction\(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc\)\{.*?\}function __embind_register_class_function/s, 'function craftInvokerFunction(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc){const isMethod=argTypes[1]!==null&&classType!==null,needsStack=argTypes.slice(1).some(t=>t!==null&&t.destructorFunction===undefined);function invoke(...args){if(args.length!==argTypes.length-2)throwBindingError("function "+humanName+" called with incorrect argument count");const destructors=needsStack?[]:null,wired=[];if(isMethod)wired.push(argTypes[1].toWireType(destructors,this));for(let i=0;i<args.length;i++)wired.push(argTypes[i+2].toWireType(destructors,args[i]));let result;try{result=cppInvokerFunc(cppTargetFunc,...wired)}finally{if(destructors)runDestructors(destructors);else for(let i=isMethod?1:2;i<argTypes.length;i++){const destructor=argTypes[i].destructorFunction;if(typeof destructor==="function")destructor(wired[i-(isMethod?1:2)])}}if(argTypes[0].name!=="void")return argTypes[0].fromWireType(result)}Object.defineProperty(invoke,"name",{value:makeLegalFunctionName(humanName)});Object.defineProperty(invoke,"length",{value:argTypes.length-2});return invoke}function __embind_register_class_function'],
        [/function __emval_get_method_caller\(argCount,argTypes\)\{.*?\}function __emval_get_module_property/s, 'function __emval_get_method_caller(argCount,argTypes){const types=__emval_lookupTypes(argCount,argTypes),retType=types[0];return __emval_addMethodCaller(function(handle,name,destructors,args){const values=[];let offset=0;for(let i=1;i<types.length;i++){values.push(types[i].readValueFromPointer(args+offset));offset+=types[i].argPackAdvance}let result;try{result=handle[name](...values)}finally{for(let i=1;i<types.length;i++)if(types[i].deleteObject)types[i].deleteObject(values[i-1])}if(!retType.isVoid)return retType.toWireType(destructors,result)})}function __emval_get_module_property'],
      ];
      for (const [pattern, replacement] of patches) {
        if (!pattern.test(source)) throw new Error('Essentia binding changed; review the CSP adapter.');
        source = source.replace(pattern, replacement);
      }
      if (/new\s+Function|new_\(Function/.test(source)) throw new Error('Essentia still requires unsafe-eval.');
      await writeFile(resolve(target, file), source);
    } else await copyFile(resolve(essentia, file), resolve(target, file));
  }
  catch (error) { if (file.endsWith('.wasm')) continue; throw error; }
}
// Preserve the upstream MIT-licensed generated kernel unchanged. The rest of
// its package is an AudioWorklet wrapper; the same kernel can run in a worker.
const signalsmith = await readFile(resolve(root, 'node_modules/signalsmith-stretch/SignalsmithStretch.mjs'), 'utf8');
const boundary = signalsmith.indexOf('function registerWorkletProcessor');
if (boundary < 0) throw new Error('Signalsmith wrapper changed; review the kernel extraction.');
await writeFile(resolve(target, 'signalsmith-kernel.mjs'), `${signalsmith.slice(0, boundary)}\nexport default SignalsmithStretch;\n`);
console.log('Prepared local ONNX, Essentia and Signalsmith runtimes.');
