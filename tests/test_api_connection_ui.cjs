const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../static/app.js'),'utf8');
function apiWith(response){
  const scope={fetch:async()=>response,auth:{cloud:false},location:{pathname:'/'}};vm.createContext(scope);
  vm.runInContext(source.slice(source.indexOf('async function api('),source.indexOf('function toast(')),scope);
  return scope.api;
}
test('empty or non-JSON responses distinguish reads from an uncertain save',async()=>{
  const api=apiWith({ok:false,status:502,json:async()=>{throw new SyntaxError('Unexpected end of JSON input');}});
  await assert.rejects(api('/api/state'),/didn’t get a reply/);
  await assert.rejects(api('/api/practice/mastery/quiz/answer','POST',{answer:'synthetic'}),/couldn’t confirm.*before submitting again/);
});
test('valid JSON errors keep the server’s helpful explanation',async()=>{
  const api=apiWith({ok:false,status:409,json:async()=>({error:'Finish your current schoolwork before starting future work.'})});
  await assert.rejects(api('/api/practice/test','POST'),/Finish your current schoolwork/);
});
