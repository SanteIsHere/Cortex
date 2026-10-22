import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
// Execute the actual frontend handler with fake state/HTTP; no browser or Firebase needed.
function handler(file: string, name: string, context: Record<string, any>) {
  const path = resolve('../frontend', file);
  const source = ts.createSourceFile(path, readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  let found: ts.VariableDeclaration | undefined;
  function visit(node: ts.Node) { if(ts.isVariableDeclaration(node)&&node.name.getText(source)===name)found=node;ts.forEachChild(node,visit); }
  visit(source);assert(found);
  vm.createContext(context);
  vm.runInContext(ts.transpileModule(`const ${found.getText(source)};globalThis.testHandler=${name};`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,context);
  return context.testHandler as (...args: any[]) => Promise<any>;
}
const base = () => ({console:{warn(){},error(){}},process:{env:{}},authToken:'synthetic-token',onRequireAuth(){},onNavigateToLogin(){}});
test('Home and Catalog remove with internal IDs, never RAWG IDs', async () => {
  for(const [file,name] of [['src/screens/HomeScreen.tsx','handleToggleLibrary'],['src/screens/CatalogScreen.tsx','handleDirectToggleLibrary']]) {
    let url='';
    const context={...base(),userLibraryGames:[{game_id:7,external_api_id:'3498'}],savedInternalIds:new Map([['3498',7]]),setUserLibraryGames(){},setSavedExternalIds(){},fetch:async(value:string)=>{url=value;return {ok:true};}};
    assert.equal(await handler(file,name,context)(7,false,{game_id:7,external_api_id:'3498'}),true);
    assert(url.endsWith('/library/7'));
  }
});
test('failed save/delete does not claim success or mutate saved state', async () => {
  for(const file of ['src/screens/HomeScreen.tsx','src/screens/CatalogScreen.tsx']) {
    let changed=false;
    const context={...base(),selectedGame:{external_api_id:'3498',title:'Fixture',genres:[],platforms:''},setSelectedGame(){},setSavedStatus(){changed=true;},setSavedExternalIds(){changed=true;},setSavedInternalIds(){changed=true;},setUserLibraryGames(){changed=true;},fetch:async()=>({ok:false,status:500})};
    await handler(file,'handleSaveToLibrary',context)();assert(!changed);
  }
  let changed=false;
  await handler('src/screens/LibraryScreen.tsx','handleRemoveGame',{...base(),setGames(){changed=true;},setSelectedGame(){changed=true;},fetch:async()=>({ok:false,status:500})})(7);
  assert(!changed);
});
test('Vector POST uses RAWG ID, records returned internal ID, and DELETE uses internal ID', async () => {
  const ids=new Set<string>(),internal=new Map<string,number>();let url='',body:any;
  const context={...base(),savedGameIds:ids,savedInternalIds:internal,setSavedInternalIds(fn:any){const next=fn(internal);for(const [key,value] of next)internal.set(key,value);},setSavedGameIds(fn:any){const next=fn(ids);ids.clear();for(const id of next)ids.add(id);},fetch:async(value:string,options:any)=>{url=value;body=options.body?JSON.parse(options.body):undefined;return {ok:true,json:async()=>({game_id:7})};}};
  const toggle=handler('src/components/ChatModal.tsx','handleSaveToggle',context);
  const game={gameId:null,external_api_id:'3498',title:'Fixture',platforms:[],matchRationale:'Fixture'};
  await toggle(game);assert.equal(body.game.id,'3498');assert.equal(internal.get('3498'),7);
  await toggle(game);assert(url.endsWith('/library/7'));
});
