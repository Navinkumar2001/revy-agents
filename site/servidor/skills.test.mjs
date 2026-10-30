import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { lerSkill, listarSkill, salvarSkill } from './skills.mjs';
import { linkOuPular } from '../../ops/testes/teste-fs.mjs';

test('editor restringe índice, links e revisão antes de gravar', (t) => {
 const raiz = mkdtempSync(join(tmpdir(), 'skill-editor-'));
 try {
  mkdirSync(join(raiz,'Skills','anotar'),{recursive:true});
  writeFileSync(join(raiz,'SKILLS.md'),'| `anotar` | anotar |');
  writeFileSync(join(raiz,'Skills/anotar/SKILL.md'),'# Antes\n');
  const [arquivo] = listarSkill(raiz,'anotar');
  assert.equal(arquivo.conteudo,'# Antes\n');
  assert.throws(()=>listarSkill(raiz,'../anotar'));
  assert.throws(()=>listarSkill(raiz,'interna'));
  const novo = salvarSkill(raiz,{skill:'anotar',nome:'SKILL.md',conteudo:'# Depois\n',revisao:arquivo.revisao});
  assert.equal(novo.conteudo,'# Depois\n');
  assert.throws(()=>salvarSkill(raiz,{skill:'anotar',nome:'SKILL.md',conteudo:'antigo',revisao:arquivo.revisao}),{status:409});
  assert.throws(()=>salvarSkill(raiz,{skill:'anotar',nome:'SKILL.md',conteudo:'sk-'+ 'a'.repeat(30),revisao:novo.revisao}),{status:400});
  if (!linkOuPular(t, () => symlinkSync(join(raiz,'SKILLS.md'),join(raiz,'Skills/anotar/privado.md')))) return;
  assert.throws(()=>listarSkill(raiz,'anotar'),{status:403});
 } finally {rmSync(raiz,{recursive:true,force:true});}
});

test('salvar SKILL.md desfaz gravação fora do contrato', () => {
 const raiz = mkdtempSync(join(tmpdir(), 'skill-editor-marca-'));
 try {
  mkdirSync(join(raiz,'Skills','anotar'),{recursive:true});
  writeFileSync(join(raiz,'SKILLS.md'),'| `anotar` | anotar |');
  writeFileSync(join(raiz,'Skills/anotar/SKILL.md'),'# Antes\n');
  const salvo = salvarSkill(raiz,{skill:'anotar',nome:'SKILL.md',conteudo:'# Depois\n',revisao:lerSkill(raiz,'anotar','SKILL.md').revisao});
  assert.equal(salvo.conteudo,'# Depois\n');

  writeFileSync(join(raiz,'Skills/anotar/README.md'),'# Leia\n');
  salvarSkill(raiz,{skill:'anotar',nome:'README.md',conteudo:'# Leia mais\n',revisao:lerSkill(raiz,'anotar','README.md').revisao});

  for (const casos of ['[]','{quebrado']) {
   writeFileSync(join(raiz,'Skills/anotar/casos.json'),casos);
   assert.throws(()=>salvarSkill(raiz,{skill:'anotar',nome:'SKILL.md',conteudo:'# Terceiro\n',revisao:lerSkill(raiz,'anotar','SKILL.md').revisao}),{status:400});
   assert.equal(lerSkill(raiz,'anotar','SKILL.md').conteudo,'# Depois\n');
  }
 } finally {rmSync(raiz,{recursive:true,force:true});}
});

import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
test('HTTP autentica editor, bloqueia CSRF e origem, grava com revisão e chat saiu',async()=>{
 const raiz=mkdtempSync(join(tmpdir(),'skill-http-'));
 mkdirSync(join(raiz,'Skills/anotar'),{recursive:true});
 writeFileSync(join(raiz,'SKILLS.md'),'| `anotar` | teste |');
 writeFileSync(join(raiz,'Skills/anotar/SKILL.md'),'# Antes');
 const servidor=criarServidor({raiz,senha:'fixture',agente:{estado:()=>({disponivel:true,dono:'ana',motivo:null}),enviar:async()=>({mensagem:'Oi.'})}});
 await new Promise(r=>servidor.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+servidor.address().port;
 try {
  const entrada=await fetch(base+'/entrar',{method:'POST',redirect:'manual',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({usuario:'dono',senha:'fixture'})});
  const auth={cookie:entrada.headers.get('set-cookie').split(';')[0]};
  assert.equal((await fetch(base+'/api/skills?skill=anotar')).status,401);
  const estado=await (await fetch(base+'/api/skills?skill=anotar',{headers:auth})).json();
  const dados={skill:'anotar',nome:'SKILL.md',conteudo:'# Salvo',revisao:estado.arquivos[0].revisao};
  const post=(rota,headers={},body=dados)=>fetch(base+rota,{method:'POST',headers:{...auth,'content-type':'application/json',...headers},body:JSON.stringify(body)});
  assert.equal((await post('/api/skills/salvar')).status,403);
  const headers={'x-painel-csrf':estado.csrf};
  assert.equal((await post('/api/skills/salvar',{...headers,origin:'https://evil.invalid'})).status,403);
  assert.equal((await post('/api/skills/salvar',headers)).status,200);
  assert.equal((await post('/api/skills/salvar',headers)).status,409);
  assert.equal((await post('/api/skills/chat',headers)).status,404);
  assert.equal(listarSkill(raiz,'anotar')[0].conteudo,'# Salvo');
 } finally {await new Promise(r=>servidor.close(r));rmSync(raiz,{recursive:true,force:true});}
});

test('painel mostra o script de nível 3 e o dono revoga', async () => {
 const { criarServidor } = await import('./server.mjs');
 const { registrarAprovacao } = await import('../../ops/skills/scripts.mjs');
 const raiz=mkdtempSync(join(tmpdir(),'skill-revogar-'));
 mkdirSync(join(raiz,'Skills/anotar/scripts'),{recursive:true});
 mkdirSync(dirname(arquivoPessoas(raiz)),{recursive:true});
 writeFileSync(join(raiz,'SKILLS.md'),'| `anotar` | teste |');
 writeFileSync(arquivoPessoas(raiz),JSON.stringify({ana:{dono:true}}));
 writeFileSync(join(raiz,'Skills/anotar/SKILL.md'),'---\nname: anotar\nscripts: [{"acao":"subir","nivel":3,"chaves":["RD_TOKEN"]}]\n---\n');
 writeFileSync(join(raiz,'Skills/anotar/scripts/subir.mjs'),'// script\n');
 registrarAprovacao(raiz,'anotar','subir',{proposta:'p1',aprovacoes:[{por:'ana',papel:'dono',quando:'2026-10-23T12:00:00.000Z'},{por:'gustavo',papel:'desenvolvedor',quando:'2026-10-23T12:01:00.000Z'}]});
 const servidor=criarServidor({raiz,senha:'fixture',agente:{estado:()=>({disponivel:true,dono:'ana',motivo:null}),enviar:async()=>({mensagem:'Oi.'})}});
 await new Promise(r=>servidor.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+servidor.address().port;
 try {
  const entrada=await fetch(base+'/entrar',{method:'POST',redirect:'manual',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({usuario:'dono',senha:'fixture'})});
  const auth={cookie:entrada.headers.get('set-cookie').split(';')[0]};
  const estado=await (await fetch(base+'/api/skills?skill=anotar',{headers:auth})).json();
  assert.deepEqual(estado.scripts[0].chaves,['RD_TOKEN']);
  assert.equal(estado.scripts[0].bloqueio,null);
  const r=await fetch(base+'/api/skills/revogar-script',{method:'POST',headers:{...auth,'content-type':'application/json','x-painel-csrf':estado.csrf},body:JSON.stringify({skill:'anotar',acao:'subir'})});
  assert.equal(r.status,200);
  assert.match((await r.json()).scripts[0].bloqueio,/revogado por @ana/);
 } finally {await new Promise(r=>servidor.close(r));rmSync(raiz,{recursive:true,force:true});}
});
