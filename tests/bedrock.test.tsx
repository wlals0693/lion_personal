import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { analyzeWithBedrock } from '../lib/bedrock';

test('registration keeps photo-specific fine names independent of broad storage types; missing names fail',async()=>{
  const native=globalThis.fetch, key=process.env.AWS_BEARER_TOKEN_BEDROCK;
  process.env.AWS_BEARER_TOKEN_BEDROCK='MOCK';
  const bytes=await sharp({create:{width:8,height:8,channels:3,background:'#eee'}}).jpeg().toBuffer();
  // Supplied synthetic model outputs test the naming contract, not visual recognition.
  const rows=[['trousers','블랙 턱 와이드 슬랙스'],['trousers','블랙 배색 스티치 카고 팬츠'],['jeans','그레이 워싱 와이드 데님'],['shorts','그레이 그래픽 밴딩 쇼츠'],['shorts','차콜 무지 밴딩 쇼츠'],['trousers','차콜 밑단 밴딩 조거 팬츠'],['sneakers','블랙 레이스업 로우탑'],['dress_shoes','블랙 더비 슈즈']];
  let value:Record<string,unknown>={};
  globalThis.fetch=async(_url,init)=>{
    const body=JSON.parse(String(init?.body));
    assert.ok(body.toolConfig.tools[0].toolSpec.inputSchema.json.required.includes('name'));
    assert.equal(body.toolConfig.tools[0].toolSpec.inputSchema.json.properties.name.maxLength,60);
    assert.match(body.system[0].text,/밑단 조임이 보일 때/);
    assert.match(body.system[0].text,/매 사진을 독립 관찰/);
    assert.match(body.system[0].text,/특징 최대 하나/);
    assert.match(body.system[0].text,/보통 2~4어절/);
    assert.match(body.system[0].text,/관찰한 디테일을 전부 나열하지도 않는다/);
    assert.match(body.system[0].text,/기술적인 관찰 문구는 이름에 넣지 말고/);
    return Response.json({stopReason:'tool_use',output:{message:{content:[{toolUse:{name:'submit_result',input:value}}]}}});
  };
  try{
    for(const [type,name] of rows){
      value={type,name,sleeve:'unknown',color:'그레이',style:'캐주얼',pattern:'확인 필요',neckline:'해당 없음',materialGuess:'확인 필요',uncertainFields:[]};
      const result=await analyzeWithBedrock(bytes);
      assert.equal(result.name,name);assert.equal(result.type,type);
    }
    delete value.name;
    await assert.rejects(()=>analyzeWithBedrock(bytes),/올바르지/);
    value.name=' '.repeat(5);await assert.rejects(()=>analyzeWithBedrock(bytes),/올바르지/);
  }finally{globalThis.fetch=native;if(key===undefined)delete process.env.AWS_BEARER_TOKEN_BEDROCK;else process.env.AWS_BEARER_TOKEN_BEDROCK=key;}
});


test('uncertain footwear material is omitted from name without changing observed structure or category',async()=>{
  const {registrationName}=await import('../lib/garment-analysis');
  assert.equal(registrationName({name:'로우탑 레이스업 캔버스 스니커즈',type:'sneakers',uncertainFields:['materialGuess']}),'로우탑 레이스업 스니커즈');
  assert.equal(registrationName({name:'블랙 스웨이드 로퍼',type:'dress_shoes',uncertainFields:['materialGuess']}),'블랙 로퍼');
  assert.equal(registrationName({name:'그레이 워싱 와이드 데님',type:'jeans',uncertainFields:['materialGuess']}),'그레이 워싱 와이드 데님');
  assert.equal(registrationName({name:'캔버스 로우탑',type:'sneakers',uncertainFields:[]}),'캔버스 로우탑');
});
