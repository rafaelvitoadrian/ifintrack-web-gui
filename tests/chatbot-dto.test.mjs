import test from 'node:test';
import assert from 'node:assert/strict';
import mcp from '../server/mcp.js';
import {handleRequest} from '../cloudflare/worker.js';

test('analysis accepts a bare account array and verifies prepared ownership', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async input => String(input).startsWith('https://ai.example')
    ? Response.json({choices:[{message:{content:JSON.stringify({answer:'Analisis siap',actions:[]})}}]})
    : Response.json([{ident:42,name:'Kas Uji'}]);
  try {
    const response = await handleRequest(new Request('https://ui.example/__akun/ai/chat', {method:'POST',body:JSON.stringify({target:'https://backend.example',token:'test',question:'Analisis rekening',toolMode:true,prepared:[{id:42,transaksi:[],categories:{},monthly:[],fullStats:{total:0,income:0,expense:0,topCategories:[]}}]})}),{AKUN_AI_ENABLED:'true',AKUN_AI_PROVIDER:'custom',AKUN_AI_CUSTOM_BASE__URL:'https://ai.example/v1',AKUN_AI_CUSTOM_API__KEY:'test',AKUN_AI_CUSTOM_MODEL:'test'},()=>{});
    assert.equal(response.status,200,JSON.stringify(await response.clone().json()));
    assert.equal((await response.json()).answer,'Analisis siap');
  } finally {globalThis.fetch=original;}
});

test('chat context resolves new account/category DTO ids before requesting categories', async () => {
  const original = globalThis.fetch;
  const paths = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    paths.push(url.pathname + url.search);
    if (url.pathname === '/api/v1/akunkeuangan') return Response.json({data:[{ident:42, name:'Kas Uji'}]});
    assert.equal(url.searchParams.get('idAkun'), '42');
    return Response.json({data:[{identCategory:7,categoryName:'Makan',categoryType:2,account:{ident:42}}]});
  };
  try {
    const context = await mcp.getContext({target:'https://backend.example',token:'test'});
    assert.deepEqual(context.accounts[0].categories, [{id:7,name:'Makan',type:2}]);
    assert.equal(context.accounts[0].id,42);
    assert.equal(paths.length,2);
  } finally {globalThis.fetch = original;}
});
